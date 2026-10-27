"""The query layer reads. It must never write.

M5.2 is read-only by design, and "by design" is the part that decays. A query
family that quietly backfills a projection, marks a review item worked, or
records that a claim was looked at would make reading an editorial act — and
would do it at whatever scale the terminal is used.

Checked structurally rather than by convention, the same shape as the ingestion
boundary and the projection writer allow-list.
"""

from __future__ import annotations

import ast
from pathlib import Path

import pytest

SRC = Path(__file__).resolve().parents[2] / "src" / "nqfin"
QUERIES = SRC / "queries"

#: Names that mutate something durable. A query naming one is either writing or
#: about to.
#:
#: Deliberately blunt. Several entries — ``split``, ``update``, ``resolve``,
#: ``insert``, ``delete`` — are also ordinary method names on strings, dicts and
#: paths, so this scan cannot tell ``registry.split`` from ``statement.split``
#: and does not try: a name-based guard that started inferring receiver types
#: would acquire a false-negative mode, and the exception carved out for the
#: false positive is where the real violation eventually hides.
#:
#: The cost lands on query modules, and it is a cost worth paying because the
#: alternative each time is better anyway. Text tokenisation belongs in
#: :mod:`nqfin.entities.names`, which owns comparable forms; two tokenisers over
#: football text disagree, and the disagreement surfaces as a name that matches
#: in one family and not another. If a genuinely unavoidable collision appears,
#: sharpen the detector — do not add an exception to the list.
WRITING_NAMES = frozenset(
    {
        "insert",
        "update",
        "delete",
        "add_claim",
        "add_evidence",
        "add_source",
        "add_assertion",
        "supersede",
        "transition_claim",
        "retract_evidence",
        "resolve",
        "re_resolve",
        "confirm_merge",
        "split",
        "add_entity",
        "restore",
        "write_projection",
        "drop_projection",
        "dump_graph",
        "dump_registry",
    }
)


def _query_modules() -> list[Path]:
    return sorted(QUERIES.rglob("*.py"))


def test_there_are_query_modules_to_check():
    """Teeth. Every assertion below passes vacuously against an empty scan."""
    modules = _query_modules()
    assert len(modules) >= 3, f"found only {len(modules)} query modules; the scan is blind"


@pytest.mark.parametrize("module", _query_modules(), ids=lambda p: p.name)
def test_no_query_module_calls_a_writing_api(module):
    tree = ast.parse(module.read_text(encoding="utf-8"))
    called: set[str] = set()
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        func = node.func
        name = func.attr if isinstance(func, ast.Attribute) else getattr(func, "id", "")
        if name in WRITING_NAMES:
            called.add(name)
    assert not called, (
        f"{module.name} calls {sorted(called)}. Queries read; a family that writes makes "
        "reading an editorial act, at terminal scale."
    )


@pytest.mark.parametrize("module", _query_modules(), ids=lambda p: p.name)
def test_no_query_module_imports_a_persistence_writer(module):
    tree = ast.parse(module.read_text(encoding="utf-8"))
    imported: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module:
            for alias in node.names:
                if alias.name in WRITING_NAMES:
                    imported.add(f"{node.module}.{alias.name}")
    assert not imported, f"{module.name} imports {sorted(imported)}"


@pytest.mark.parametrize("module", _query_modules(), ids=lambda p: p.name)
def test_no_query_module_rebuilds_a_projection(module):
    """A query that rebuilt would make its answer depend on read-time state.

    Resolution can change and confidence decays against the wall clock, so two
    readers asking the same question a second apart would get different edges
    and different numbers with nothing in either response explaining why. The
    build is passed in, and the build says when it ran.
    """
    tree = ast.parse(module.read_text(encoding="utf-8"))
    rebuilds = {
        node.func.id
        for node in ast.walk(tree)
        if isinstance(node, ast.Call)
        and isinstance(node.func, ast.Name)
        and node.func.id == "build_relationship_projection"
    }
    assert not rebuilds, (
        f"{module.name} rebuilds the projection. Queries read a materialised build; "
        "rebuilding makes reading depend on resolution state and wall-clock decay."
    )


def test_a_relationship_query_writes_nothing_and_rebuilds_nothing():
    """Behavioural half for the relationship family."""
    from nqfin.queries.relationships import current_relationships
    from tests.conftest import T0
    from tests.conftest_propositions import World

    world = World()
    world.confirmed_relationship()
    build = world.build()

    claims_before = {c.id: c for c in world.graph.claims()}
    resolutions_before = world.registry.resolutions()
    hash_before = build.content_hash

    current_relationships(build, world.entity_of(world.player), as_of=T0)

    assert {c.id: c for c in world.graph.claims()} == claims_before
    assert world.registry.resolutions() == resolutions_before
    assert build.content_hash == hash_before


def test_a_query_leaves_the_graph_unchanged():
    """Behavioural half. The structural checks cannot see an in-place mutation."""
    from nqfin.queries.provenance import first_assertions
    from tests.conftest_propositions import World

    world = World()
    world.confirmed_relationship()

    claims_before = {c.id: c for c in world.graph.claims()}
    edges_before = world.graph.edges
    resolutions_before = world.registry.resolutions()

    first_assertions(world.graph)

    assert {c.id: c for c in world.graph.claims()} == claims_before
    assert world.graph.edges == edges_before
    assert world.registry.resolutions() == resolutions_before

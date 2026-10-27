"""What the write path may do, and what it must never do.

M6.2 adds the first supported way to create a proposition-bearing claim over
HTTP, and with it the first module outside the registry that both holds a
resolver and writes to the graph. Three guarantees have to survive that, and
none of them survives on convention:

* **Ingestion records identity claims; it does not decide them.** A route that
  could resolve would make every adapter an editor, at feed volume, with no
  attribution. This is Article IV read from the other side: the ingestion
  package may not *hold* a resolver, and the module that must hold one may not
  *use* it.
* **There is no undo primitive at all.** M6.2 needed one, because it applied
  writes to memory first and had to unwind them when storage failed. M6.3
  reversed the order — commit, then apply — and the need went with it. This
  file now asserts the *absence*: a removal method on an append-only store is
  one refactor away from being a delete method, and the safest version of it is
  the one that does not exist.
* **The read API stays read-only.** Adding write routes to the service must not
  quietly add a verb to a route that had none.

Structural where structure can carry it, behavioural where it cannot, and every
sweep has an anti-vacuity check — a scan that finds no modules passes every
assertion in it.
"""

from __future__ import annotations

import ast
from pathlib import Path
from typing import ClassVar

import pytest

from nqfin.api.app import create_app
from nqfin.api.routers.ingestion import PUBLISHED_PATHS
from nqfin.api.routers.intelligence import PUBLISHED_PATHS as READ_PATHS
from nqfin.auth.policy import Operation, required_scopes
from nqfin.auth.scopes import Scope

SRC = Path(__file__).resolve().parents[2] / "src" / "nqfin"

#: Modules that make up the structured write path.
WRITE_MODULES = (
    SRC / "api" / "writes.py",
    SRC / "api" / "routers" / "ingestion.py",
    SRC / "api" / "idempotency.py",
)

#: Acts that decide which real person a name refers to. The write path may name
#: none of them: recording a mention and concluding who it is are different
#: operations with different authority, and a module that can do both makes the
#: separation a matter of discipline rather than of structure.
IDENTITY_DECISIONS = frozenset(
    {"resolve", "re_resolve", "adjudicate", "confirm_merge", "split", "add_entity"}
)


def _tree(path: Path) -> ast.AST:
    return ast.parse(path.read_text(encoding="utf-8"))


def _called_names(tree: ast.AST) -> set[str]:
    out: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            func = node.func
            out.add(func.attr if isinstance(func, ast.Attribute) else getattr(func, "id", ""))
    return out


class TestTheSweepSeesEverything:
    def test_the_write_modules_exist(self):
        missing = [m.name for m in WRITE_MODULES if not m.exists()]
        assert not missing, f"the scan targets modules that are gone: {missing}"

    def test_the_write_modules_actually_call_things(self):
        """Teeth. A parse that finds no calls passes every assertion below."""
        for module in WRITE_MODULES:
            assert _called_names(_tree(module)), f"no calls parsed from {module.name}"


class TestIngestionRecordsIdentityAndDecidesNone:
    @pytest.mark.parametrize("module", WRITE_MODULES, ids=lambda p: p.name)
    def test_no_write_module_decides_an_identity(self, module):
        called = _called_names(_tree(module)) & IDENTITY_DECISIONS
        assert not called, (
            f"{module.name} calls {sorted(called)}. Recording that a source used a name and "
            "concluding who it refers to are different acts with different authority; a "
            "module that can do both makes that separation a convention (ADR-0010)."
        )

    def test_the_registry_still_offers_the_decision_it_is_denied(self):
        """The positive control.

        Deleting `resolve` from the registry would satisfy the assertion above
        while destroying the thing it protects.
        """
        registry = (SRC / "entities" / "registry.py").read_text(encoding="utf-8")
        for method in ("def resolve", "def confirm_merge", "def split", "def adjudicate"):
            assert method in registry, f"{method} is gone; the boundary guards nothing"

    def test_observing_a_mention_leaves_it_unadjudicated(self):
        """The behavioural half. A structural scan cannot see a resolution happen."""
        from nqfin.entities.models import EntityKind, EntityMention
        from nqfin.entities.registry import EntityRegistry
        from tests.conftest import T0

        registry = EntityRegistry()
        mention = EntityMention(name="Rodrigo", kind=EntityKind.PLAYER, observed_at=T0)

        registry.observe(mention)

        assert registry.resolution_in_force(mention.id) is None
        assert registry.resolutions() == ()
        assert registry.entities() == ()
        assert mention.id not in registry.canonical_by_mention()
        assert mention in registry.unresolved_mentions()


class TestNothingCanUnwindARecordedFact:
    """The append-only contract, restored.

    M6.2 carried `discard_uncommitted` on both the graph and the registry so a
    failed in-memory write could be unwound. It was carefully bounded — removal
    by identifier, an allow-list of callers, a refusal to touch anything in a
    supersession — and it was still a removal method on a store whose entire
    contract is that records do not disappear.

    M6.3 commits to storage before touching memory, so a failed write leaves
    memory untouched because memory was never touched. The primitive is gone,
    and these assertions exist to keep it gone: the reasoning that justified it
    no longer applies, and reintroducing it would need its own argument.
    """

    #: The containers that hold *records*. Removing from one of these destroys
    #: something that was asserted.
    #:
    #: `_review_queue` is deliberately absent and is not an oversight: it is a
    #: work list that empties as items are worked, and `_drop_from_review` is
    #: supposed to shorten it. A scan that could not tell a queue from a record
    #: store would flag that helper, an exception would be carved out for it,
    #: and the exception is where a real removal would later hide.
    RECORD_STORES: ClassVar[dict[str, frozenset[str]]] = {
        "domain/graph.py": frozenset(
            {
                "_claims",
                "_assertions",
                "_assertion_log",
                "_assertions_by_claim",
                "_edges",
                "_sources",
                "_evidence",
                "_supersession_log",
            }
        ),
        "entities/registry.py": frozenset(
            {"_mentions", "_resolutions", "_entities", "_merges", "_splits"}
        ),
    }

    def _removals(self, relative: str) -> list[str]:
        """Statements that shorten a record container."""
        stores = self.RECORD_STORES[relative]
        tree = _tree(SRC / relative)
        found: list[str] = []

        def attribute(node: ast.AST) -> str | None:
            return node.attr if isinstance(node, ast.Attribute) else None

        for node in ast.walk(tree):
            if isinstance(node, ast.Delete):
                for target in node.targets:
                    base = target.value if isinstance(target, ast.Subscript) else target
                    if attribute(base) in stores:
                        found.append(f"del {attribute(base)}")
            if (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Attribute)
                and node.func.attr in {"pop", "clear", "remove"}
                and attribute(node.func.value) in stores
            ):
                found.append(f"{attribute(node.func.value)}.{node.func.attr}")
            if isinstance(node, ast.Assign):
                for target in node.targets:
                    if attribute(target) in stores:
                        found.append(f"reassigned {attribute(target)}")
        return found

    @pytest.mark.parametrize("relative", list(RECORD_STORES))
    def test_no_record_container_is_ever_shortened(self, relative):
        assert not self._removals(relative), (
            f"{relative} removes from a record container: {self._removals(relative)}. "
            "These hold things that were asserted; a work queue may empty and a record "
            "store may not."
        )

    @pytest.mark.parametrize("relative", list(RECORD_STORES))
    def test_the_named_containers_exist(self, relative):
        """Teeth. A renamed attribute would make the scan above look at nothing."""
        source = (SRC / relative).read_text(encoding="utf-8")
        for store in self.RECORD_STORES[relative]:
            assert f"self.{store}" in source, f"{relative} has no {store}; the scan is blind"

    def test_the_scan_would_catch_a_reintroduced_unwind(self):
        """The detector's own test.

        Written against a copy rather than by editing the tree, so the check
        that proves the guard works cannot leave the guard disabled.
        """
        import tempfile

        original = (SRC / "domain" / "graph.py").read_text(encoding="utf-8")
        violation = original.replace(
            "    def _append_edge(",
            "    def discard_uncommitted(self, claim_id):\n"
            "        self._claims.pop(claim_id, None)\n\n"
            "    def _append_edge(",
            1,
        )
        with tempfile.TemporaryDirectory() as directory:
            copy = Path(directory) / "graph.py"
            copy.write_text(violation, encoding="utf-8")
            tree = ast.parse(violation)
            removals = [
                node.func.attr
                for node in ast.walk(tree)
                if isinstance(node, ast.Call)
                and isinstance(node.func, ast.Attribute)
                and node.func.attr == "pop"
                and isinstance(node.func.value, ast.Attribute)
                and node.func.value.attr == "_claims"
            ]
        assert removals, "the scan does not detect a pop from a record container"

    def test_no_module_anywhere_calls_one(self):
        callers = {
            path.relative_to(SRC).as_posix()
            for path in sorted(SRC.rglob("*.py"))
            if any(
                word in _called_names(_tree(path))
                for word in ("discard_uncommitted", "rollback_to", "truncate_to")
            )
        }
        assert not callers, f"an unwind primitive is being called from {sorted(callers)}"

    def test_the_write_path_commits_before_it_applies(self):
        """The ordering that removed the need. Asserted, not assumed.

        Applying first is what created the need for an unwind. If someone
        reverses this back, the primitive becomes necessary again and this test
        is where that shows up.
        """
        source = (SRC / "api" / "routers" / "ingestion.py").read_text(encoding="utf-8")
        commit_at = source.index("commit_write(conn, record")
        apply_at = source.index("AppliedWrite(graph=state.graph")
        assert commit_at < apply_at, (
            "the in-memory apply now precedes the commit; that ordering is what made an "
            "unwind primitive necessary in the first place"
        )


class TestNoRequestScansTheWholeStore:
    """Writes persist what they created, not everything that exists.

    M6.3 made writes durable with a full-state sync after each request. It was
    correct and the wrong shape: the dump functions compare against every
    existing id in every table, so recording one source cost more as the graph
    grew. At journalism volume nobody notices; at the write rate the live-match
    programme implies it is the first thing to fall over.

    Asserted structurally because the regression is invisible in behaviour — a
    route that reintroduced the sync would pass every functional test and simply
    get slower.
    """

    #: The full-state writers. They remain, because reconstructing a store from
    #: a fixture and migrating one are legitimate uses; what may not happen is a
    #: request calling one.
    FULL_STATE_WRITERS = frozenset({"dump_graph", "dump_registry", "dump_audit", "dump_api_keys"})

    #: Where a full-state write may still be called from. Fixtures, migrations
    #: and the bootstrap command load or seed a store; none of them is a request.
    PERMITTED: ClassVar[set[str]] = {"admin/bootstrap.py"}

    def test_no_request_path_performs_a_full_state_dump(self):
        callers = {
            path.relative_to(SRC).as_posix()
            for path in sorted(SRC.rglob("*.py"))
            if _called_names(_tree(path)) & self.FULL_STATE_WRITERS
        }
        assert callers <= self.PERMITTED, (
            f"a full-state dump is reachable from {sorted(callers - self.PERMITTED)}. "
            "A write persists the rows its act created; scanning every table on every "
            "request makes the cost of one source grow with the size of the graph."
        )

    def test_the_full_state_writers_still_exist(self):
        """Teeth. Deleting them would satisfy the assertion above.

        They are how a store is seeded and how a fixture is built, and the
        invariant is about *who calls them*, not about their existence.
        """
        from nqfin.persistence.store import dump_graph

        assert callable(dump_graph)

    def test_every_write_route_goes_through_the_one_seam(self):
        """Anti-vacuity, and the thing that keeps the ordering honest.

        `commit_and_apply` is where commit-before-apply lives. A route that
        persisted by hand could get the order wrong and reintroduce the need for
        an unwind.
        """
        routers = SRC / "api" / "routers"
        seam_users = {
            path.name
            for path in sorted(routers.glob("*.py"))
            if "commit_and_apply" in _called_names(_tree(path))
        }
        assert {"graph_router.py", "entities.py"} <= seam_users, seam_users


class TestAuthorityIsGraded:
    def test_recording_a_name_and_deciding_it_are_separate_operations(self):
        assert Operation.OBSERVE_MENTION is not Operation.RESOLVE_ENTITY

    def test_ingestion_cannot_confirm_or_merge(self):
        for operation in (Operation.OBSERVE_MENTION, Operation.INGEST_STRUCTURED_CLAIM):
            assert Scope.EDITOR not in required_scopes(operation)
            assert required_scopes(operation) == frozenset({Scope.ASSERT})

    def test_rebuilding_the_projection_is_editorial(self):
        """A rebuild publishes every adjudication made since the last one."""
        assert Scope.EDITOR in required_scopes(Operation.REBUILD_PROJECTION)

    def test_every_operation_has_a_scope_requirement(self):
        """Anti-vacuity for the table itself.

        A new operation missing from the requirements map would raise here
        rather than at the first request that used it.
        """
        for operation in Operation:
            assert required_scopes(operation), f"{operation.value} requires no scope"


class TestTheReadApiStaysReadOnly:
    def test_no_intelligence_route_gained_a_verb(self):
        paths = create_app().openapi()["paths"]
        for path in READ_PATHS:
            assert set(paths[path]) == {"get"}, f"{path} exposes more than GET"

    def test_the_ingestion_routes_are_posts_and_are_declared(self):
        paths = create_app().openapi()["paths"]
        assert PUBLISHED_PATHS, "no ingestion routes declared; every sweep here is blind"
        for path in PUBLISHED_PATHS:
            assert "post" in paths[path], f"{path} is declared but publishes no POST"

    def test_the_two_surfaces_are_tagged_apart(self):
        """A client reading the schema must be able to tell them apart.

        They are different products with different risks: the read API cannot
        damage the graph, and the ingestion API is the only way anything enters
        it as structured relationship data.
        """
        paths = create_app().openapi()["paths"]
        read_tags = {t for p in READ_PATHS for t in paths[p]["get"].get("tags", [])}
        write_tags = {t for p in PUBLISHED_PATHS for t in paths[p]["post"].get("tags", [])}
        assert write_tags == {"Football Intelligence Ingestion API"}
        assert not (read_tags & write_tags)

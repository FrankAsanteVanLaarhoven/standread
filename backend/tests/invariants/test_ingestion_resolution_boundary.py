"""Ingestion may not decide identity. Structurally, not by convention.

ADR-0010 keeps entity resolution outside the ingestion path because an
ingestion credential that can decide two footballers are one person can attach a
claim to the wrong person, and that is the error the whole platform exists to
avoid. ADR-0008 says the same thing from the authorisation side: an ingestion
credential can pour evidence in all day and can never make an identity decision.

Until this file existed, that guarantee held only because nobody had wired it.
Constitutional Article IV was operationally true and structurally unguarded —
no test would have failed if an adapter called ``resolve`` tomorrow. "No
ingestion code currently calls resolution" is not the same claim as "the
architecture prevents ingestion from calling resolution", and only the second
one survives a new contributor in a hurry.

The check is in three layers, because there are three ways in and blocking only
the obvious one is theatre:

1. **Import.** No module under ``nqfin/ingestion/`` imports from
   ``nqfin.entities``.
2. **Reference.** No ingestion module names a resolution type at all — which
   catches injection by parameter annotation, where the registry arrives as an
   argument rather than an import.
3. **Wiring.** The set of modules that may hold an ``EntityRegistry`` is an
   allow-list. An adapter could be handed a resolver by something else entirely,
   and that hand-off has to happen somewhere this test can see.
"""

from __future__ import annotations

import ast
from pathlib import Path

import pytest

SRC = Path(__file__).resolve().parents[2] / "src" / "nqfin"
INGESTION = SRC / "ingestion"

#: Types that carry or express an identity decision. Naming one inside the
#: ingestion package means a resolver is reachable from there, however it
#: arrived.
RESOLUTION_TYPES = (
    "EntityRegistry",
    "EntityMention",
    "MatchAssessment",
    "MatchDecision",
    "Resolution",
    "MergeRecord",
    "SplitRecord",
    "new_registry_with",
)

#: Modules permitted to hold a registry: the persistence seam that reloads one,
#: the API wiring that owns the editorial path, and the registry itself.
#:
#: Adding a module here is an architectural decision. If a new entry is an
#: ingestion module, or something an adapter can reach, Article IV has been
#: amended and that belongs in an ADR rather than in this list.
REGISTRY_HOLDERS = {
    "entities/registry.py",
    "persistence/entity_store.py",
    "api/deps.py",
    "api/app.py",
    # M6.1. Discovery has to answer questions about identity — which entity is
    # canonical, what names have ever pointed at it — and the query layer may
    # not hold a resolver. This is the seam that reads a registry and emits
    # plain records, the same shape as the persistence seam above. It is inside
    # `entities/`, which is where identity decisions already live, and it calls
    # only accessors: the read-only sweep asserts that separately.
    "entities/catalogue.py",
    # M6.2. Structured ingestion has to *record* a mention, which means holding
    # a registry, so it lives here rather than in `nqfin/ingestion/` where
    # naming a resolution type at all is forbidden. The constraint on it runs
    # the other way and is asserted separately in
    # `tests/invariants/test_write_boundary.py`: it may observe, and it may not
    # resolve, merge, split or re-resolve. That test is the reason this entry is
    # safe; without it this line would be the hole.
    "api/writes.py",
}


def _ingestion_modules() -> list[Path]:
    return sorted(INGESTION.rglob("*.py"))


def _imported_modules(tree: ast.AST) -> set[str]:
    """Every module named by an import statement, dotted."""
    out: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            out.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            out.add(node.module)
    return out


def test_there_are_ingestion_modules_to_check():
    """Teeth. Every assertion below passes vacuously against an empty scan."""
    modules = _ingestion_modules()
    assert len(modules) >= 4, f"found only {len(modules)} ingestion modules; the scan is blind"
    assert any(_imported_modules(ast.parse(m.read_text(encoding="utf-8"))) for m in modules), (
        "no imports parsed from any ingestion module; the import walk is not working"
    )


@pytest.mark.parametrize("module", _ingestion_modules(), ids=lambda p: p.name)
def test_no_ingestion_module_imports_the_entity_package(module):
    """The direct route: an adapter importing the registry and calling resolve."""
    imported = _imported_modules(ast.parse(module.read_text(encoding="utf-8")))
    entity_imports = {name for name in imported if name.startswith("nqfin.entities")}
    assert not entity_imports, (
        f"{module.name} imports {sorted(entity_imports)}. Ingestion must not reach entity "
        "resolution (ADR-0010, Article IV). If a payload needs an entity, emit a mention "
        "and let the editorial path adjudicate it."
    )


@pytest.mark.parametrize("module", _ingestion_modules(), ids=lambda p: p.name)
def test_no_ingestion_module_names_a_resolution_type(module):
    """The indirect route: the registry arrives as an argument, never imported.

    A parameter annotated ``EntityRegistry``, or a call passing a ``Resolution``
    through, leaves the type name in the source even when no import does.
    """
    source = module.read_text(encoding="utf-8")
    named = [t for t in RESOLUTION_TYPES if t in source]
    assert not named, (
        f"{module.name} names {named}. Even without importing it, an ingestion module "
        "that can hold a resolver can make an identity decision."
    )


def _references_registry(module: Path) -> bool:
    """Whether a module actually *uses* ``EntityRegistry``, rather than naming it.

    Parsed rather than grepped. A docstring explaining what the registry does is
    prose, not a capability, and a text scan cannot tell the difference — it
    flagged ``entities/models.py`` the moment a docstring cross-referenced
    ``EntityRegistry.canonical_id``. An invariant with a false-positive mode
    gets an exception added to it, and the exception is where the real violation
    eventually hides.

    A bare string equal to the type name is still counted: that is a forward
    annotation, which does hold a registry.
    """
    tree = ast.parse(module.read_text(encoding="utf-8"))
    for node in ast.walk(tree):
        if isinstance(node, ast.Name) and node.id == "EntityRegistry":
            return True
        if isinstance(node, ast.Attribute) and node.attr == "EntityRegistry":
            return True
        if isinstance(node, ast.alias) and node.name.endswith("EntityRegistry"):
            return True
        if (
            isinstance(node, ast.Constant)
            and isinstance(node.value, str)
            and node.value.strip() == "EntityRegistry"
        ):
            return True
    return False


def test_only_the_allow_listed_modules_can_hold_a_registry():
    """The wiring route: something hands an adapter a resolver.

    Pins where a registry may live, so a new hand-off site is a visible diff
    rather than a silent capability. This is the same shape as projection
    invariant 5, and for the same reason: a convention is what gets broken at
    2am.
    """
    holders = {
        path.relative_to(SRC).as_posix()
        for path in sorted(SRC.rglob("*.py"))
        if _references_registry(path)
    }
    assert holders == REGISTRY_HOLDERS, (
        f"modules holding an EntityRegistry changed: {sorted(holders ^ REGISTRY_HOLDERS)}. "
        "Adding one is an architectural decision about who may decide identity."
    )


def test_the_editorial_path_is_where_resolution_lives():
    """The positive half. The boundary is only meaningful if resolution exists.

    Without this, deleting the registry entirely would satisfy every assertion
    above.
    """
    registry = (SRC / "entities" / "registry.py").read_text(encoding="utf-8")
    for method in ("def resolve", "def confirm_merge", "def split"):
        assert method in registry, (
            f"{method} is gone from the registry; the boundary guards nothing"
        )

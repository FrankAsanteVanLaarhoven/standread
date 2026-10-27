"""The three identity types must not be interchangeable, in either direction.

`ActorId` meant three unrelated things: who performed a write, who attached this
evidence, and what a claim is about. Nothing in the type system objected to
`subject_actor_ids=("svc:editor",)`, which is a security principal standing in
for a footballer. ADR-0020 split them; this file is what keeps them split.

**Runtime assertions cannot prove this.** `NewType` is erased at runtime, so
`PrincipalId("x") == EntityId("x")` is `True` and always will be. A test that
asserted otherwise would be testing nothing while looking thorough. The
separation is a *static* property, so it is checked by running the type checker
over deliberately wrong code and requiring it to complain.

The architectural half is checked by parsing: the direction of the boundary
matters as much as its existence. A security module reaching for `EntityId` is
the conflation re-forming from the other side.
"""

from __future__ import annotations

import ast
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "src" / "nqfin"

#: Modules whose job is *who acted*. They must never name a football identity.
SECURITY_MODULES = ("auth",)

#: Identity types belonging to the football domain.
FOOTBALL_ID_TYPES = ("EntityId", "MentionId", "ResolutionId")


def _run_mypy(source: str, tmp_path: Path) -> tuple[int, str]:
    """Type-check a snippet against the real package."""
    snippet = tmp_path / "snippet.py"
    snippet.write_text(source, encoding="utf-8")
    # S603: the argv is fixed here and the only variable is a path this function
    # just wrote inside pytest's tmp_path. No untrusted input reaches it.
    result = subprocess.run(  # noqa: S603
        [sys.executable, "-m", "mypy", "--strict", "--no-incremental", str(snippet)],
        capture_output=True,
        text=True,
        cwd=ROOT,
        check=False,
    )
    return result.returncode, result.stdout + result.stderr


ACCEPTS_PRINCIPAL = """
from nqfin.domain.ids import PrincipalId
from nqfin.entities.models import EntityId, MentionId


def audit(actor: PrincipalId) -> None: ...
"""


class TestTheTypeCheckerRejectsTheConflation:
    """Each case is a real mistake the old model permitted silently."""

    def test_the_control_case_type_checks(self, tmp_path):
        """Teeth. Every rejection below would 'pass' against a broken invocation.

        If mypy cannot import the package, or the flags are wrong, every snippet
        errors and the suite looks rigorous while checking nothing.
        """
        code, output = _run_mypy(
            ACCEPTS_PRINCIPAL + '\naudit(PrincipalId("svc:editor"))\n', tmp_path
        )
        assert code == 0, f"the control case must type-check cleanly:\n{output}"

    def test_an_entity_cannot_be_passed_where_a_principal_is_expected(self, tmp_path):
        """A footballer standing in for the account that performed a write."""
        code, output = _run_mypy(ACCEPTS_PRINCIPAL + '\naudit(EntityId("ent_1"))\n', tmp_path)
        assert code != 0
        assert "arg-type" in output

    def test_a_mention_cannot_be_passed_where_a_principal_is_expected(self, tmp_path):
        code, output = _run_mypy(ACCEPTS_PRINCIPAL + '\naudit(MentionId("men_1"))\n', tmp_path)
        assert code != 0
        assert "arg-type" in output

    def test_a_principal_cannot_be_a_relationship_endpoint(self, tmp_path):
        """The direction that matters most.

        A projected edge whose subject is `svc:editor` would publish a
        relationship about a service account as though it were a person.
        """
        code, output = _run_mypy(
            """
from nqfin.domain.ids import PrincipalId
from nqfin.entities.models import EntityId


def endpoint(subject: EntityId) -> None: ...


endpoint(PrincipalId("svc:editor"))
""",
            tmp_path,
        )
        assert code != 0
        assert "arg-type" in output

    def test_a_principal_cannot_be_a_mention(self, tmp_path):
        code, output = _run_mypy(
            """
from nqfin.domain.ids import PrincipalId
from nqfin.entities.models import MentionId


def observed(mention: MentionId) -> None: ...


observed(PrincipalId("svc:editor"))
""",
            tmp_path,
        )
        assert code != 0
        assert "arg-type" in output


def _named_types(module: Path) -> set[str]:
    """Type names actually referenced by a module, ignoring prose.

    Parsed rather than grepped, for the reason recorded in the engineering
    contract: a docstring naming a type is not using it, and an invariant with a
    false-positive mode acquires an allow-list that later hides a real
    violation.
    """
    tree = ast.parse(module.read_text(encoding="utf-8"))
    found: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Name):
            found.add(node.id)
        elif isinstance(node, ast.Attribute):
            found.add(node.attr)
        elif isinstance(node, ast.alias):
            found.add(node.name.rsplit(".", 1)[-1])
        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            found.add(node.value.strip())
    return found


def _modules_under(*packages: str) -> list[Path]:
    return sorted(path for package in packages for path in (SRC / package).rglob("*.py"))


def test_there_are_security_modules_to_check():
    """Teeth for the boundary half."""
    modules = _modules_under(*SECURITY_MODULES)
    assert len(modules) >= 5, f"found only {len(modules)} security modules; the scan is blind"
    assert any("PrincipalId" in _named_types(m) for m in modules), (
        "no security module names PrincipalId; the parse is not seeing type references"
    )


@pytest.mark.parametrize("module", _modules_under(*SECURITY_MODULES), ids=lambda p: p.name)
def test_no_security_module_names_a_football_identity(module):
    """The conflation re-forming from the security side."""
    named = _named_types(module) & set(FOOTBALL_ID_TYPES)
    assert not named, (
        f"{module.name} names {sorted(named)}. Modules that record who acted must not "
        "reach for a football identity; that is how one id type came to mean three things."
    )


def test_the_domain_no_longer_defines_a_second_football_identity():
    """`Actor` is gone, and its absence is the point rather than a side effect."""
    models = (SRC / "domain" / "models.py").read_text(encoding="utf-8")
    tree = ast.parse(models)
    classes = {n.name for n in ast.walk(tree) if isinstance(n, ast.ClassDef)}
    assert "Actor" not in classes
    assert "Entity" not in classes, "the canonical football identity belongs in nqfin.entities"


def test_actor_id_survives_only_for_the_claim_subject_column():
    """Narrowed, not yet removed — its migration is a separate increment.

    Pinned so the deprecated type cannot quietly spread back into new code while
    that increment is pending.
    """
    users = {
        path.relative_to(SRC).as_posix()
        for path in sorted(SRC.rglob("*.py"))
        if "ActorId" in _named_types(path)
    }
    assert users == {
        "domain/ids.py",
        "domain/models.py",
        "persistence/store.py",
        "api/routers/graph_router.py",
    }, f"ActorId spread to {sorted(users)}; it is deprecated and confined to claim subjects"

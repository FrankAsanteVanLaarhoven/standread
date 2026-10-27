"""The synthetic corpus must be unreachable from anything that ships.

`tests/support/seed_intelligence.py` invents players, clubs and sources so the
browser journeys have something to look at. The graph is append-only, so a
production store seeded with that corpus cannot be cleaned afterwards — only
discarded. A guard at the point of use is not enough on its own: the stronger
statement is that the shipped package cannot import the fixture at all, because
it is not in the shipped package.

This file asserts the boundary structurally, so moving the fixture back into
`src/` for convenience fails the build rather than passing review.
"""

from __future__ import annotations

import ast
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "src"
FIXTURE = ROOT / "tests" / "support" / "seed_intelligence.py"


def _imported_modules(path: Path) -> set[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    names: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            names.add(node.module)
    return names


class TestTheFixtureIsNotInTheShippedPackage:
    def test_it_lives_outside_src(self):
        """Not installed, so not importable — a stronger guarantee than a
        runtime check, which only fires once somebody has already called it."""
        assert FIXTURE.exists()
        assert SRC not in FIXTURE.parents

    def test_no_shipped_module_imports_it(self):
        offenders = [
            path.relative_to(SRC).as_posix()
            for path in sorted(SRC.rglob("*.py"))
            if any(
                module.startswith("tests") or "seed_intelligence" in module
                for module in _imported_modules(path)
            )
        ]

        assert offenders == []

    def test_the_shipped_package_has_no_testsupport_module(self):
        """It lived at `src/nqfin/testsupport` briefly and the write-boundary
        invariant caught it: a full-state `dump_graph` reachable from `src` is
        what M6.3 removed, and a fixture is not a reason to put one back."""
        assert not (SRC / "nqfin" / "testsupport").exists()


class TestItRefusesUnlessAskedTwice:
    def test_the_guard_is_read_from_the_environment_at_call_time(self):
        """Not a module-level constant captured at import. A value read at
        import cannot be tightened by a caller who imported the module first."""
        source = FIXTURE.read_text(encoding="utf-8")

        assert "os.environ.get(ALLOW_ENV)" in source

    def test_seeding_refuses_without_the_opt_in(self, monkeypatch: pytest.MonkeyPatch):
        from tests.support.seed_intelligence import ALLOW_ENV, FixtureRefusedError, seed

        monkeypatch.delenv(ALLOW_ENV, raising=False)

        with pytest.raises(FixtureRefusedError):
            seed(object())  # type: ignore[arg-type]

    def test_the_corpus_names_nothing_real(self):
        """The fixture is the likeliest place a real name is typed, and the
        graph keeps whatever it is given."""
        source = FIXTURE.read_text(encoding="utf-8")

        for real in ("Arsenal", "Chelsea", "Premier League", "Guardian", "Sky Sports"):
            assert real not in source


class TestItCannotReachRetiredWritePaths:
    def test_it_does_not_import_a_full_state_writer_into_src(self):
        """The fixture may call `dump_graph` — seeding a store is exactly the
        legitimate use the write-boundary invariant permits — but only from
        outside the package, which is where it now lives."""
        modules = _imported_modules(FIXTURE)

        assert "nqfin.persistence.store" in modules
        # And the invariant that would object if it moved back is still present.
        boundary = (ROOT / "tests" / "invariants" / "test_write_boundary.py").read_text()
        assert "dump_graph" in boundary

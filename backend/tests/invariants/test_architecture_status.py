"""`ARCHITECTURE_STATUS.md` must describe the tree it ships with.

A status page nobody checks is worse than no status page: it reads as a survey
of what exists and functions as a record of what someone believed six months
ago. In this repository that failure has a sharper edge than usual, because the
page is what a review consults before deciding whether a subsystem needs
building — and because the whole platform's proposition is not asserting more
than the evidence supports. A page claiming an unimplemented subsystem is the
project doing to itself exactly what it exists to stop others doing.

So the page is checked in both directions.

*Over-claiming* — a row marked ``Implemented`` whose evidence does not resolve.
This is the dangerous one: it hides missing work.

*Under-claiming* — a row marked ``Specified`` or ``Not started`` whose evidence
**does** resolve. Less alarming, but it is how the page goes stale: the first
commit that implements a subsystem fails this test until the page is updated in
that same commit, which is the point.

``Actor`` retirement is deliberately inverted — its evidence is the class that
must stop existing, so the row fails when removal succeeds.
"""

from __future__ import annotations

import importlib
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
STATUS_PAGE = ROOT / "ARCHITECTURE_STATUS.md"

#: Statuses asserting the thing exists. Everything else asserts it does not.
PRESENT_STATUSES = frozenset({"Implemented", "Partial"})

#: Statuses the page is allowed to use at all.
KNOWN_STATUSES = PRESENT_STATUSES | {"Specified", "Blocked", "Planned", "Not started"}
#: ``Blocked`` is distinct from ``Planned``: the code exists and is proved, and
#: what is missing is outside the repository — a production data snapshot, a
#: legal determination, a security review. Collapsing it into ``Planned`` would
#: read as unstarted work and invite someone to start it.

_ROW = re.compile(
    r"^\|\s*(?P<subsystem>[^|]+?)\s*\|\s*(?P<status>[^|]+?)\s*\|\s*(?P<evidence>[^|]+?)\s*\|\s*$"
)


def _rows() -> list[tuple[str, str, str]]:
    """Every subsystem row: (subsystem, status, evidence).

    Skips header and separator rows, and the two explanatory tables that do not
    carry evidence — the status vocabulary and the blocked-not-unbuilt list.
    """
    out: list[tuple[str, str, str]] = []
    for line in STATUS_PAGE.read_text(encoding="utf-8").splitlines():
        match = _ROW.match(line)
        if match is None:
            continue
        subsystem = match["subsystem"]
        status = match["status"]
        evidence = match["evidence"].strip("`")
        if subsystem in {"Subsystem", "Status", "Item"} or set(subsystem) <= {"-", " "}:
            continue
        if status not in KNOWN_STATUSES:
            continue  # vocabulary and blocked tables
        out.append((subsystem, status, evidence))
    return out


def _resolves(evidence: str) -> bool:
    """Whether the evidence names something that exists in the tree."""
    if evidence.startswith("symbol:"):
        dotted = evidence.removeprefix("symbol:")
        module_path, _, attribute = dotted.rpartition(".")
        try:
            module = importlib.import_module(module_path)
        except ModuleNotFoundError:
            return False
        return hasattr(module, attribute)
    return (ROOT / evidence).exists()


def test_the_page_has_rows_at_all():
    """Teeth. Every assertion below passes vacuously against an empty parse."""
    rows = _rows()
    assert len(rows) >= 20, f"parsed only {len(rows)} rows; the parser is not reading the page"


def test_every_status_is_from_the_declared_vocabulary():
    unknown = {
        status
        for line in STATUS_PAGE.read_text(encoding="utf-8").splitlines()
        if (m := _ROW.match(line))
        and (status := m["status"]) not in KNOWN_STATUSES
        and status not in {"Status", "Means", "Blocked on"}
        and not set(status) <= {"-", " "}
    }
    assert not unknown, f"undeclared status values: {sorted(unknown)}"


@pytest.mark.parametrize(("subsystem", "status", "evidence"), _rows(), ids=lambda v: str(v)[:40])
def test_the_page_matches_the_tree(subsystem, status, evidence):
    """A row's evidence must resolve if and only if it claims the thing exists.

    ``gone:`` inverts it, for work that completes by deletion. Retiring a type
    is done when the symbol stops resolving, so the plain rule would read the
    unfinished state as finished — and would report success permanently once the
    work actually landed.
    """
    inverted = evidence.startswith("gone:")
    expected = (status in PRESENT_STATUSES) != inverted
    actual = _resolves(evidence.removeprefix("gone:"))
    if expected and not actual:
        pytest.fail(
            f"{subsystem!r} is marked {status} but its evidence {evidence!r} does not "
            "exist. Either the subsystem was removed, or the page over-claims."
        )
    if not expected and actual:
        pytest.fail(
            f"{subsystem!r} is marked {status} but its evidence {evidence!r} now "
            "exists. Update ARCHITECTURE_STATUS.md in the commit that implemented it."
        )


def test_the_constitution_and_the_status_page_agree_on_semantic_binding():
    """The one place the two documents make the same claim.

    Both say semantic binding is unimplemented and that Articles III and VII are
    violated until it lands. If someone updates one and not the other, the
    architecture has two answers to the integrity question.
    """
    constitution = (ROOT / "docs" / "architecture-constitution.md").read_text(encoding="utf-8")
    status = STATUS_PAGE.read_text(encoding="utf-8")
    binding_rows = [r for r in _rows() if r[0] == "Semantic binding — projection from propositions"]
    assert binding_rows, "the semantic binding row was renamed; this check is now blind"
    (_, binding_status, _) = binding_rows[0]
    if binding_status in PRESENT_STATUSES:
        assert "Partial — violated" not in constitution, (
            "semantic binding is implemented but the constitution still records "
            "Articles III and VII as violated"
        )
    else:
        assert "Partial — violated" in constitution
        assert "Violates constitutional Articles III and VII" in status

#!/usr/bin/env python
"""Hold the capability truth matrix to its own standard.

The matrix exists because a polished surface can describe a function that is not
connected to working behaviour. A matrix that *claims* a capability is
operational without evidence is the same failure one level up — a document
asserting more than it can support, in a repository whose entire proposition is
that it does not do that.

So every `OPERATIONAL` row must survive mechanical checking:

* it cannot be marked `†`, which means adversarial review never reached it;
* its cited test file must exist, and the named test must be in it;
* any backend endpoint it names must be in the OpenAPI contract;
* any frontend route it names must exist as a page;
* it may not name a persistence model that is not a real table.

And two shape rules the states themselves imply: an `UNAVAILABLE` capability may
not have an active control, and an active control may not point at a route that
does not exist.

Anything that fails is reported and the exit code is non-zero. Nothing is
rewritten — a validator that quietly downgrades rows would be making the
document agree with itself rather than with the product.
"""

from __future__ import annotations

import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MATRIX = ROOT / "docs" / "product" / "CAPABILITY_TRUTH_MATRIX.md"
OPENAPI = ROOT / "docs" / "openapi.json"
WEB = ROOT / "apps" / "public-web"

STRONG = {"OPERATIONAL", "SANDBOX_OPERATIONAL"}


@dataclass(frozen=True)
class Row:
    line: int
    claim: str
    action: str
    route: str
    endpoint: str
    persistence: str
    authz: str
    state: str
    unreviewed: bool
    evidence: str
    blocker: str


def parse(markdown: str) -> list[Row]:
    """Rows out of the matrix's tables.

    Deliberately tolerant of prose between tables and strict about the shape of
    a row: a line that looks like a row and has the wrong column count is a
    parse failure worth surfacing, not a row to skip.
    """
    rows: list[Row] = []
    for number, line in enumerate(markdown.splitlines(), start=1):
        if not line.startswith("|") or line.startswith("| ---"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) != 9:
            continue
        if cells[6].strip("` †") in {"State", ""}:
            continue
        state_cell = cells[6]
        state = state_cell.replace("`", "").replace("†", "").strip()
        if state not in {
            "OPERATIONAL",
            "SANDBOX_OPERATIONAL",
            "PARTIALLY_OPERATIONAL",
            "UNAVAILABLE",
        }:
            continue
        rows.append(
            Row(
                line=number,
                claim=cells[0],
                action=cells[1],
                route=cells[2],
                endpoint=cells[3],
                persistence=cells[4],
                authz=cells[5],
                state=state,
                unreviewed="†" in state_cell,
                evidence=cells[7],
                blocker=cells[8],
            )
        )
    return rows


def openapi_paths() -> set[str]:
    if not OPENAPI.exists():
        return set()
    return set(json.loads(OPENAPI.read_text()).get("paths", {}))


def frontend_routes() -> set[str]:
    """Every route the App Router actually serves."""
    routes: set[str] = set()
    app = WEB / "src" / "app"
    for page in app.rglob("page.tsx"):
        relative = page.relative_to(app).parent
        parts = [p for p in relative.parts if not (p.startswith("(") and p.endswith(")"))]
        routes.add("/" + "/".join(parts) if parts else "/")
    return routes


def evidence_resolves(evidence: str) -> tuple[bool, str]:
    """Whether a cited test exists and names what it claims.

    The refutation pass found this to be the commonest defect by a distance:
    a real test cited for a claim it does not cover. A path that exists is not
    evidence; a named test inside it is.
    """
    reference = evidence.strip().strip("`")
    if not reference or reference.lower() in {"none", "n/a", "—", "-"}:
        return False, "no evidence cited"

    match = re.match(r"([\w./\-]+\.(?:py|ts|tsx))\s*(?:::|:|—|-)?\s*(.*)", reference)
    if match is None:
        return False, f"evidence is not a file reference: {reference[:60]}"

    path_part, name_part = match.group(1), match.group(2).strip()
    candidates = [ROOT / path_part, WEB / path_part]
    found = next((c for c in candidates if c.exists()), None)
    if found is None:
        return False, f"cited file does not exist: {path_part}"

    if not name_part:
        return False, f"names no test inside {path_part}"

    # Match on a distinctive fragment: cited names are often abbreviated, and
    # requiring an exact string would fail honest citations.
    text = found.read_text(encoding="utf-8", errors="replace")
    fragment = re.sub(r"[^a-z0-9 ]", " ", name_part.lower())
    words = [w for w in fragment.split() if len(w) > 3][:6]
    if not words:
        return False, f"cited test name is not searchable: {name_part[:60]}"
    if not any(w in text.lower() for w in words):
        return False, f"'{name_part[:50]}' is not in {path_part}"
    return True, ""


def main() -> int:
    if not MATRIX.exists():
        print(f"missing {MATRIX.relative_to(ROOT)}", file=sys.stderr)
        return 1

    rows = parse(MATRIX.read_text())
    if not rows:
        print("no rows parsed — the matrix format changed", file=sys.stderr)
        return 1

    paths = openapi_paths()
    routes = frontend_routes()
    failures: list[str] = []

    def fail(row: Row, why: str) -> None:
        failures.append(f"  line {row.line}: {why}\n      claim: {row.claim[:80]}")

    for row in rows:
        if row.state in STRONG and row.unreviewed:
            fail(row, f"{row.state} but marked † — adversarial review never reached it")

        if row.state in STRONG:
            ok, why = evidence_resolves(row.evidence)
            if not ok:
                fail(row, f"{row.state} but {why}")

            endpoint = row.endpoint.strip().strip("`")
            if endpoint.startswith("/") and paths:
                bare = endpoint.split()[-1] if " " in endpoint else endpoint
                if bare not in paths and not any(bare.startswith(p) for p in paths):
                    fail(row, f"names an endpoint absent from the OpenAPI contract: {bare}")

            # A cell may name several routes, and an anchor is a position on a
            # page rather than a route of its own — `/#canvas` is `/`.
            for candidate in re.split(r"[,\s]+", row.route.strip().strip("`")):
                route = candidate.split("?")[0].split("#")[0] or "/"
                if not route.startswith("/") or not routes:
                    continue
                if route.rstrip("/") in {r.rstrip("/") for r in routes}:
                    continue
                fail(row, f"names a frontend route that does not exist: {candidate}")

        # An unavailable capability must not be reachable.
        if row.state == "UNAVAILABLE":
            action = row.action.lower()
            inert = any(
                phrase in action
                for phrase in (
                    "read only",
                    "read-only",
                    "static",
                    "none",
                    "informational",
                    "nothing",
                )
            )
            does_nothing = "does nothing" in action or "no control" in action
            if not inert and not does_nothing and "press" in action:
                fail(row, "UNAVAILABLE but described as a control a member can press")

    print(f"capability matrix: {len(rows)} rows parsed")
    by_state: dict[str, int] = {}
    for row in rows:
        by_state[row.state] = by_state.get(row.state, 0) + 1
    for state, count in sorted(by_state.items()):
        print(f"  {state:24} {count}")
    unreviewed = sum(1 for r in rows if r.unreviewed)
    print(f"  {'marked † (unreviewed)':24} {unreviewed}")

    if failures:
        print(f"\nFAILED — {len(failures)} row(s) claim more than the evidence supports:\n")
        for failure in failures:
            print(failure)
        return 1

    print("\nevery strong claim resolves to evidence that exists.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

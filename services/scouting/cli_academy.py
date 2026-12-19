"""JSON stdin/stdout CLI wrapper for STANDREAD Academy longitudinal development engine."""
from __future__ import annotations

import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from services.scouting.academy import analyze_academy_cohort  # noqa: E402


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"error": "INVALID_JSON", "detail": str(exc)}))
        return 2

    try:
        result = analyze_academy_cohort(
            candidates=list(payload["candidates"]),
            squad=list(payload["squad"]),
            max_age=int(payload.get("maxAge", 23)),
            position=(str(payload["position"]) if payload.get("position") else None),
            horizon_seasons=int(payload.get("horizonSeasons", 3)),
        )
    except (ValueError, KeyError, TypeError) as exc:
        print(json.dumps({"error": "ACADEMY_ANALYSIS_INVALID", "detail": str(exc)}))
        return 2

    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


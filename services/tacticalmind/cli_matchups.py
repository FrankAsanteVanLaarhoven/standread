"""JSON stdin/stdout CLI wrapper for Standread PvP matchup evaluations."""
from __future__ import annotations

import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from services.tacticalmind.matchups import evaluate_lineup_matchups  # noqa: E402


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"error": "INVALID_JSON", "detail": str(exc)}))
        return 2

    try:
        result = evaluate_lineup_matchups(
            formation=str(payload["formation"]),
            xi_players=list(payload["xi_players"]),
            opponent_strength=float(payload.get("opponent_strength", 70.0)),
            venue=str(payload.get("venue", "home")),
        )
    except Exception as exc:
        print(json.dumps({"error": "MATCHUP_EVAL_FAILED", "detail": str(exc)}))
        return 2

    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


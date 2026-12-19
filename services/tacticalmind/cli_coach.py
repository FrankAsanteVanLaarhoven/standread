"""JSON stdin/stdout CLI wrapper for STANDREAD Coach & Opposition Preparation Desk."""
from __future__ import annotations

import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from services.tacticalmind.coach import build_opposition_briefing  # noqa: E402


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"error": "INVALID_JSON", "detail": str(exc)}))
        return 2

    try:
        result = build_opposition_briefing(
            opponent_id=str(payload.get("opponentId", "opp-lab-1")),
            opponent_name=str(payload.get("opponentName", "Harbour City Lab")),
            opponent_formation=str(payload.get("opponentFormation", "4-3-3")),
            pressing_intensity=float(payload.get("pressingIntensity", 0.72)),
            high_line_height=float(payload.get("highLineHeight", 0.70)),
            set_piece_threat=float(payload.get("setPieceThreat", 0.58)),
            defensive_weaknesses=tuple(str(x) for x in payload.get("defensiveWeaknesses", [])),
            attacking_strengths=tuple(str(x) for x in payload.get("attackingStrengths", [])),
            venue=str(payload.get("venue", "home")),
            formation=str(payload.get("formation", "4-3-3")),
            opponent_strength=float(payload.get("opponentStrength", 72.0)),
            squad_dicts=list(payload["squad"]),
            seed=int(payload.get("seed", 42)),
        )
    except (ValueError, KeyError, TypeError) as exc:
        code = 3 if "INFEASIBLE" in str(exc) or "EMPTY_SQUAD" in str(exc) else 2
        print(json.dumps({"error": "COACH_BRIEFING_INVALID", "detail": str(exc)}))
        return code

    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


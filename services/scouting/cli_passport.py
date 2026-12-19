"""JSON stdin/stdout CLI wrapper for Standread 14-category Player Passport & Comparison Radar."""
from __future__ import annotations

import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from services.scouting.passport_engine import build_player_dossier  # noqa: E402


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"error": "INVALID_JSON", "detail": str(exc)}))
        return 2

    try:
        res = build_player_dossier(
            candidates=list(payload["candidates"]),
            player_id=str(payload["playerId"]),
            compare_with=(str(payload["compareWith"]) if payload.get("compareWith") else None),
        )
    except KeyError as exc:
        print(json.dumps({"error": "PLAYER_NOT_FOUND", "detail": str(exc)}))
        return 4
    except Exception as exc:
        print(json.dumps({"error": "PASSPORT_FAILED", "detail": str(exc)}))
        return 2

    print(json.dumps(res))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


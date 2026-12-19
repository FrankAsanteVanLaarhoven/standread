"""JSON stdin/stdout CLI wrapper for STANDREAD Studio trailer & EDL composer."""
from __future__ import annotations

import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from services.scouting.studio import compose_player_studio_package  # noqa: E402


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"error": "INVALID_JSON", "detail": str(exc)}))
        return 2

    try:
        result = compose_player_studio_package(
            player=dict(payload["player"]),
            product=str(payload.get("product", "BALANCED_SCOUTING_REEL")),
            visualization_mode=str(payload.get("visualizationMode", "ORIGINAL_FOOTAGE")),
            include_unrighted_probe=bool(payload.get("includeUnrightedProbe", False)),
        )
    except PermissionError as exc:
        print(json.dumps({"error": "RIGHTS_DENIED", "detail": str(exc)}))
        return 3
    except (ValueError, KeyError, TypeError) as exc:
        print(json.dumps({"error": "STUDIO_COMPOSE_INVALID", "detail": str(exc)}))
        return 2

    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


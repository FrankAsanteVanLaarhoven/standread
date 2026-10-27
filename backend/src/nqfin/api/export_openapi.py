"""Write the OpenAPI contract to disk.

Run in CI so that an unintended API change shows up as a diff in review rather
than as a surprise in a client.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from nqfin.api.app import create_app


def main(argv: list[str]) -> int:
    target = Path(argv[1]) if len(argv) > 1 else Path("docs/openapi.json")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(create_app().openapi(), indent=2, sort_keys=True) + "\n")
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main(sys.argv))

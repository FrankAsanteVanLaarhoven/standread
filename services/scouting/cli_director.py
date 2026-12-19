"""JSON stdin/stdout CLI wrapper for Standread Sporting Director valuation & shadow squad engine."""
from __future__ import annotations

import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from services.scouting.director import model_acquisition_and_shadow_squad  # noqa: E402


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"error": "INVALID_JSON", "detail": str(exc)}))
        return 2

    try:
        result = model_acquisition_and_shadow_squad(
            squad=list(payload["squad"]),
            candidates=list(payload["candidates"]),
            target_player_id=(str(payload["targetPlayerId"]) if payload.get("targetPlayerId") else None),
            proposed_fee_gbp=float(payload.get("proposedFeeGbp", 4_200_000.0)),
            weekly_wage_gbp=float(payload.get("weeklyWageGbp", 28_000.0)),
            contract_years=int(payload.get("contractYears", 4)),
            agent_fee_pct=float(payload.get("agentFeePct", 8.0)),
            transfer_budget_gbp=float(payload.get("transferBudgetGbp", 8_000_000.0)),
            annual_wage_cap_gbp=float(payload.get("annualWageCapGbp", 2_200_000.0)),
            contract_months_remaining=int(payload.get("contractMonthsRemaining", 24)),
        )
    except KeyError as exc:
        print(json.dumps({"error": "UNKNOWN_TARGET_PLAYER", "detail": str(exc)}))
        return 4
    except Exception as exc:
        print(json.dumps({"error": "DIRECTOR_MODEL_FAILED", "detail": str(exc)}))
        return 2

    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


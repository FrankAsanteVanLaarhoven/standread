"""JSON stdin/stdout CLI wrapper for TacticalMind HiGHS MILP optimizer + Monte Carlo simulator."""
from __future__ import annotations

import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from services.tacticalmind.optimizer import SquadPlayer, optimize_starting_xi  # noqa: E402
from services.tacticalmind.simulator import simulate_match_monte_carlo  # noqa: E402


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"error": "INVALID_JSON", "detail": str(exc)}))
        return 2

    try:
        formation = str(payload["formation"])
        strategy = str(payload["strategy"])
        top_k = int(payload.get("top_k", 3))
        opponent_strength = float(payload.get("opponent_strength", 70.0))
        seed = int(payload.get("seed", 42))
        n_trials = int(payload.get("n_trials", 2000))
        squad_raw = payload["squad"]
        squad = [
            SquadPlayer(
                player_id=str(p["player_id"]),
                age=int(p["age"]),
                positions=tuple(str(pos) for pos in p["positions"]),
                available=bool(p.get("available", True)),
                eligible=bool(p.get("eligible", True)),
                tactical_suitability=float(p["tactical_suitability"]),
                matchup_advantage=float(p["matchup_advantage"]),
                collective_chemistry=float(p["collective_chemistry"]),
                form_readiness=float(p["form_readiness"]),
                workload_risk=float(p["workload_risk"]),
            )
            for p in squad_raw
        ]
    except Exception as exc:
        print(json.dumps({"error": "INVALID_PAYLOAD", "detail": str(exc)}))
        return 2

    try:
        solutions, latency_ms = optimize_starting_xi(
            squad=squad,
            formation=formation,
            strategy=strategy,  # type: ignore[arg-type]
            top_k=top_k,
        )
    except ValueError as exc:
        code = "INFEASIBLE_SQUAD_CONSTRAINTS" if "INFEASIBLE" in str(exc) else "INVALID_REQUEST"
        print(json.dumps({"error": code, "detail": str(exc)}))
        return 3 if code == "INFEASIBLE_SQUAD_CONSTRAINTS" else 2

    out_solutions = []
    for sol in solutions:
        sim = simulate_match_monte_carlo(
            lineup=sol,
            opponent_strength=opponent_strength,
            n_trials=n_trials,
            seed=seed + sol.rank - 1,
        )
        out_solutions.append({
            "rank": sol.rank,
            "strategy": sol.strategy,
            "formation": sol.formation,
            "objectiveScore": sol.objective_score,
            "breakdown": sol.breakdown,
            "assignments": [
                {"slotIndex": slot_idx, "slotPosition": slot_pos, "playerId": pid}
                for slot_idx, slot_pos, pid in sol.assignments
            ],
            "simulation": {
                "visualizationMode": sim["visualization_mode"],
                "counterfactualNotice": sim["counterfactual_notice"],
                "seed": sim["seed"],
                "nTrials": sim["n_trials"],
                "winProb": sim["win_prob"],
                "drawProb": sim["draw_prob"],
                "lossProb": sim["loss_prob"],
                "winCi95HalfWidth": sim["win_ci95_half_width"],
                "expectedXg": sim["expected_xg"],
                "expectedXga": sim["expected_xga"],
            },
        })

    print(json.dumps({
        "solver": "scipy-highs-milp",
        "latencyMs": latency_ms,
        "formation": formation,
        "strategy": strategy,
        "solutions": out_solutions,
    }))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


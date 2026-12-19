"""JSON stdin/stdout CLI wrapper for Standread Context-Bounded Tactical Hypothesis Desk."""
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

    qtype = str(payload.get("questionType", "formation_shift"))
    from_fmt = str(payload.get("fromFormation", "4-3-3"))
    to_fmt = str(payload.get("toFormation", "3-5-2"))
    venue = str(payload.get("venue", "away"))
    opp_strength = float(payload.get("opponentStrength", 78.0))
    strategy = str(payload.get("strategy", "opposition_specific"))
    seed = int(payload.get("seed", 42))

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
        for p in payload["squad"]
    ]

    # Configure baseline vs counterfactual depending on questionType
    venue_adj_map = {"home": -4.0, "neutral": 0.0, "away": 4.0}
    venue_opp_adj = venue_adj_map.get(venue, 0.0)
    base_fmt, cf_fmt = from_fmt, to_fmt
    base_opp = max(20.0, min(100.0, opp_strength + venue_opp_adj))
    cf_opp = max(20.0, min(100.0, opp_strength + venue_opp_adj))
    base_strat, cf_strat = "best_overall", strategy
    prompt_text = ""
    hypothesis_text = ""

    if qtype == "formation_shift":
        prompt_text = f"What happens if we shift from {from_fmt} to {to_fmt} ({venue}) against an opponent rated {opp_strength:.0f}?"
        hypothesis_text = f"Moving to {to_fmt} alters central density and striker pairing under the '{strategy}' objective."
    elif qtype == "venue_impact":
        cf_fmt = from_fmt
        cf_strat = "best_overall"
        base_opp = max(20.0, min(100.0, opp_strength + venue_adj_map["home"]))
        cf_opp = max(20.0, min(100.0, opp_strength + venue_adj_map["away"]))
        prompt_text = f"How does switching from home to away affect our {from_fmt} against a {opp_strength:.0f}-rated opponent?"
        hypothesis_text = "Away travel/venue conditions compress attacking output and elevate defensive concession pressure."
    elif qtype == "high_line_vulnerability":
        base_strat = "possession"
        cf_strat = "counterattacking"
        cf_fmt = to_fmt
        prompt_text = f"Which shape ({from_fmt} vs {to_fmt}) better mitigates high-line transition exposure ({venue}) against {opp_strength:.0f} strength?"
        hypothesis_text = "Prioritizing matchup advantage and transition speed improves expected xG without sacrificing defensive cover."
    else:  # striker_profile_swap
        base_strat = "best_overall"
        cf_strat = "high_pressing"
        cf_fmt = from_fmt
        prompt_text = f"Does promoting a high-pressing striker profile improve expected outcome in {from_fmt} ({venue})?"
        hypothesis_text = "Higher pressing readiness raises front-line disruption at a potential trade-off in workload risk."

    try:
        base_sols, base_ms = optimize_starting_xi(squad=squad, formation=base_fmt, strategy=base_strat, top_k=1)  # type: ignore[arg-type]
        cf_sols, cf_ms = optimize_starting_xi(squad=squad, formation=cf_fmt, strategy=cf_strat, top_k=1)  # type: ignore[arg-type]
    except ValueError as exc:
        print(json.dumps({"error": "INFEASIBLE_SQUAD_CONSTRAINTS", "detail": str(exc)}))
        return 3

    # Common Random Numbers (identical seed) ensures zero spurious variance for identical configs
    base_sim = simulate_match_monte_carlo(lineup=base_sols[0], opponent_strength=base_opp, n_trials=2000, seed=seed)
    cf_sim = simulate_match_monte_carlo(lineup=cf_sols[0], opponent_strength=cf_opp, n_trials=2000, seed=seed)

    base_xg = round(float(base_sim["expected_xg"]), 3)
    cf_xg = round(float(cf_sim["expected_xg"]), 3)
    base_xga = round(float(base_sim["expected_xga"]), 3)
    cf_xga = round(float(cf_sim["expected_xga"]), 3)

    d_win_pp = round((float(cf_sim["win_prob"]) - float(base_sim["win_prob"])) * 100.0, 2)
    d_xg = round(cf_xg - base_xg, 3)
    d_xga = round(cf_xga - base_xga, 3)
    d_risk = round(cf_sols[0].breakdown["R"] - base_sols[0].breakdown["R"], 2)

    counterarguments = [
        f"Workload risk shifts by {d_risk:+.2f} pts (baseline R={base_sols[0].breakdown['R']} vs counterfactual R={cf_sols[0].breakdown['R']}).",
        "Lineup simulation assumes stationary opponent shape and does not model live in-match tactical reactions.",
        f"Monte Carlo CI95 half-width is ±{float(cf_sim['win_ci95_half_width']) * 100:.1f} pp — small deltas inside ±3 pp are statistically indistinguishable.",
    ]

    print(json.dumps({
        "dataProvenance": "SYNTHETIC_LAB_FIXTURE",
        "epistemicLabel": "HYPOTHESIS_WITH_SIMULATION",
        "questionType": qtype,
        "question": prompt_text,
        "observations": [
            f"Evaluated 19-player synthetic lab squad across {base_fmt} (strategy={base_strat}) and {cf_fmt} (strategy={cf_strat}).",
            f"Venue context: {venue}; opponent strength index: {opp_strength:.0f}/100.",
            f"HiGHS MILP solver converged in {base_ms:.2f} ms (baseline) and {cf_ms:.2f} ms (counterfactual).",
        ],
        "assumptions": [
            "Poisson goal scoring draws are conditionally independent across 2,000 Monte Carlo trials.",
            "Player attributes represent synthetic pre-match ratings without hidden injury or fatigue shocks.",
            "No causal transfer claim is made about real clubs or unplayed historical fixtures.",
        ],
        "hypotheses": [hypothesis_text],
        "simulationResults": {
            "visualizationMode": "TACTICAL_SIMULATION",
            "baseline": {
                "formation": base_fmt,
                "strategy": base_strat,
                "objectiveScore": base_sols[0].objective_score,
                "winProb": base_sim["win_prob"],
                "drawProb": base_sim["draw_prob"],
                "lossProb": base_sim["loss_prob"],
                "expectedXg": base_xg,
                "expectedXga": base_xga,
                "breakdown": base_sols[0].breakdown,
            },
            "counterfactual": {
                "formation": cf_fmt,
                "strategy": cf_strat,
                "objectiveScore": cf_sols[0].objective_score,
                "winProb": cf_sim["win_prob"],
                "drawProb": cf_sim["draw_prob"],
                "lossProb": cf_sim["loss_prob"],
                "expectedXg": cf_xg,
                "expectedXga": cf_xga,
                "breakdown": cf_sols[0].breakdown,
            },
            "delta": {
                "deltaWinPp": d_win_pp,
                "deltaXg": d_xg,
                "deltaXga": d_xga,
                "deltaWorkloadRisk": d_risk,
            },
        },
        "counterarguments": counterarguments,
        "uncertainty": {
            "winCi95HalfWidth": cf_sim["win_ci95_half_width"],
            "nTrials": 2000,
            "evidenceCoverage": "SYNTHETIC_LAB_ONLY",
            "counterfactualNotice": "Model-based counterfactual simulation — NOT a guarantee or causal historical proof.",
        },
    }))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


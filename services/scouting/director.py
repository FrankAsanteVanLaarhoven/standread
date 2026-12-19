"""Sporting Director shadow squad succession, model-derived valuation uncertainty, and acquisition cost modeller."""
from __future__ import annotations

import math

from .evaluator import POSITION_WEIGHTS, evaluate_player_position


def _age_multiplier(age: int) -> float:
    # Monotonic peak curve: youth upside -> 22-26 peak -> late-career taper
    if age <= 20:
        return 1.08
    if age == 21:
        return 1.06
    if age <= 25:
        return 1.05
    if age <= 28:
        return 1.00
    if age <= 30:
        return 0.88
    return 0.72


def _estimate_valuation_band(
    *,
    rating: float,
    uncertainty_half_width: float,
    age: int,
    league_strength_factor: float,
    contract_months_remaining: int = 24,
) -> dict[str, object]:
    """Compute a transparent MODEL-DERIVED valuation band [low, mid, high] GBP (NOT an observed market fact)."""
    rating_factor = math.exp((rating - 75.0) / 11.0)
    contract_factor = max(0.45, min(1.25, 0.55 + (contract_months_remaining / 48.0) * 0.65))
    mid_gbp = 3_800_000.0 * rating_factor * _age_multiplier(age) * max(0.6, league_strength_factor) * contract_factor
    # Wider uncertainty half-width yields wider [low, high] band
    spread = max(0.14, min(0.50, uncertainty_half_width / 85.0))
    low_gbp = round(mid_gbp * (1.0 - spread), 0)
    high_gbp = round(mid_gbp * (1.0 + spread), 0)
    return {
        "valuationType": "MODEL_DERIVED_ESTIMATE_NOT_OBSERVED_MARKET_FACT",
        "lowGbp": low_gbp,
        "midGbp": round(mid_gbp, 0),
        "highGbp": high_gbp,
        "uncertaintySpreadPct": round(spread * 100.0, 1),
        "contractMonthsAssumed": contract_months_remaining,
    }


def model_acquisition_and_shadow_squad(
    *,
    squad: list[dict[str, object]],
    candidates: list[dict[str, object]],
    target_player_id: str | None = None,
    proposed_fee_gbp: float = 4_200_000.0,
    weekly_wage_gbp: float = 28_000.0,
    contract_years: int = 4,
    agent_fee_pct: float = 8.0,
    transfer_budget_gbp: float = 8_000_000.0,
    annual_wage_cap_gbp: float = 2_200_000.0,
    contract_months_remaining: int = 24,
) -> dict[str, object]:
    if contract_years < 1 or contract_years > 7:
        raise ValueError("contract_years must be between 1 and 7")
    if agent_fee_pct < 0.0 or agent_fee_pct > 25.0:
        raise ValueError("agent_fee_pct must be between 0 and 25")

    if not candidates:
        raise ValueError("EMPTY_CANDIDATES")

    # Evaluate every candidate using the canonical 8-role formula-traced evaluator
    evaluated: list[dict[str, object]] = []
    for c in candidates:
        ev = evaluate_player_position(
            player_id=str(c["player_id"]),
            position=str(c["position"]),
            raw_percentiles={str(k): float(v) for k, v in c["raw_percentiles"].items()},  # type: ignore[union-attr]
            minutes_played=int(c["minutes_played"]),
            data_coverage=float(c["data_coverage"]),
            league_strength_factor=float(c.get("league_strength_factor", 1.0)),
            possession_adjustment=float(c.get("possession_adjustment", 1.0)),
            opponent_adjustment=float(c.get("opponent_adjustment", 1.0)),
            supporting_clip_ids=tuple(str(x) for x in c.get("supporting_clip_ids", [])),  # type: ignore[union-attr]
        )
        band = _estimate_valuation_band(
            rating=ev.rating,
            uncertainty_half_width=ev.uncertainty_half_width,
            age=int(c["age"]),
            league_strength_factor=ev.league_strength_factor,
            contract_months_remaining=contract_months_remaining,
        )
        evaluated.append({
            "playerId": ev.player_id,
            "name": str(c.get("name", ev.player_id)),
            "club": str(c.get("club", "Synthetic Lab Club")),
            "position": ev.position,
            "age": int(c["age"]),
            "leagueCode": str(c["league_code"]),
            "rating": ev.rating,
            "uncertaintyHalfWidth": ev.uncertainty_half_width,
            "insufficientEvidence": ev.insufficient_evidence,
            "formulaVersion": ev.formula_version,
            "reportedLabEstimateGbp": float(c.get("estimated_value_gbp", band["midGbp"])),
            "valuationBand": band,
            "supportingClipIds": list(ev.supporting_clip_ids),
        })

    # Shadow squad succession map across all 8 canonical roles
    shadow_squad: list[dict[str, object]] = []
    for role in POSITION_WEIGHTS:
        role_players = [
            p for p in squad
            if role in [str(x) for x in p.get("positions", [])]  # type: ignore[union-attr]
        ]
        depth = len(role_players)
        avg_age = round(sum(int(p["age"]) for p in role_players) / max(1, depth), 1)
        max_age = max((int(p["age"]) for p in role_players), default=0)
        if depth <= 2 or avg_age >= 26.5 or max_age >= 29:
            urgency = "HIGH"
        elif depth == 3 or avg_age >= 24.5:
            urgency = "MEDIUM"
        else:
            urgency = "LOW"

        replacements = sorted(
            [e for e in evaluated if e["position"] == role],
            key=lambda x: (bool(x["insufficientEvidence"]), -float(x["rating"])),
        )
        shadow_squad.append({
            "position": role,
            "currentDepth": depth,
            "averageAge": avg_age,
            "oldestAge": max_age,
            "successionUrgency": urgency,
            "currentPlayers": [
                {"playerId": str(p["player_id"]), "name": str(p.get("name", p["player_id"])), "age": int(p["age"])}
                for p in role_players
            ],
            "topReplacement": replacements[0] if replacements else None,
            "replacementCount": len(replacements),
        })

    # Select target for financial & valuation uncertainty modelling
    if target_player_id is not None:
        target = next((e for e in evaluated if e["playerId"] == target_player_id), None)
        if target is None:
            raise KeyError(f"UNKNOWN_TARGET_PLAYER: {target_player_id}")
    else:
        target = evaluated[0]

    annual_wages_gbp = round(weekly_wage_gbp * 52.0, 0)
    total_wages_gbp = round(annual_wages_gbp * contract_years, 0)
    agent_fee_gbp = round(proposed_fee_gbp * (agent_fee_pct / 100.0), 0)
    total_commitment_gbp = round(proposed_fee_gbp + agent_fee_gbp + total_wages_gbp, 0)
    annual_amortization_gbp = round(proposed_fee_gbp / contract_years, 0)
    annual_book_cost_gbp = round(annual_amortization_gbp + annual_wages_gbp, 0)
    upfront_cash_gbp = round(proposed_fee_gbp + agent_fee_gbp, 0)
    within_transfer_budget = upfront_cash_gbp <= transfer_budget_gbp
    within_wage_cap = annual_wages_gbp <= annual_wage_cap_gbp

    return {
        "dataProvenance": "SYNTHETIC_LAB_FIXTURE",
        "epistemicLabel": "MODELLED",
        "shadowSquad": shadow_squad,
        "candidates": evaluated,
        "acquisitionModel": {
            "target": target,
            "valuationType": "MODEL_DERIVED_ESTIMATE_NOT_OBSERVED_MARKET_FACT",
            "transferFeeGbp": round(proposed_fee_gbp, 0),
            "agentFeePct": agent_fee_pct,
            "agentFeeGbp": agent_fee_gbp,
            "weeklyWageGbp": round(weekly_wage_gbp, 0),
            "annualWagesGbp": annual_wages_gbp,
            "contractYears": contract_years,
            "totalGrossWagesGbp": total_wages_gbp,
            "totalCommitmentGbp": total_commitment_gbp,
            "annualAmortizationGbp": annual_amortization_gbp,
            "annualBookCostGbp": annual_book_cost_gbp,
            "transferBudgetGbp": round(transfer_budget_gbp, 0),
            "annualWageCapGbp": round(annual_wage_cap_gbp, 0),
            "withinTransferBudget": within_transfer_budget,
            "withinWageCap": within_wage_cap,
            "withinBudget": within_transfer_budget and within_wage_cap,
            "feeVsModelMidPct": round(((proposed_fee_gbp - float(target["valuationBand"]["midGbp"])) / max(1.0, float(target["valuationBand"]["midGbp"]))) * 100.0, 1),  # type: ignore[index]
        },
        "disclaimer": "Model-derived valuation bands and financial amortization are synthetic planning estimates — NOT observed transfer-market facts or club accounting advice.",
    }


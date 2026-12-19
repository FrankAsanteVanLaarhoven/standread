"""STANDREAD Academy — Longitudinal Talent Development & Projection Band Engine.

Evaluates U18-U24 prospects using the canonical formula-traced evaluator, constructs
deterministic synthetic historical progressions (T-2, T-1, Current), and projects
model-derived [p10, p50, p90] uncertainty bands gated on first-team squad depth and
sample evidence sufficiency.
"""
from __future__ import annotations

from .evaluator import evaluate_player_position


def _growth_slope(age: int, coverage: float) -> float:
    # Younger prospects have higher expected annual development slope (damped by uncertainty)
    if age <= 19:
        base = 3.2
    elif age <= 21:
        base = 2.3
    elif age <= 23:
        base = 1.4
    else:
        base = 0.7
    return round(base * (0.75 + 0.25 * max(0.2, min(1.0, coverage))), 2)


def analyze_academy_cohort(
    *,
    candidates: list[dict[str, object]],
    squad: list[dict[str, object]],
    max_age: int = 23,
    position: str | None = None,
    horizon_seasons: int = 3,
) -> dict[str, object]:
    if max_age < 17 or max_age > 26:
        raise ValueError("INVALID_MAX_AGE: must be in [17, 26]")
    if horizon_seasons < 1 or horizon_seasons > 5:
        raise ValueError("INVALID_HORIZON: must be in [1, 5]")

    pos_filter = position.upper() if position else None
    eligible_pool = [
        c for c in candidates
        if int(c["age"]) <= max_age and (pos_filter is None or str(c["position"]).upper() == pos_filter)
    ]

    prospects: list[dict[str, object]] = []
    pathway_counts = {
        "FIRST_TEAM_PROMOTION": 0,
        "STRATEGIC_LOAN_TIER_2": 0,
        "U21_LOAD_BUILDING": 0,
        "INSUFFICIENT_EVIDENCE_MONITOR": 0,
    }

    for c in eligible_pool:
        pos = str(c["position"])
        age = int(c["age"])
        minutes = int(c["minutes_played"])
        coverage = float(c["data_coverage"])
        lsf = float(c.get("league_strength_factor", 1.0))
        ev = evaluate_player_position(
            player_id=str(c["player_id"]),
            position=pos,
            raw_percentiles={str(k): float(v) for k, v in c["raw_percentiles"].items()},  # type: ignore[union-attr]
            minutes_played=minutes,
            data_coverage=coverage,
            league_strength_factor=lsf,
            possession_adjustment=float(c.get("possession_adjustment", 1.0)),
            opponent_adjustment=float(c.get("opponent_adjustment", 1.0)),
            supporting_clip_ids=tuple(str(x) for x in c.get("supporting_clip_ids", [])),  # type: ignore[union-attr]
        )

        # First-team positional depth & oldest incumbent age from canonical squad
        incumbents = [p for p in squad if pos in [str(x) for x in p.get("positions", [])]]  # type: ignore[union-attr]
        ft_depth = len(incumbents)
        ft_oldest_age = max((int(p["age"]) for p in incumbents), default=0)

        slope = _growth_slope(age, coverage)
        # Historical synthetic lab series (T-2, T-1, Current)
        history = [
            {"seasonLabel": "T-2", "age": max(15, age - 2), "rating": round(max(40.0, ev.rating - slope * 1.9), 2), "seriesClass": "SYNTHETIC_LAB_HISTORY"},
            {"seasonLabel": "T-1", "age": max(16, age - 1), "rating": round(max(42.0, ev.rating - slope * 0.95), 2), "seriesClass": "SYNTHETIC_LAB_HISTORY"},
            {"seasonLabel": "Current", "age": age, "rating": ev.rating, "seriesClass": "SYNTHETIC_LAB_HISTORY"},
        ]

        # Model-derived forward [p10, p50, p90] uncertainty fan (widens sharply for low-evidence prospects)
        base_spread = max(2.2, ev.uncertainty_half_width * 0.45)
        if ev.insufficient_evidence:
            base_spread = max(base_spread, 5.5)

        projections = []
        for h in range(1, horizon_seasons + 1):
            decay = 0.88 ** (h - 1)
            mid = round(min(96.0, ev.rating + slope * h * decay), 2)
            spread_h = round(base_spread * (1.0 + 0.42 * (h - 1)), 2)
            low = round(max(38.0, mid - spread_h), 2)
            high = round(min(99.0, mid + spread_h), 2)
            projections.append({
                "seasonLabel": f"T+{h}",
                "age": age + h,
                "p10": low,
                "p50": mid,
                "p90": high,
                "seriesClass": "MODEL_DERIVED_TRAJECTORY_BAND",
            })

        # Pathway decision gated on evidence sufficiency + rating + first-team gap
        if ev.insufficient_evidence:
            pathway = "INSUFFICIENT_EVIDENCE_MONITOR"
        elif ev.rating >= 79.0 and (ft_depth <= 2 or ft_oldest_age >= 27):
            pathway = "FIRST_TEAM_PROMOTION"
        elif ev.rating >= 72.0 and age <= 21:
            pathway = "STRATEGIC_LOAN_TIER_2"
        else:
            pathway = "U21_LOAD_BUILDING"
        pathway_counts[pathway] += 1

        readiness = round(
            min(100.0, max(10.0, ev.rating * 0.65 + min(1.0, minutes / 2000.0) * 20.0 + coverage * 15.0)),
            1,
        )
        pathway_gap = "OPEN_SLOT" if ft_depth <= 2 else ("AGING_INCUMBENT" if ft_oldest_age >= 27 else "BLOCKED_DEPTH")

        prospects.append({
            "playerId": ev.player_id,
            "name": str(c.get("name", ev.player_id)),
            "club": str(c.get("club", "Synthetic Lab Academy")),
            "position": pos,
            "preferredFoot": str(c.get("preferred_foot", "Right")),
            "age": age,
            "leagueCode": str(c["league_code"]),
            "minutesPlayed": minutes,
            "dataCoverage": round(coverage, 2),
            "currentRating": ev.rating,
            "uncertaintyHalfWidth": ev.uncertainty_half_width,
            "insufficientEvidence": ev.insufficient_evidence,
            "growthSlopePerSeason": slope,
            "readinessIndex": readiness,
            "firstTeamDepth": ft_depth,
            "firstTeamOldestAge": ft_oldest_age,
            "firstTeamPathwayGap": pathway_gap,
            "pathway": pathway,
            "history": history,
            "projections": projections,
            "clinicalMedicalAccess": "QUARANTINED_HTTP_403",
        })

    prospects.sort(key=lambda x: (bool(x["insufficientEvidence"]), -float(x["readinessIndex"])))

    return {
        "dataProvenance": "SYNTHETIC_LAB_FIXTURE",
        "clinicalMedicalAccess": "QUARANTINED_HTTP_403",
        "filters": {
            "maxAge": max_age,
            "position": pos_filter,
            "horizonSeasons": horizon_seasons,
        },
        "summary": {
            "totalProspects": len(prospects),
            "pathwayCounts": pathway_counts,
        },
        "prospects": prospects,
        "epistemicNotice": (
            "Historical ratings are synthetic lab records; forward [p10, p50, p90] trajectories "
            "are model-derived projections, NOT guaranteed player development outcomes."
        ),
    }


"""Transparent, formula-documented 8-role position evaluator with cross-league normalization."""
from __future__ import annotations

import math
from dataclasses import dataclass

FORMULA_VERSION = "standread-pos-eval-v1"

POSITION_WEIGHTS: dict[str, dict[str, float]] = {
    "GK": {"shot_stopping": 0.32, "distribution": 0.20, "positioning": 0.20, "sweeping": 0.14, "aerial_control": 0.14},
    "CB": {"defensive_positioning": 0.26, "aerial_ability": 0.22, "progressive_passing": 0.20, "recovery": 0.18, "tackling": 0.14},
    "FB": {"overlapping_runs": 0.20, "crossing": 0.20, "defensive_transitions": 0.24, "recovery_speed": 0.20, "passing": 0.16},
    "DM": {"press_resistance": 0.24, "interceptions": 0.22, "distribution": 0.22, "positional_discipline": 0.20, "aerial": 0.12},
    "CM": {"tempo_control": 0.24, "progression": 0.24, "passing_range": 0.20, "spatial_awareness": 0.18, "work_rate": 0.14},
    "AM": {"creativity": 0.28, "chance_creation": 0.26, "between_lines_movement": 0.22, "finishing": 0.14, "pressing": 0.10},
    "WINGER": {"one_v_one": 0.26, "acceleration": 0.22, "crossing": 0.18, "attacking_movement": 0.20, "defensive_tracking": 0.14},
    "STRIKER": {"finishing": 0.28, "movement": 0.22, "hold_up_play": 0.16, "pressing": 0.14, "chance_conversion": 0.20},
}


@dataclass(frozen=True)
class EvaluationResult:
    player_id: str
    position: str
    rating: float
    uncertainty_half_width: float
    insufficient_evidence: bool
    formula_version: str
    league_strength_factor: float
    contributions: dict[str, float]
    supporting_clip_ids: tuple[str, ...]


def evaluate_player_position(
    *,
    player_id: str,
    position: str,
    raw_percentiles: dict[str, float],
    minutes_played: int,
    data_coverage: float,
    league_strength_factor: float = 1.0,
    possession_adjustment: float = 1.0,
    opponent_adjustment: float = 1.0,
    supporting_clip_ids: tuple[str, ...] = (),
) -> EvaluationResult:
    if position not in POSITION_WEIGHTS:
        raise ValueError(f"Unsupported position: {position}")
    if minutes_played < 0 or not (0.0 <= data_coverage <= 1.0):
        raise ValueError("Invalid minutes_played or data_coverage")
    if league_strength_factor <= 0.0:
        raise ValueError("league_strength_factor must be positive")

    weights = POSITION_WEIGHTS[position]
    missing = [k for k in weights if k not in raw_percentiles]
    if missing:
        raise ValueError(f"Missing required attributes for {position}: {missing}")

    norm_scale = league_strength_factor * possession_adjustment * opponent_adjustment
    contributions: dict[str, float] = {}
    total = 0.0
    for attr, weight in weights.items():
        val = max(0.0, min(100.0, raw_percentiles[attr]))
        adj = min(100.0, val * norm_scale)
        contrib = round(weight * adj, 4)
        contributions[attr] = contrib
        total += contrib

    matches_eq = max(1.0, minutes_played / 90.0)
    uncertainty = min(35.0, round(100.0 / math.sqrt(matches_eq), 2))
    insufficient = minutes_played < 450 or data_coverage < 0.60

    return EvaluationResult(
        player_id=player_id,
        position=position,
        rating=round(min(100.0, total), 2),
        uncertainty_half_width=uncertainty,
        insufficient_evidence=insufficient,
        formula_version=FORMULA_VERSION,
        league_strength_factor=league_strength_factor,
        contributions=contributions,
        supporting_clip_ids=supporting_clip_ids,
    )


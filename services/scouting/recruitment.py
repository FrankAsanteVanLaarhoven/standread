"""Cross-league recruitment shortlist filter & ranker with evidence disclosure."""
from __future__ import annotations

from dataclasses import dataclass

from .evaluator import EvaluationResult


@dataclass(frozen=True)
class CandidateRecord:
    player_id: str
    position: str
    preferred_foot: str
    age: int
    estimated_value_gbp: float
    league_code: str
    evaluation: EvaluationResult
    tactical_fit: float  # 0..1


@dataclass(frozen=True)
class RecruitmentQuery:
    position: str
    preferred_foot: str | None = None
    age_min: int = 16
    age_max: int = 40
    max_value_gbp: float | None = None
    require_sufficient_evidence: bool = True


def shortlist_candidates(candidates: list[CandidateRecord], query: RecruitmentQuery) -> list[dict[str, object]]:
    ranked: list[dict[str, object]] = []
    for c in candidates:
        if c.position != query.position:
            continue
        if query.preferred_foot and c.preferred_foot.lower() != query.preferred_foot.lower():
            continue
        if not (query.age_min <= c.age <= query.age_max):
            continue
        if query.max_value_gbp is not None and c.estimated_value_gbp > query.max_value_gbp:
            continue
        if query.require_sufficient_evidence and c.evaluation.insufficient_evidence:
            continue
        composite = round(0.65 * c.evaluation.rating + 35.0 * max(0.0, min(1.0, c.tactical_fit)), 2)
        ranked.append({
            "player_id": c.player_id,
            "league_code": c.league_code,
            "age": c.age,
            "estimated_value_gbp": c.estimated_value_gbp,
            "rating": c.evaluation.rating,
            "uncertainty_half_width": c.evaluation.uncertainty_half_width,
            "insufficient_evidence": c.evaluation.insufficient_evidence,
            "tactical_fit": c.tactical_fit,
            "composite_score": composite,
            "formula_version": c.evaluation.formula_version,
            "supporting_clip_ids": list(c.evaluation.supporting_clip_ids),
        })
    ranked.sort(key=lambda r: float(r["composite_score"]), reverse=True)
    return ranked


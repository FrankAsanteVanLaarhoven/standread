"""Validation harness & temporal leakage guard for TacticalMind recommendations."""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class EvaluationSample:
    fixture_id: str
    kickoff_ts: float
    outcome_points: int  # 3 win, 1 draw, 0 loss


def assert_no_future_leakage(train: list[EvaluationSample], held_out: list[EvaluationSample]) -> None:
    if not train or not held_out:
        return
    if max(s.kickoff_ts for s in train) >= min(s.kickoff_ts for s in held_out):
        raise ValueError("FUTURE_INFORMATION_LEAKAGE")
    if {s.fixture_id for s in train} & {s.fixture_id for s in held_out}:
        raise ValueError("FIXTURE_OVERLAP_LEAKAGE")


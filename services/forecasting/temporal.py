"""Strict temporal train/test split & leakage prevention."""
from __future__ import annotations

from .models import MatchRecord


def temporal_split(matches: list[MatchRecord], cutoff_ts: float) -> tuple[list[MatchRecord], list[MatchRecord]]:
    train = sorted([m for m in matches if m.kickoff_ts < cutoff_ts], key=lambda x: x.kickoff_ts)
    test = sorted([m for m in matches if m.kickoff_ts >= cutoff_ts], key=lambda x: x.kickoff_ts)
    assert_no_temporal_leakage(train, test)
    return train, test


def assert_no_temporal_leakage(train: list[MatchRecord], test: list[MatchRecord]) -> None:
    if not train or not test:
        return
    max_train = max(m.kickoff_ts for m in train)
    min_test = min(m.kickoff_ts for m in test)
    if max_train >= min_test:
        raise ValueError(f"TEMPORAL_LEAKAGE: max_train ({max_train}) >= min_test ({min_test})")
    overlap = {m.match_id for m in train} & {m.match_id for m in test}
    if overlap:
        raise ValueError(f"MATCH_ID_LEAKAGE: overlapping matches {sorted(overlap)}")


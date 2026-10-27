"""Confidence scoring tests.

Scoring must be explainable, bounded, deterministic and monotone in the
directions a journalist would expect. Those four properties are the contract;
the specific constants are not.
"""

from __future__ import annotations

from datetime import timedelta

import pytest
from hypothesis import given
from hypothesis import strategies as st

from nqfin.domain.confidence import (
    BASE_BY_STATUS,
    MAX_SCORE,
    MIN_SCORE,
    RECENCY_HALF_LIFE,
    score_claim,
)
from nqfin.domain.enums import EvidenceKind, TruthStatus
from nqfin.domain.truth_status import build_evidence_view
from tests.conftest import T0, make_evidence, make_source

NOW = T0 + timedelta(hours=1)


def _single_support(prior: float = 0.5, *, obtained_at=None, kind=EvidenceKind.PUBLISHED_REPORT):
    src = make_source("S", organisation_id="org", reliability_prior=prior)
    ev = make_evidence(src, kind=kind, obtained_at=obtained_at or T0)
    sources = {src.id: src}
    return build_evidence_view([ev], (), {ev.id: ev}, sources), sources


class TestBounds:
    @given(status=st.sampled_from(list(TruthStatus)))
    def test_score_stays_inside_the_open_interval(self, status: TruthStatus):
        view, sources = _single_support()
        result = score_claim(status, view, sources, NOW)
        assert MIN_SCORE <= result.score <= MAX_SCORE

    def test_certainty_is_unreachable(self):
        """No evidence configuration yields 1.0. Certainty is not a state this
        system can reach, and the ceiling keeps that visible."""
        src = make_source("Perfect", organisation_id="o", reliability_prior=1.0)
        ev = make_evidence(src, kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT, obtained_at=NOW)
        view = build_evidence_view([ev], (), {ev.id: ev}, {src.id: src})
        result = score_claim(TruthStatus.CONFIRMED_FACT, view, {src.id: src}, NOW)
        assert result.score < 1.0
        assert result.score <= MAX_SCORE


class TestExplainability:
    def test_every_factor_is_named_and_explained(self):
        view, sources = _single_support()
        result = score_claim(TruthStatus.SINGLE_SOURCE_REPORT, view, sources, NOW)
        assert result.factors
        for factor in result.factors:
            assert factor.name
            assert factor.explanation
            assert factor.multiplier > 0

    def test_explanation_reconstructs_the_arithmetic(self):
        view, sources = _single_support(prior=0.9)
        result = score_claim(TruthStatus.SINGLE_SOURCE_REPORT, view, sources, NOW)
        product = result.base
        for factor in result.factors:
            product *= factor.multiplier
        assert result.score == pytest.approx(min(max(product, MIN_SCORE), MAX_SCORE))
        lines = result.explain()
        assert lines[0].startswith("base")
        assert lines[-1].startswith("=")
        assert len(lines) == len(result.factors) + 2


class TestDeterminism:
    def test_identical_inputs_give_identical_output(self):
        view, sources = _single_support()
        first = score_claim(TruthStatus.SINGLE_SOURCE_REPORT, view, sources, NOW)
        second = score_claim(TruthStatus.SINGLE_SOURCE_REPORT, view, sources, NOW)
        assert first == second


class TestMonotonicity:
    def test_a_better_source_never_lowers_the_score(self):
        low_view, low_sources = _single_support(prior=0.2)
        high_view, high_sources = _single_support(prior=0.9)
        low = score_claim(TruthStatus.SINGLE_SOURCE_REPORT, low_view, low_sources, NOW)
        high = score_claim(TruthStatus.SINGLE_SOURCE_REPORT, high_view, high_sources, NOW)
        assert high.score > low.score

    def test_more_independent_origins_raise_the_score(self):
        a = make_source("A", organisation_id="a", reliability_prior=0.7)
        b = make_source("B", organisation_id="b", reliability_prior=0.7)
        ev_a, ev_b = make_evidence(a), make_evidence(b)
        sources = {a.id: a, b.id: b}
        index = {ev_a.id: ev_a, ev_b.id: ev_b}

        one = build_evidence_view([ev_a], (), index, sources)
        two = build_evidence_view([ev_a, ev_b], (), index, sources)
        status = TruthStatus.INDEPENDENTLY_CORROBORATED
        assert (
            score_claim(status, two, sources, NOW).score
            > score_claim(status, one, sources, NOW).score
        )

    def test_refuting_evidence_lowers_the_score(self):
        a = make_source("A", organisation_id="a", reliability_prior=0.7)
        b = make_source("B", organisation_id="b", reliability_prior=0.7)
        ev_a, ev_b = make_evidence(a), make_evidence(b)
        sources = {a.id: a, b.id: b}
        index = {ev_a.id: ev_a, ev_b.id: ev_b}
        clean = build_evidence_view([ev_a], (), index, sources)
        contested = build_evidence_view([ev_a], [ev_b], index, sources)
        status = TruthStatus.SINGLE_SOURCE_REPORT
        assert (
            score_claim(status, contested, sources, NOW).score
            < score_claim(status, clean, sources, NOW).score
        )

    def test_older_evidence_scores_lower_but_never_collapses(self):
        fresh_view, fresh_sources = _single_support(obtained_at=NOW)
        stale_view, stale_sources = _single_support(obtained_at=NOW - RECENCY_HALF_LIFE * 20)
        status = TruthStatus.SINGLE_SOURCE_REPORT
        fresh = score_claim(status, fresh_view, fresh_sources, NOW)
        stale = score_claim(status, stale_view, stale_sources, NOW)
        assert stale.score < fresh.score
        # Age reduces currency, not truth: the floor keeps old facts credible.
        assert stale.score > fresh.score * 0.6

    def test_a_superseded_dependency_penalises_the_score(self):
        src = make_source("S", organisation_id="o", reliability_prior=0.7)
        ev = make_evidence(src)
        sources = {src.id: src}
        index = {ev.id: ev}
        sound = build_evidence_view([ev], (), index, sources)
        suspect = build_evidence_view([ev], (), index, sources, depends_on_superseded=True)
        status = TruthStatus.INFORMED_INFERENCE
        assert (
            score_claim(status, suspect, sources, NOW).score
            < score_claim(status, sound, sources, NOW).score
        )


class TestStatusOrdering:
    def test_the_base_ladder_is_ordered_as_documented(self):
        assert (
            BASE_BY_STATUS[TruthStatus.CONFIRMED_FACT]
            > BASE_BY_STATUS[TruthStatus.DIRECT_SOURCE_STATEMENT]
            > BASE_BY_STATUS[TruthStatus.INDEPENDENTLY_CORROBORATED]
            > BASE_BY_STATUS[TruthStatus.SINGLE_SOURCE_REPORT]
            > BASE_BY_STATUS[TruthStatus.INFORMED_INFERENCE]
            > BASE_BY_STATUS[TruthStatus.FORECAST]
            > BASE_BY_STATUS[TruthStatus.DISPUTED]
            > BASE_BY_STATUS[TruthStatus.UNRESOLVED]
            > BASE_BY_STATUS[TruthStatus.FALSE_OR_MANIPULATED]
        )

    def test_every_status_has_a_base(self):
        assert set(BASE_BY_STATUS) == set(TruthStatus)

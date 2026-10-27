"""Truth-status state machine tests."""

from __future__ import annotations

import pytest
from hypothesis import given
from hypothesis import strategies as st

from nqfin.domain.enums import (
    ADVERSE_STATUSES,
    EvidenceKind,
    SourceDirectness,
    TruthStatus,
)
from nqfin.domain.errors import EvidenceRequirementError, IllegalTransitionError
from nqfin.domain.truth_status import (
    EVIDENTIAL_STATUSES,
    MIN_INDEPENDENT_ORIGINS,
    TRANSITION_TABLE,
    apply_transition,
    build_evidence_view,
    evaluate_transition,
    is_structurally_legal,
)
from tests.conftest import make_claim, make_evidence, make_source

ALL_STATUSES = list(TruthStatus)


class TestTransitionTable:
    def test_every_status_has_an_entry(self):
        assert set(TRANSITION_TABLE) == set(TruthStatus)

    def test_no_status_transitions_to_itself(self):
        for origin, targets in TRANSITION_TABLE.items():
            assert origin not in targets, f"{origin} has a self-transition"

    def test_unresolved_is_reachable_from_everywhere(self):
        for origin, targets in TRANSITION_TABLE.items():
            if origin is TruthStatus.UNRESOLVED:
                continue
            assert TruthStatus.UNRESOLVED in targets, f"{origin} cannot retreat to UNRESOLVED"

    def test_confirmed_fact_is_never_demoted_to_a_lesser_evidential_status(self):
        """A confirmed fact is corrected, not quietly downgraded."""
        targets = TRANSITION_TABLE[TruthStatus.CONFIRMED_FACT]
        assert targets == ADVERSE_STATUSES
        assert not (targets & EVIDENTIAL_STATUSES)

    def test_false_claims_cannot_be_republished_without_passing_through_review(self):
        targets = TRANSITION_TABLE[TruthStatus.FALSE_OR_MANIPULATED]
        assert not (targets & EVIDENTIAL_STATUSES)
        assert targets == {TruthStatus.UNRESOLVED, TruthStatus.DISPUTED}

    @given(origin=st.sampled_from(ALL_STATUSES), target=st.sampled_from(ALL_STATUSES))
    def test_structural_legality_matches_the_table(self, origin, target):
        assert is_structurally_legal(origin, target) == (target in TRANSITION_TABLE[origin])


class TestIndependenceGate:
    """The gate that stops circular reporting becoming corroboration."""

    def test_single_origin_cannot_reach_independently_corroborated(self):
        wire_src = make_source("Wire", directness=SourceDirectness.DIRECT)
        wire = make_evidence(wire_src)
        aggs = [make_source(f"Agg{i}", directness=SourceDirectness.AGGREGATOR) for i in range(5)]
        rewrites = [make_evidence(a, derived_from=(wire.id,)) for a in aggs]
        index = {e.id: e for e in (wire, *rewrites)}
        sources = {s.id: s for s in (wire_src, *aggs)}

        view = build_evidence_view(rewrites, (), index, sources)
        result = evaluate_transition(
            TruthStatus.SINGLE_SOURCE_REPORT, TruthStatus.INDEPENDENTLY_CORROBORATED, view, sources
        )
        assert not result.satisfied
        assert "independent origins" in result.reasons[0]

    def test_two_genuine_origins_pass_the_gate(self):
        a = make_source("A", organisation_id="outlet-a")
        b = make_source("B", organisation_id="outlet-b")
        ev = [make_evidence(a), make_evidence(b)]
        index = {e.id: e for e in ev}
        sources = {s.id: s for s in (a, b)}
        view = build_evidence_view(ev, (), index, sources)
        assert view.independent_support_count == MIN_INDEPENDENT_ORIGINS
        assert evaluate_transition(
            TruthStatus.SINGLE_SOURCE_REPORT,
            TruthStatus.INDEPENDENTLY_CORROBORATED,
            view,
            sources,
        ).satisfied

    @given(n=st.integers(min_value=1, max_value=10))
    def test_corroboration_is_unreachable_below_the_threshold_for_any_volume(self, n: int):
        """Volume of reporting never substitutes for independence."""
        origin_src = make_source("Origin", directness=SourceDirectness.DIRECT)
        origin = make_evidence(origin_src)
        aggs = [make_source(f"Agg{i}", directness=SourceDirectness.AGGREGATOR) for i in range(n)]
        derived = [make_evidence(a, derived_from=(origin.id,)) for a in aggs]
        index = {e.id: e for e in (origin, *derived)}
        sources = {s.id: s for s in (origin_src, *aggs)}
        view = build_evidence_view(derived, (), index, sources)
        assert view.independent_support_count < MIN_INDEPENDENT_ORIGINS
        assert not evaluate_transition(
            TruthStatus.UNRESOLVED, TruthStatus.INDEPENDENTLY_CORROBORATED, view, sources
        ).satisfied


class TestConfirmedFactGate:
    def test_requires_documentary_support(self):
        src = make_source("Reporter")
        ev = make_evidence(src, kind=EvidenceKind.PUBLISHED_REPORT)
        sources = {src.id: src}
        view = build_evidence_view([ev], (), {ev.id: ev}, sources)
        result = evaluate_transition(
            TruthStatus.INDEPENDENTLY_CORROBORATED, TruthStatus.CONFIRMED_FACT, view, sources
        )
        assert not result.satisfied

    def test_official_announcement_confirms(self):
        src = make_source("Club", directness=SourceDirectness.DIRECT, reliability_prior=0.99)
        ev = make_evidence(src, kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT)
        sources = {src.id: src}
        view = build_evidence_view([ev], (), {ev.id: ev}, sources)
        assert evaluate_transition(
            TruthStatus.SINGLE_SOURCE_REPORT, TruthStatus.CONFIRMED_FACT, view, sources
        ).satisfied

    def test_documentary_refutation_blocks_confirmation(self):
        club = make_source("Club", directness=SourceDirectness.DIRECT)
        support = make_evidence(club, kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT)
        registry = make_source("Registry", directness=SourceDirectness.DIRECT)
        refute = make_evidence(registry, kind=EvidenceKind.REGISTRATION_RECORD)
        sources = {club.id: club, registry.id: registry}
        index = {support.id: support, refute.id: refute}
        view = build_evidence_view([support], [refute], index, sources)
        result = evaluate_transition(
            TruthStatus.SINGLE_SOURCE_REPORT, TruthStatus.CONFIRMED_FACT, view, sources
        )
        assert not result.satisfied
        assert any("refuting" in r for r in result.reasons)

    def test_retracted_support_does_not_confirm(self):
        src = make_source("Club", directness=SourceDirectness.DIRECT)
        ev = make_evidence(src, kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT)
        sources = {src.id: src}
        view = build_evidence_view(
            [ev], (), {ev.id: ev}, sources, retracted_evidence_ids=frozenset({ev.id})
        )
        assert not evaluate_transition(
            TruthStatus.SINGLE_SOURCE_REPORT, TruthStatus.CONFIRMED_FACT, view, sources
        ).satisfied


class TestOtherGates:
    def test_direct_source_statement_requires_a_direct_source(self):
        indirect = make_source("Briefed reporter", directness=SourceDirectness.INDIRECT)
        ev = make_evidence(indirect, kind=EvidenceKind.ON_RECORD_STATEMENT)
        sources = {indirect.id: indirect}
        view = build_evidence_view([ev], (), {ev.id: ev}, sources)
        assert not evaluate_transition(
            TruthStatus.UNRESOLVED, TruthStatus.DIRECT_SOURCE_STATEMENT, view, sources
        ).satisfied

    def test_disputed_requires_both_sides(self):
        src = make_source("A")
        ev = make_evidence(src)
        sources = {src.id: src}
        view = build_evidence_view([ev], (), {ev.id: ev}, sources)
        assert not evaluate_transition(
            TruthStatus.SINGLE_SOURCE_REPORT, TruthStatus.DISPUTED, view, sources
        ).satisfied

    def test_false_requires_documentary_refutation(self):
        a, b = make_source("A"), make_source("B")
        support, refute = make_evidence(a), make_evidence(b)
        sources = {a.id: a, b.id: b}
        index = {support.id: support, refute.id: refute}
        view = build_evidence_view([support], [refute], index, sources)
        assert not evaluate_transition(
            TruthStatus.SINGLE_SOURCE_REPORT, TruthStatus.FALSE_OR_MANIPULATED, view, sources
        ).satisfied

    def test_forecast_requires_a_horizon(self):
        src = make_source("Analyst")
        ev = make_evidence(src, kind=EvidenceKind.DATA_OBSERVATION)
        sources = {src.id: src}
        without = build_evidence_view([ev], (), {ev.id: ev}, sources)
        with_horizon = build_evidence_view([ev], (), {ev.id: ev}, sources, forecast_horizon_days=30)
        assert not evaluate_transition(
            TruthStatus.UNRESOLVED, TruthStatus.FORECAST, without, sources
        ).satisfied
        assert evaluate_transition(
            TruthStatus.UNRESOLVED, TruthStatus.FORECAST, with_horizon, sources
        ).satisfied

    def test_unresolved_is_always_available(self):
        view = build_evidence_view((), (), {}, {})
        for origin in TruthStatus:
            if origin is TruthStatus.UNRESOLVED:
                continue
            assert evaluate_transition(origin, TruthStatus.UNRESOLVED, view, {}).satisfied


class TestApplyTransition:
    def test_illegal_transition_raises(self):
        claim = make_claim(status=TruthStatus.CONFIRMED_FACT)
        view = build_evidence_view((), (), {}, {})
        with pytest.raises(IllegalTransitionError):
            apply_transition(claim, TruthStatus.SINGLE_SOURCE_REPORT, view, {})

    def test_unsupported_transition_raises_with_reasons(self):
        claim = make_claim(status=TruthStatus.UNRESOLVED)
        view = build_evidence_view((), (), {}, {})
        with pytest.raises(EvidenceRequirementError) as exc:
            apply_transition(claim, TruthStatus.SINGLE_SOURCE_REPORT, view, {})
        assert exc.value.reasons

    def test_successor_is_a_new_node_and_the_original_is_untouched(self):
        src = make_source("A")
        ev = make_evidence(src)
        sources = {src.id: src}
        view = build_evidence_view([ev], (), {ev.id: ev}, sources)
        claim = make_claim()
        successor = apply_transition(claim, TruthStatus.SINGLE_SOURCE_REPORT, view, sources)
        assert successor.id != claim.id
        assert successor.revision == claim.revision + 1
        assert claim.status is TruthStatus.UNRESOLVED
        assert successor.statement == claim.statement

"""Correction propagation.

The KPI is "corrections propagate in minutes". These tests assert the stronger
property that makes the KPI meaningful: after a correction, no active claim is
left standing on the corrected premise.
"""

from __future__ import annotations

from datetime import timedelta

from nqfin.domain.corrections import find_stale_dependencies, propagate_correction
from nqfin.domain.enums import EvidenceKind, SourceDirectness, Stance, TruthStatus
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.models import Evidence
from tests.conftest import T0, attach, make_claim, make_evidence, make_source


def _confirmed_claim(graph: ProvenanceGraph, statement: str):  # type: ignore[no-untyped-def]
    club = graph.add_source(
        make_source(f"{statement} club", directness=SourceDirectness.DIRECT, reliability_prior=0.95)
    )
    claim = graph.add_claim(make_claim(statement))
    ev = graph.add_evidence(make_evidence(club, kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT))
    attach(graph, claim, ev)
    return graph.transition_claim(claim.id, TruthStatus.CONFIRMED_FACT, T0), club


class TestPropagation:
    def test_a_dependent_inference_is_driven_to_unresolved(self, graph: ProvenanceGraph):
        premise, _club = _confirmed_claim(graph, "Player X signed for Club Y")

        analyst = graph.add_source(make_source("Analyst", organisation_id="nq"))
        inference = graph.add_claim(make_claim("Club Y will now sell Player Z"))
        analysis = graph.add_evidence(make_evidence(analyst))
        attach(graph, inference, analysis)
        promoted = graph.transition_claim(inference.id, TruthStatus.INFORMED_INFERENCE, T0)
        graph.add_dependency(promoted.id, premise.id, T0)

        # The premise turns out to be false.
        registry = graph.add_source(
            make_source("League registry", directness=SourceDirectness.DIRECT)
        )
        refutation = graph.add_evidence(
            make_evidence(registry, kind=EvidenceKind.REGISTRATION_RECORD)
        )
        attach(graph, premise, refutation, Stance.REFUTES)
        corrected = graph.transition_claim(premise.id, TruthStatus.FALSE_OR_MANIPULATED, T0)
        assert corrected.status is TruthStatus.FALSE_OR_MANIPULATED

        report = propagate_correction(
            graph, premise.id, T0, completed_at=T0 + timedelta(seconds=30)
        )

        assert report.propagated_count == 1
        impact = report.impacts[0]
        assert impact.previous_status is TruthStatus.INFORMED_INFERENCE
        assert impact.new_status is TruthStatus.UNRESOLVED
        assert impact.reasons
        assert report.duration_seconds == 30

    def test_propagation_reaches_a_transitive_chain(self, graph: ProvenanceGraph):
        premise, _ = _confirmed_claim(graph, "root fact")
        analyst = graph.add_source(make_source("Analyst", organisation_id="nq"))

        previous = premise
        chain = []
        for i in range(4):
            claim = graph.add_claim(make_claim(f"inference {i}"))
            ev = graph.add_evidence(make_evidence(analyst))
            attach(graph, claim, ev)
            promoted = graph.transition_claim(claim.id, TruthStatus.INFORMED_INFERENCE, T0)
            graph.add_dependency(promoted.id, previous.id, T0)
            chain.append(promoted)
            previous = promoted

        graph.transition_claim(premise.id, TruthStatus.UNRESOLVED, T0)
        report = propagate_correction(graph, premise.id, T0)

        assert report.propagated_count == len(chain)
        assert find_stale_dependencies(graph) == ()

    def test_no_stale_dependencies_remain_after_propagation(self, graph: ProvenanceGraph):
        premise, _ = _confirmed_claim(graph, "root fact")
        analyst = graph.add_source(make_source("Analyst", organisation_id="nq"))
        for i in range(3):
            claim = graph.add_claim(make_claim(f"dependent {i}"))
            ev = graph.add_evidence(make_evidence(analyst))
            attach(graph, claim, ev)
            promoted = graph.transition_claim(claim.id, TruthStatus.INFORMED_INFERENCE, T0)
            graph.add_dependency(promoted.id, premise.id, T0)

        graph.transition_claim(premise.id, TruthStatus.UNRESOLVED, T0)
        propagate_correction(graph, premise.id, T0)

        assert find_stale_dependencies(graph) == ()
        graph.assert_invariants()

    def test_propagation_is_idempotent(self, graph: ProvenanceGraph):
        premise, _ = _confirmed_claim(graph, "root fact")
        analyst = graph.add_source(make_source("Analyst", organisation_id="nq"))
        claim = graph.add_claim(make_claim("dependent"))
        ev = graph.add_evidence(make_evidence(analyst))
        attach(graph, claim, ev)
        promoted = graph.transition_claim(claim.id, TruthStatus.INFORMED_INFERENCE, T0)
        graph.add_dependency(promoted.id, premise.id, T0)

        graph.transition_claim(premise.id, TruthStatus.UNRESOLVED, T0)
        first = propagate_correction(graph, premise.id, T0)
        second = propagate_correction(graph, premise.id, T0)

        assert first.propagated_count == 1
        assert second.propagated_count == 0

    def test_a_claim_standing_on_its_own_evidence_survives(self, graph: ProvenanceGraph):
        """Propagation must not flatten claims that never needed the premise."""
        premise, _ = _confirmed_claim(graph, "root fact")
        independent, _ = _confirmed_claim(graph, "unrelated fact")

        graph.transition_claim(premise.id, TruthStatus.UNRESOLVED, T0)
        report = propagate_correction(graph, premise.id, T0)

        assert report.propagated_count == 0
        assert graph.current_revision(independent.id).status is TruthStatus.CONFIRMED_FACT


class TestRetractionPropagation:
    def test_retracting_the_only_support_collapses_the_claim(self, graph: ProvenanceGraph):
        outlet = graph.add_source(make_source("Outlet", organisation_id="o", reliability_prior=0.8))
        claim = graph.add_claim(make_claim("Player X in talks"))
        ev = graph.add_evidence(make_evidence(outlet))
        attach(graph, claim, ev)
        promoted = graph.transition_claim(claim.id, TruthStatus.SINGLE_SOURCE_REPORT, T0)

        notice = Evidence(
            kind=EvidenceKind.RETRACTION_NOTICE,
            source_id=outlet.id,
            summary="withdrawn",
            created_at=T0,
            obtained_at=T0,
        )
        graph.retract_evidence(ev.id, notice, T0)

        view = graph.evidence_view(promoted.id)
        assert not view.active_supporting
        graph.transition_claim(promoted.id, TruthStatus.UNRESOLVED, T0)
        assert graph.current_revision(promoted.id).status is TruthStatus.UNRESOLVED

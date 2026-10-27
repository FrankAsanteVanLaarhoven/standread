"""Append-only guarantees of the provenance graph."""

from __future__ import annotations

import pytest

from nqfin.domain.enums import EdgeType, EvidenceKind, SourceDirectness, Stance, TruthStatus
from nqfin.domain.errors import (
    AppendOnlyViolationError,
    CyclicProvenanceError,
    UnknownNodeError,
)
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.models import Evidence
from tests.conftest import T0, attach, make_claim, make_evidence, make_source


class TestAppendOnly:
    def test_a_node_cannot_be_added_twice(self, graph: ProvenanceGraph):
        src = graph.add_source(make_source("A"))
        with pytest.raises(AppendOnlyViolationError):
            graph.add_source(src)

    def test_there_is_no_mutation_api(self):
        """Guards against a future contributor adding an update or delete path.

        The audit properties of this system depend on there being no such
        method; a test is cheaper than rediscovering that in an incident.
        """
        forbidden = {"update", "delete", "remove", "edit", "set_status", "patch"}
        exposed = {name for name in dir(ProvenanceGraph) if not name.startswith("_")}
        assert not (exposed & forbidden), f"mutation API appeared: {exposed & forbidden}"

    def test_correcting_a_claim_leaves_the_original_readable(self, graph: ProvenanceGraph):
        src = graph.add_source(make_source("A", reliability_prior=0.7))
        claim = graph.add_claim(make_claim())
        ev = graph.add_evidence(make_evidence(src))
        attach(graph, claim, ev)

        successor = graph.transition_claim(claim.id, TruthStatus.SINGLE_SOURCE_REPORT, T0)

        assert graph.claim(claim.id).status is TruthStatus.UNRESOLVED
        assert graph.is_superseded(claim.id)
        assert graph.current_revision(claim.id).id == successor.id

    def test_a_claim_cannot_be_superseded_twice(self, graph: ProvenanceGraph):
        claim = graph.add_claim(make_claim())
        first = graph.add_claim(make_claim("first"))
        graph.supersede(claim.id, first, T0)
        second = graph.add_claim(make_claim("second"))
        with pytest.raises(AppendOnlyViolationError):
            graph.supersede(claim.id, second, T0)

    def test_a_claim_cannot_supersede_itself(self, graph: ProvenanceGraph):
        claim = graph.add_claim(make_claim())
        with pytest.raises(CyclicProvenanceError):
            graph.supersede(claim.id, claim, T0)


class TestReferentialIntegrity:
    def test_evidence_requires_a_known_source(self, graph: ProvenanceGraph):
        orphan = make_source("Unregistered")
        with pytest.raises(UnknownNodeError):
            graph.add_evidence(make_evidence(orphan))

    def test_derivation_requires_known_parents(self, graph: ProvenanceGraph):
        src = graph.add_source(make_source("A"))
        ghost = make_evidence(src)
        with pytest.raises(UnknownNodeError):
            graph.add_evidence(make_evidence(src, derived_from=(ghost.id,)))

    def test_assertion_requires_known_endpoints(self, graph: ProvenanceGraph):
        claim = graph.add_claim(make_claim())
        src = make_source("A")
        with pytest.raises(UnknownNodeError):
            attach(graph, claim, make_evidence(src))

    def test_circular_dependencies_are_rejected(self, graph: ProvenanceGraph):
        a = graph.add_claim(make_claim("a"))
        b = graph.add_claim(make_claim("b"))
        graph.add_dependency(b.id, a.id, T0)
        with pytest.raises(CyclicProvenanceError):
            graph.add_dependency(a.id, b.id, T0)


class TestEdges:
    def test_evidence_records_its_source_and_derivation_edges(self, graph: ProvenanceGraph):
        src = graph.add_source(make_source("A"))
        parent = graph.add_evidence(make_evidence(src))
        child = graph.add_evidence(make_evidence(src, derived_from=(parent.id,)))

        kinds = {(e.edge_type, e.source_id, e.target_id) for e in graph.edges}
        assert (EdgeType.ATTRIBUTED_TO_SOURCE, child.id, src.id) in kinds
        assert (EdgeType.DERIVED_FROM, child.id, parent.id) in kinds

    def test_supersession_edge_points_from_new_to_old(self, graph: ProvenanceGraph):
        old = graph.add_claim(make_claim("old"))
        new = graph.add_claim(make_claim("new"))
        graph.supersede(old.id, new, T0)
        assert any(
            e.edge_type is EdgeType.SUPERSEDES and e.source_id == new.id and e.target_id == old.id
            for e in graph.edges
        )


class TestRetraction:
    def test_retracted_evidence_stops_supporting_but_is_not_deleted(self, graph: ProvenanceGraph):
        src = graph.add_source(make_source("Outlet", reliability_prior=0.8))
        claim = graph.add_claim(make_claim())
        ev = graph.add_evidence(make_evidence(src, kind=EvidenceKind.PUBLISHED_REPORT))
        attach(graph, claim, ev)
        assert graph.evidence_view(claim.id).active_supporting

        notice = Evidence(
            kind=EvidenceKind.RETRACTION_NOTICE,
            source_id=src.id,
            summary="we withdraw this report",
            created_at=T0,
            obtained_at=T0,
        )
        graph.retract_evidence(ev.id, notice, T0)

        view = graph.evidence_view(claim.id)
        assert view.supporting  # still recorded
        assert not view.active_supporting  # no longer counts
        assert graph.evidence_index[ev.id] == ev  # still readable
        assert graph.is_retracted(ev.id)


class TestEvidenceView:
    def test_stances_are_separated(self, graph: ProvenanceGraph):
        a = graph.add_source(make_source("A", organisation_id="a"))
        b = graph.add_source(make_source("B", organisation_id="b"))
        claim = graph.add_claim(make_claim())
        support = graph.add_evidence(make_evidence(a))
        refute = graph.add_evidence(make_evidence(b))
        attach(graph, claim, support, Stance.SUPPORTS)
        attach(graph, claim, refute, Stance.REFUTES)

        view = graph.evidence_view(claim.id)
        assert [e.id for e in view.supporting] == [support.id]
        assert [e.id for e in view.refuting] == [refute.id]

    def test_independence_is_computed_over_active_support_only(self, graph: ProvenanceGraph):
        a = graph.add_source(make_source("A", organisation_id="a"))
        b = graph.add_source(make_source("B", organisation_id="b"))
        claim = graph.add_claim(make_claim())
        ev_a = graph.add_evidence(make_evidence(a))
        ev_b = graph.add_evidence(make_evidence(b))
        attach(graph, claim, ev_a)
        attach(graph, claim, ev_b)
        assert graph.evidence_view(claim.id).independent_support_count == 2

        notice = Evidence(
            kind=EvidenceKind.RETRACTION_NOTICE,
            source_id=b.id,
            summary="withdrawn",
            created_at=T0,
            obtained_at=T0,
        )
        graph.retract_evidence(ev_b.id, notice, T0)
        assert graph.evidence_view(claim.id).independent_support_count == 1


class TestInvariants:
    def test_a_well_formed_graph_passes(self, graph: ProvenanceGraph):
        src = graph.add_source(
            make_source("Club", directness=SourceDirectness.DIRECT, reliability_prior=0.95)
        )
        claim = graph.add_claim(make_claim())
        ev = graph.add_evidence(make_evidence(src, kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT))
        attach(graph, claim, ev)
        graph.transition_claim(claim.id, TruthStatus.CONFIRMED_FACT, T0)
        graph.assert_invariants()

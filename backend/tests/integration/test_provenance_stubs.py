"""A cited source we cannot reach is recorded, and never counted as corroboration.

Before ADR-0021 the graph refused evidence citing an unknown parent, which lost
the citing report *and* the fact that its provenance was incomplete. The second
loss is the worse one: incompleteness is a finding.

The danger in fixing it is the opposite error. Two reports each citing something
nobody can read must not read as two-way confirmation. Every test below is one
of those two failures.
"""

from __future__ import annotations

from datetime import timedelta

import pytest

from nqfin.domain.enums import EvidenceKind, SourceDirectness, StubStatus, TruthStatus
from nqfin.domain.errors import AppendOnlyViolationError, UnknownNodeError
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import StubId
from nqfin.domain.independence import (
    count_independent,
    count_verifiable_independent,
    is_verifiable,
    origin_keys,
)
from nqfin.domain.models import Evidence, ProvenanceStub
from tests.conftest import T0, attach, make_claim, make_evidence, make_source


@pytest.fixture
def graph() -> ProvenanceGraph:
    return ProvenanceGraph()


def _stub(graph: ProvenanceGraph, reference: str = "https://paywalled.example/story") -> StubId:
    return graph.add_stub(
        ProvenanceStub(
            external_reference=reference,
            status=StubStatus.PAYWALLED,
            asserted_title="The original story",
            asserted_publisher="Some Outlet",
            first_observed_at=T0,
        )
    ).id


def _citing(graph: ProvenanceGraph, stub_id: StubId, name: str = "Citing outlet") -> Evidence:
    source = graph.add_source(make_source(name, directness=SourceDirectness.AGGREGATOR))
    return graph.add_evidence(
        Evidence(
            kind=EvidenceKind.PUBLISHED_REPORT,
            source_id=source.id,
            summary=f"{name} cites an unreachable source",
            cites_stubs=(stub_id,),
            obtained_at=T0,
            created_at=T0,
        )
    )


class TestTheCitingReportIsKept:
    def test_evidence_citing_an_unreachable_source_is_accepted(self, graph):
        """The behaviour that used to discard the report."""
        stub_id = _stub(graph)
        evidence = _citing(graph, stub_id)
        assert evidence.id in graph.evidence_index
        assert evidence.cites_stubs == (stub_id,)

    def test_the_gap_is_visible_rather_than_implied(self, graph):
        stub_id = _stub(graph)
        _citing(graph, stub_id)
        stub = graph.stubs[stub_id]
        assert stub.status is StubStatus.PAYWALLED
        assert stub.external_reference.startswith("https://")

    def test_an_unregistered_stub_is_still_refused(self, graph):
        """A stub id nobody registered would make the gap invisible again."""
        source = graph.add_source(make_source("Outlet", directness=SourceDirectness.AGGREGATOR))
        with pytest.raises(UnknownNodeError, match="unknown provenance stub"):
            graph.add_evidence(
                Evidence(
                    kind=EvidenceKind.PUBLISHED_REPORT,
                    source_id=source.id,
                    summary="x",
                    cites_stubs=(StubId("stb_never_registered"),),
                )
            )

    def test_unknown_parent_evidence_is_still_refused(self, graph):
        """Only *stubs* are admissible gaps. A dangling evidence id is a bug."""
        source = graph.add_source(make_source("Outlet", directness=SourceDirectness.AGGREGATOR))
        with pytest.raises(UnknownNodeError, match="unknown parent evidence"):
            graph.add_evidence(
                make_evidence(source, derived_from=("evd_nonexistent",))  # type: ignore[arg-type]
            )


class TestAStubIsNeverCorroboration:
    def test_a_stub_root_is_not_verifiable(self, graph):
        stub_id = _stub(graph)
        evidence = _citing(graph, stub_id)
        roots = origin_keys(evidence, graph.evidence_index, graph.sources)
        assert roots
        assert not any(is_verifiable(root) for root in roots)

    def test_two_reports_citing_one_unreachable_source_are_not_two_lineages(self, graph):
        """The laundering this ADR forbids, stated as arithmetic."""
        stub_id = _stub(graph)
        first = _citing(graph, stub_id, "Outlet A")
        second = _citing(graph, stub_id, "Outlet B")
        assert (
            count_verifiable_independent([first, second], graph.evidence_index, graph.sources) == 0
        )

    def test_two_reports_citing_different_unreachable_sources_are_still_not_corroboration(
        self, graph
    ):
        """The sharper case. Different stubs, so they do not *share* a root —
        and neither root is anything anyone can check."""
        first = _citing(graph, _stub(graph, "https://a.example/x"), "Outlet A")
        second = _citing(graph, _stub(graph, "https://b.example/y"), "Outlet B")
        assert (
            count_verifiable_independent([first, second], graph.evidence_index, graph.sources) == 0
        )
        # They are two *groups* — the older count still says two, which is why
        # the verifiable count exists rather than replacing it silently.
        assert count_independent([first, second], graph.evidence_index, graph.sources) == 2

    def test_a_real_report_alongside_a_citation_counts_once(self, graph):
        stub_id = _stub(graph)
        citing = _citing(graph, stub_id)
        real_source = graph.add_source(make_source("Registry", directness=SourceDirectness.DIRECT))
        real = graph.add_evidence(make_evidence(real_source, kind=EvidenceKind.REGISTRATION_RECORD))
        assert (
            count_verifiable_independent([citing, real], graph.evidence_index, graph.sources) == 1
        )

    def test_a_stub_cannot_confirm_a_claim(self, graph):
        """Confirmation needs a document we hold. We hold a citation."""
        from nqfin.domain.errors import EvidenceRequirementError

        stub_id = _stub(graph)
        citing = _citing(graph, stub_id)
        claim = graph.add_claim(make_claim("Player signs"))
        attach(graph, claim, citing)
        with pytest.raises(EvidenceRequirementError):
            graph.transition_claim(claim.id, TruthStatus.CONFIRMED_FACT, T0 + timedelta(hours=1))


class TestResolution:
    def test_a_stub_can_be_resolved_later(self, graph):
        stub_id = _stub(graph)
        citing = _citing(graph, stub_id)
        real_source = graph.add_source(make_source("Original", directness=SourceDirectness.DIRECT))
        real = graph.add_evidence(make_evidence(real_source, kind=EvidenceKind.PRIMARY_DOCUMENT))
        graph.resolve_stub(stub_id, real, T0 + timedelta(days=1))
        assert graph.resolved_stub(stub_id) == real.id
        assert citing.cites_stubs == (stub_id,)

    def test_resolution_does_not_rewrite_the_citing_evidence(self, graph):
        """A report that cited an inaccessible source did cite one.

        What we could see at the time is part of the audit trail.
        """
        stub_id = _stub(graph)
        citing = _citing(graph, stub_id)
        before = graph.evidence_index[citing.id]
        real_source = graph.add_source(make_source("Original", directness=SourceDirectness.DIRECT))
        graph.resolve_stub(
            stub_id,
            make_evidence(real_source, kind=EvidenceKind.PRIMARY_DOCUMENT),
            T0 + timedelta(days=1),
        )
        assert graph.evidence_index[citing.id] == before

    def test_a_stub_cannot_be_resolved_twice(self, graph):
        stub_id = _stub(graph)
        source = graph.add_source(make_source("Original", directness=SourceDirectness.DIRECT))
        graph.resolve_stub(stub_id, make_evidence(source), T0 + timedelta(days=1))
        with pytest.raises(AppendOnlyViolationError, match="already resolved"):
            graph.resolve_stub(stub_id, make_evidence(source), T0 + timedelta(days=2))

    def test_resolving_an_unknown_stub_is_refused(self, graph):
        source = graph.add_source(make_source("Original", directness=SourceDirectness.DIRECT))
        with pytest.raises(UnknownNodeError, match="unknown stub"):
            graph.resolve_stub(StubId("stb_nope"), make_evidence(source), T0)

    def test_adding_the_same_stub_twice_is_refused(self, graph):
        stub = ProvenanceStub(external_reference="https://x.example", first_observed_at=T0)
        graph.add_stub(stub)
        with pytest.raises(AppendOnlyViolationError, match="already exists"):
            graph.add_stub(stub)


class TestTheModelSaysWhatItHolds:
    def test_asserted_fields_are_named_as_attributions(self):
        """`title` would read as the document's title. The document may not exist."""
        fields = set(ProvenanceStub.model_fields)
        assert {"asserted_title", "asserted_publisher", "asserted_published_at"} <= fields
        assert "title" not in fields
        assert "publisher" not in fields

    def test_the_status_vocabulary_stays_narrow(self):
        """Each value is something a person could check; none asserts content."""
        assert {s.value for s in StubStatus} == {
            "uningested",
            "inaccessible",
            "paywalled",
            "deleted",
            "unknown",
        }


class TestStubsSurviveStorage:
    def test_a_stub_and_its_citation_round_trip(self):
        from sqlalchemy import create_engine

        from nqfin.persistence.store import create_schema, dump_graph, load_graph

        graph = ProvenanceGraph()
        stub_id = _stub(graph)
        citing = _citing(graph, stub_id)

        engine = create_engine("sqlite+pysqlite:///:memory:")
        create_schema(engine)
        with engine.begin() as conn:
            dump_graph(graph, conn)
        with engine.connect() as conn:
            restored = load_graph(conn)

        assert restored.stubs[stub_id].status is StubStatus.PAYWALLED
        assert restored.stubs[stub_id].asserted_publisher == "Some Outlet"
        assert restored.evidence_index[citing.id].cites_stubs == (stub_id,)

    def test_a_resolution_round_trips_without_rewriting_the_citation(self):
        from sqlalchemy import create_engine

        from nqfin.persistence.store import create_schema, dump_graph, load_graph

        graph = ProvenanceGraph()
        stub_id = _stub(graph)
        citing = _citing(graph, stub_id)
        original = graph.add_source(make_source("Original", directness=SourceDirectness.DIRECT))
        real = graph.add_evidence(make_evidence(original, kind=EvidenceKind.PRIMARY_DOCUMENT))
        graph.resolve_stub(stub_id, real, T0 + timedelta(days=1))

        engine = create_engine("sqlite+pysqlite:///:memory:")
        create_schema(engine)
        with engine.begin() as conn:
            dump_graph(graph, conn)
        with engine.connect() as conn:
            restored = load_graph(conn)

        assert restored.resolved_stub(stub_id) == real.id
        assert restored.evidence_index[citing.id].cites_stubs == (stub_id,)

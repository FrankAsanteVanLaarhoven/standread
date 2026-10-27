"""Ingestion end to end, against the independence engine.

The conformance suite proves adapters emit the right records. These prove that
the records, once in the graph, produce the right *answers* - which is the only
thing that matters to a journalist.
"""

from __future__ import annotations

from datetime import timedelta

import pytest

from nqfin.domain.enums import TruthStatus
from nqfin.domain.errors import EvidenceRequirementError
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.models import Assertion, Claim
from nqfin.domain.public_status import project
from nqfin.ingestion.adapters import (
    LicensedFeedAdapter,
    OfficialAnnouncementAdapter,
    SocialPostAdapter,
)
from nqfin.ingestion.mapper import IngestionMapper
from nqfin.ingestion.models import RawItem
from tests.conftest import T0

PUBLISHED = T0


def _post(external_id: str, handle: str, **kwargs) -> RawItem:  # type: ignore[no-untyped-def]
    return RawItem(
        provider="social",
        external_id=external_id,
        text=f"report {external_id}",
        author_handle=handle,
        published_at=PUBLISHED,
        **kwargs,
    )


@pytest.fixture
def graph() -> ProvenanceGraph:
    return ProvenanceGraph()


@pytest.fixture
def mapper(graph: ProvenanceGraph) -> IngestionMapper:
    return IngestionMapper(graph=graph)


def _attach_all(graph: ProvenanceGraph, claim: Claim, evidence_ids) -> None:  # type: ignore[no-untyped-def]
    for evidence_id in evidence_ids:
        graph.add_assertion(Assertion(claim_id=claim.id, evidence_id=evidence_id, asserted_at=T0))


class TestCircularReportingThroughIngestion:
    def test_a_wire_story_and_four_republications_are_one_origin(self, graph, mapper):
        """The acid test. This is the failure the platform exists to prevent,
        exercised through the real ingestion path rather than hand-built nodes."""
        adapter = SocialPostAdapter()
        wire = _post("wire-1", "wire_desk", author_is_party=True)
        rewrites = [
            _post(
                f"rewrite-{i}",
                f"aggregator_{i}",
                author_is_aggregator=True,
                repost_of_external_id="wire-1",
            )
            for i in range(4)
        ]

        result = mapper.ingest([adapter.normalise(item) for item in (wire, *rewrites)], T0)
        assert result.created == 5
        assert result.stub_origins == 0

        claim = graph.add_claim(Claim(statement="Player X joins Club Y", created_at=T0))
        _attach_all(graph, claim, result.evidence_ids)

        view = graph.evidence_view(claim.id)
        assert len(view.active_supporting) == 5
        assert view.independent_support_count == 1

        with pytest.raises(EvidenceRequirementError):
            graph.transition_claim(claim.id, TruthStatus.INDEPENDENTLY_CORROBORATED, T0)

    def test_genuinely_separate_reporting_does_corroborate(self, graph, mapper):
        """The suite must not simply refuse everything."""
        adapter = SocialPostAdapter()
        posts = [
            _post("a-1", "reporter_a", author_organisation="outlet-a"),
            _post("b-1", "reporter_b", author_organisation="outlet-b"),
        ]
        result = mapper.ingest([adapter.normalise(p) for p in posts], T0)

        claim = graph.add_claim(Claim(statement="Player X joins Club Y", created_at=T0))
        _attach_all(graph, claim, result.evidence_ids)

        assert graph.evidence_view(claim.id).independent_support_count == 2
        promoted = graph.transition_claim(claim.id, TruthStatus.INDEPENDENTLY_CORROBORATED, T0)
        assert promoted.status is TruthStatus.INDEPENDENTLY_CORROBORATED

    def test_colleagues_at_one_outlet_do_not_corroborate_each_other(self, graph, mapper):
        adapter = SocialPostAdapter()
        posts = [
            _post("a-1", "reporter_a", author_organisation="outlet-a"),
            _post("a-2", "reporter_a2", author_organisation="outlet-a"),
        ]
        result = mapper.ingest([adapter.normalise(p) for p in posts], T0)
        claim = graph.add_claim(Claim(statement="claim", created_at=T0))
        _attach_all(graph, claim, result.evidence_ids)
        assert graph.evidence_view(claim.id).independent_support_count == 1


class TestReplaySafety:
    def test_reingesting_a_batch_creates_nothing_new(self, graph, mapper):
        """Streams redeliver. If redelivery created new nodes, duplicate
        delivery would be indistinguishable from corroboration."""
        adapter = SocialPostAdapter()
        records = [adapter.normalise(_post("a-1", "reporter_a", author_organisation="a"))]

        first = mapper.ingest(records, T0)
        second = mapper.ingest(records, T0 + timedelta(minutes=5))

        assert first.created == 1
        assert second.created == 0
        assert second.already_present == 1
        assert first.evidence_ids == second.evidence_ids
        assert len(graph.evidence_index) == 1

    def test_replay_does_not_inflate_independence(self, graph, mapper):
        adapter = SocialPostAdapter()
        records = [adapter.normalise(_post("a-1", "reporter_a", author_organisation="outlet-a"))]
        first = mapper.ingest(records, T0)
        mapper.ingest(records, T0)
        mapper.ingest(records, T0)

        claim = graph.add_claim(Claim(statement="claim", created_at=T0))
        _attach_all(graph, claim, first.evidence_ids)
        assert graph.evidence_view(claim.id).independent_support_count == 1

    def test_the_same_author_is_one_source_across_batches(self, graph, mapper):
        adapter = SocialPostAdapter()
        mapper.ingest([adapter.normalise(_post("a-1", "reporter_a"))], T0)
        mapper.ingest([adapter.normalise(_post("a-2", "reporter_a"))], T0)
        assert len(graph.sources) == 1


class TestUnseenDerivationParents:
    def test_an_uningested_parent_becomes_a_stub_origin(self, graph, mapper):
        adapter = SocialPostAdapter()
        record = adapter.normalise(
            _post(
                "rewrite-1",
                "aggregator_1",
                author_is_aggregator=True,
                repost_of_external_id="never-seen",
            )
        )
        result = mapper.ingest([record], T0)

        assert result.stub_origins == 1
        assert any("never ingested" in w for w in result.warnings)

    def test_two_republications_of_an_unseen_parent_still_collapse(self, graph, mapper):
        """Dropping the link would make these two look independent, which is
        exactly how a false story gets confirmed."""
        adapter = SocialPostAdapter()
        records = [
            adapter.normalise(
                _post(
                    f"rewrite-{i}",
                    f"aggregator_{i}",
                    author_is_aggregator=True,
                    repost_of_external_id="never-seen",
                )
            )
            for i in range(2)
        ]
        result = mapper.ingest(records, T0)

        claim = graph.add_claim(Claim(statement="claim", created_at=T0))
        _attach_all(graph, claim, result.evidence_ids)
        assert graph.evidence_view(claim.id).independent_support_count == 1

    def test_a_stub_is_never_quotable(self, graph, mapper):
        """Nobody has seen the artefact, so nothing in it may be published."""
        adapter = SocialPostAdapter()
        mapper.ingest(
            [
                adapter.normalise(
                    _post(
                        "rewrite-1",
                        "agg",
                        author_is_aggregator=True,
                        repost_of_external_id="never-seen",
                    )
                )
            ],
            T0,
        )
        stubs = [e for e in graph.evidence_index.values() if "unseen item" in e.summary]
        assert stubs
        assert all(not e.is_quotable for e in stubs)

    def test_a_late_arriving_parent_does_not_split_the_origin(self, graph, mapper):
        """The parent arrives after something already cited it. Since the graph
        is append-only the children cannot be rewired, so the real item is
        recorded as derived from its own stub and everything stays one origin."""
        adapter = SocialPostAdapter()
        child = adapter.normalise(
            _post(
                "rewrite-1",
                "aggregator_1",
                author_is_aggregator=True,
                repost_of_external_id="wire-1",
            )
        )
        first = mapper.ingest([child], T0)

        parent = adapter.normalise(_post("wire-1", "wire_desk", author_is_party=True))
        second = mapper.ingest([parent], T0)

        assert second.created == 1
        assert any("cited before it was ingested" in w for w in second.warnings)

        claim = graph.add_claim(Claim(statement="claim", created_at=T0))
        _attach_all(graph, claim, (*first.evidence_ids, *second.evidence_ids))
        assert graph.evidence_view(claim.id).independent_support_count == 1


class TestConfirmationPaths:
    def test_an_official_announcement_confirms_and_reads_as_official(self, graph, mapper):
        record = OfficialAnnouncementAdapter().normalise(
            RawItem(
                provider="official",
                external_id="release-1",
                text="Club Y announces the signing of Player X.",
                author_handle="clubY",
                author_organisation="club-y",
                author_is_party=True,
                published_at=PUBLISHED,
            )
        )
        result = mapper.ingest([record], T0)
        claim = graph.add_claim(Claim(statement="claim", created_at=T0))
        _attach_all(graph, claim, result.evidence_ids)

        confirmed = graph.transition_claim(claim.id, TruthStatus.CONFIRMED_FACT, T0)
        view = graph.evidence_view(confirmed.id)
        assert project(confirmed.status, view).value == "official"

    def test_a_licensed_record_confirms_but_reads_as_data_confirmed(self, graph, mapper):
        """Readers care about the difference between the party saying it and a
        contracted provider recording it."""
        record = LicensedFeedAdapter().normalise(
            RawItem(
                provider="licensed_feed",
                external_id="transfer-1",
                text="Player X registered with Club Y.",
                author_handle="feed",
                author_is_party=True,
                published_at=PUBLISHED,
            )
        )
        result = mapper.ingest([record], T0)
        claim = graph.add_claim(Claim(statement="claim", created_at=T0))
        _attach_all(graph, claim, result.evidence_ids)

        confirmed = graph.transition_claim(claim.id, TruthStatus.CONFIRMED_FACT, T0)
        view = graph.evidence_view(confirmed.id)
        assert project(confirmed.status, view).value == "data_confirmed"

    def test_social_signal_alone_never_confirms(self, graph, mapper):
        """However confident the post, and whoever posted it."""
        record = SocialPostAdapter().normalise(
            _post("scoop-1", "tier_one_journalist", author_is_party=True)
        )
        result = mapper.ingest([record], T0)
        claim = graph.add_claim(Claim(statement="claim", created_at=T0))
        _attach_all(graph, claim, result.evidence_ids)

        with pytest.raises(EvidenceRequirementError):
            graph.transition_claim(claim.id, TruthStatus.CONFIRMED_FACT, T0)


class TestMapperGuards:
    def test_self_derivation_is_rejected(self, graph, mapper):
        adapter = SocialPostAdapter()
        record = adapter.normalise(_post("a-1", "reporter_a", repost_of_external_id="a-1"))
        with pytest.raises(ValueError, match="cannot derive from itself"):
            mapper.ingest([record], T0)

    def test_the_graph_invariants_hold_after_ingestion(self, graph, mapper):
        adapter = SocialPostAdapter()
        records = [
            adapter.normalise(_post("wire-1", "wire", author_is_party=True)),
            adapter.normalise(
                _post("rw-1", "agg", author_is_aggregator=True, repost_of_external_id="wire-1")
            ),
        ]
        mapper.ingest(records, T0)
        graph.assert_invariants()

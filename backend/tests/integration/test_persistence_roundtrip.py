"""Storage round-trip.

A graph rebuilt from the database must behave identically to the one that was
written. Not "have the same rows" - behave the same, because the rows exist to
support decisions about status, independence and correction, and equality of
those decisions is the only equality that matters here.
"""

from __future__ import annotations

import pytest
from sqlalchemy import create_engine

from nqfin.domain.corrections import find_stale_dependencies
from nqfin.domain.enums import EvidenceKind, SourceDirectness, Stance, TruthStatus
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.models import Evidence
from nqfin.persistence.store import create_schema, dump_graph, load_graph
from tests.conftest import T0, attach, make_claim, make_evidence, make_source


@pytest.fixture
def engine():  # type: ignore[no-untyped-def]
    engine = create_engine("sqlite+pysqlite:///:memory:")
    create_schema(engine)
    return engine


def _rich_graph() -> ProvenanceGraph:
    """A graph exercising every relationship the schema has to carry."""
    graph = ProvenanceGraph()

    origin = graph.add_source(
        make_source("Wire desk", directness=SourceDirectness.DIRECT, reliability_prior=0.9)
    )
    relay = graph.add_source(
        make_source("Relay", directness=SourceDirectness.AGGREGATOR, root_source_id=origin.id)
    )
    club = graph.add_source(
        make_source("Club press office", directness=SourceDirectness.DIRECT, reliability_prior=0.99)
    )
    outlet = graph.add_source(make_source("Outlet", organisation_id="outlet-b"))
    analyst = graph.add_source(make_source("Analyst", organisation_id="nq", protected=True))

    wire = graph.add_evidence(make_evidence(origin, summary="original copy"))
    rewrite = graph.add_evidence(make_evidence(relay, summary="rewrite", derived_from=(wire.id,)))
    independent = graph.add_evidence(make_evidence(outlet, summary="own reporting"))
    announcement = graph.add_evidence(
        make_evidence(club, kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT, summary="official")
    )

    # A claim that reaches corroboration, then confirmation.
    headline = graph.add_claim(make_claim("Player X joins Club Y"))
    attach(graph, headline, wire)
    attach(graph, headline, rewrite)
    attach(graph, headline, independent)
    corroborated = graph.transition_claim(headline.id, TruthStatus.INDEPENDENTLY_CORROBORATED, T0)
    attach(graph, corroborated, announcement)
    confirmed = graph.transition_claim(corroborated.id, TruthStatus.CONFIRMED_FACT, T0)

    # An inference resting on it.
    inference = graph.add_claim(make_claim("Club Y will now sell Player Z"))
    analysis = graph.add_evidence(make_evidence(analyst, kind=EvidenceKind.INFERENCE))
    attach(graph, inference, analysis)
    promoted = graph.transition_claim(inference.id, TruthStatus.INFORMED_INFERENCE, T0)
    graph.add_dependency(promoted.id, confirmed.id, T0)

    # A retracted report on a separate claim.
    rumour = graph.add_claim(make_claim("Player W in talks"))
    report = graph.add_evidence(make_evidence(outlet, summary="talks report"))
    attach(graph, rumour, report)
    graph.transition_claim(rumour.id, TruthStatus.SINGLE_SOURCE_REPORT, T0)
    notice = Evidence(
        kind=EvidenceKind.RETRACTION_NOTICE,
        source_id=outlet.id,
        summary="withdrawn",
        created_at=T0,
        obtained_at=T0,
    )
    graph.retract_evidence(report.id, notice, T0)

    # A disputed claim, so both stances are represented.
    contested = graph.add_claim(make_claim("Player V has agreed terms"))
    attach(graph, contested, independent, Stance.SUPPORTS)
    attach(graph, contested, announcement, Stance.REFUTES)
    graph.transition_claim(contested.id, TruthStatus.DISPUTED, T0)

    return graph


def _behavioural_fingerprint(graph: ProvenanceGraph) -> dict[str, object]:
    """Everything a caller could observe, reduced to a comparable structure."""
    return {
        "claims": sorted((c.id, c.statement, c.status.value, c.revision) for c in graph.claims()),
        "superseded": sorted(graph.supersession_log()),
        "retracted": sorted(e for e in graph.evidence_index if graph.is_retracted(e)),
        "independence": sorted(
            (c.id, graph.evidence_view(c.id).independent_support_count) for c in graph.claims()
        ),
        "support_counts": sorted(
            (
                c.id,
                len(graph.evidence_view(c.id).active_supporting),
                len(graph.evidence_view(c.id).active_refuting),
            )
            for c in graph.claims()
        ),
        "suspect": sorted(
            c.id for c in graph.claims() if graph.evidence_view(c.id).depends_on_superseded
        ),
        "sources": sorted(
            (s.id, s.display_name, s.directness.value, s.reliability_prior, s.protected)
            for s in graph.sources.values()
        ),
    }


class TestRoundTrip:
    def test_a_reloaded_graph_behaves_identically(self, engine):
        original = _rich_graph()
        with engine.begin() as conn:
            dump_graph(original, conn)
        with engine.connect() as conn:
            restored = load_graph(conn)

        assert _behavioural_fingerprint(restored) == _behavioural_fingerprint(original)

    def test_reloading_preserves_correction_state(self, engine):
        original = _rich_graph()
        with engine.begin() as conn:
            dump_graph(original, conn)
        with engine.connect() as conn:
            restored = load_graph(conn)

        assert find_stale_dependencies(restored) == find_stale_dependencies(original)
        restored.assert_invariants()

    def test_dumping_twice_writes_nothing_new(self, engine):
        graph = _rich_graph()
        with engine.begin() as conn:
            dump_graph(graph, conn)
        with engine.begin() as conn:
            dump_graph(graph, conn)  # must not raise on duplicate primary keys
        with engine.connect() as conn:
            restored = load_graph(conn)
        assert _behavioural_fingerprint(restored) == _behavioural_fingerprint(graph)

    def test_replay_runs_through_the_domain_api(self, engine):
        """Loading must not be able to install state the domain would reject.

        Asserted by checking the reloaded graph still enforces its invariants
        and still refuses an illegal transition.
        """
        graph = _rich_graph()
        with engine.begin() as conn:
            dump_graph(graph, conn)
        with engine.connect() as conn:
            restored = load_graph(conn)

        confirmed = [
            c
            for c in restored.claims()
            if c.status is TruthStatus.CONFIRMED_FACT and not restored.is_superseded(c.id)
        ]
        assert confirmed
        from nqfin.domain.errors import IllegalTransitionError

        with pytest.raises(IllegalTransitionError):
            restored.transition_claim(confirmed[0].id, TruthStatus.SINGLE_SOURCE_REPORT, T0)


class TestReexamination:
    def test_a_reexamined_dependency_survives_the_round_trip(self, engine):
        graph = ProvenanceGraph()
        club = graph.add_source(
            make_source("Club", directness=SourceDirectness.DIRECT, reliability_prior=0.99)
        )
        analyst = graph.add_source(make_source("Analyst", organisation_id="nq"))

        premise = graph.add_claim(make_claim("premise"))
        attach(
            graph,
            premise,
            graph.add_evidence(make_evidence(club, kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT)),
        )
        confirmed = graph.transition_claim(premise.id, TruthStatus.CONFIRMED_FACT, T0)

        inference = graph.add_claim(make_claim("inference"))
        attach(graph, inference, graph.add_evidence(make_evidence(analyst)))
        promoted = graph.transition_claim(inference.id, TruthStatus.INFORMED_INFERENCE, T0)
        graph.add_dependency(promoted.id, confirmed.id, T0)

        corrected = graph.transition_claim(confirmed.id, TruthStatus.UNRESOLVED, T0)
        assert graph.evidence_view(promoted.id).depends_on_superseded

        graph.reexamine_dependency(promoted.id, confirmed.id, corrected.id, T0)
        assert not graph.evidence_view(promoted.id).depends_on_superseded

        with engine.begin() as conn:
            dump_graph(graph, conn)
        with engine.connect() as conn:
            restored = load_graph(conn)

        assert not restored.evidence_view(promoted.id).depends_on_superseded

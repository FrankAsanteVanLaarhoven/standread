"""What conflicts with a statement, and how the statement changed.

Two families, kept apart. A contradiction is evidence pointing the other way
now; a supersession is a correction that happened then. A generic history
endpoint would answer neither precisely.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from nqfin.domain.enums import EvidenceKind, SourceDirectness, Stance, TruthStatus
from nqfin.domain.models import Claim, Evidence, ProvenanceStub
from nqfin.entities.models import EntityKind
from nqfin.queries.history import (
    CONTRADICTION_CLOCK,
    SUPERSESSION_CLOCK,
    claim_revision_chain,
    contradictions_for_claim,
    entity_relationship_changes,
)
from nqfin.queries.relationships import (
    ExclusionCode,
    claim_projection_exclusion,
    excluded_by_interval,
)
from nqfin.queries.results import Clock
from tests.conftest import T0, attach, make_evidence, make_source
from tests.conftest_propositions import World

SEASON_START = datetime(2025, 7, 1, tzinfo=UTC)
SEASON_END = datetime(2026, 6, 30, tzinfo=UTC)


@pytest.fixture
def w() -> World:
    return World()


def _refute(w: World, claim, *, at=None, name="Denier"):
    source = w.graph.add_source(make_source(name, directness=SourceDirectness.DIRECT))
    evidence = w.graph.add_evidence(
        make_evidence(
            source, kind=EvidenceKind.ON_RECORD_STATEMENT, obtained_at=at or T0, summary="denial"
        )
    )
    attach(w.graph, claim, evidence, stance=Stance.REFUTES)
    return evidence


class TestContradictions:
    def test_an_active_contradiction_appears(self, w):
        claim = w.claim("Player signs", proposition=w.proposition())
        _refute(w, claim)
        rows = contradictions_for_claim(w.graph, claim.id).rows
        assert len(rows) == 1
        assert rows[0].active
        assert rows[0].reason == "active contradiction"

    def test_a_contradiction_is_not_active_before_it_was_asserted(self, w):
        """A denial published tomorrow did not contest the claim yesterday."""
        claim = w.claim("Player signs", proposition=w.proposition())
        _refute(w, claim, at=T0 + timedelta(days=10))
        assert contradictions_for_claim(w.graph, claim.id, as_of=T0).rows == ()
        assert contradictions_for_claim(w.graph, claim.id, as_of=T0 + timedelta(days=20)).rows

    def test_a_retracted_contradiction_stays_on_the_record_but_is_not_active(self, w):
        """A denial that was withdrawn is part of the story of a claim."""
        claim = w.claim("Player signs", proposition=w.proposition())
        evidence = _refute(w, claim)
        notice = make_evidence(
            w.graph.sources[evidence.source_id], kind=EvidenceKind.RETRACTION_NOTICE
        )
        w.graph.retract_evidence(evidence.id, notice, T0 + timedelta(days=1))

        rows = contradictions_for_claim(w.graph, claim.id).rows
        assert len(rows) == 1
        assert not rows[0].active
        assert "withdrawn" in rows[0].reason

    def test_a_contradiction_against_a_superseded_revision_stays_attributed_to_it(self, w):
        """Re-pointing it at the successor would attribute a denial to a
        statement its source never saw."""
        claim = w.claim("Player signs", proposition=w.proposition())
        _refute(w, claim)
        w.graph.supersede(
            claim.id,
            Claim(statement="corrected", created_at=T0 + timedelta(days=1)),
            T0 + timedelta(days=1),
        )
        rows = contradictions_for_claim(w.graph, claim.id).rows
        assert rows[0].subject_claim_id == claim.id
        assert rows[0].against_superseded_revision

    def test_a_contradiction_resting_only_on_unreachable_sources_is_labelled(self, w):
        """A denial nobody can check is not a refutation."""
        claim = w.claim("Player signs", proposition=w.proposition())
        stub = w.graph.add_stub(
            ProvenanceStub(external_reference="https://gone.example", first_observed_at=T0)
        )
        outlet = w.graph.add_source(
            make_source("Citing denier", directness=SourceDirectness.AGGREGATOR)
        )
        evidence = w.graph.add_evidence(
            Evidence(
                kind=EvidenceKind.PUBLISHED_REPORT,
                source_id=outlet.id,
                summary="denial citing something unreachable",
                cites_stubs=(stub.id,),
                obtained_at=T0,
                created_at=T0,
            )
        )
        attach(w.graph, claim, evidence, stance=Stance.REFUTES)

        row = contradictions_for_claim(w.graph, claim.id).rows[0]
        assert not row.verifiable_origin
        assert "cannot reach" in row.reason

    def test_claims_with_different_intervals_are_not_contradictions(self, w):
        """Two spells at different times disagree about nothing.

        Contradiction is a refuting assertion, never an inference from two
        claims coexisting - which is what would produce this false positive.
        """
        first = w.confirmed_relationship(valid_from=SEASON_START, valid_to=SEASON_END)
        w.confirm(w.claim("second spell", proposition=w.proposition(valid_from=SEASON_END)))
        assert contradictions_for_claim(w.graph, first).rows == ()

    def test_the_clock_is_publication_not_ingestion(self, w):
        claim = w.claim("x", proposition=w.proposition())
        _refute(w, claim)
        result = contradictions_for_claim(w.graph, claim.id)
        assert result.page.ordered_by is Clock.PUBLICATION
        assert CONTRADICTION_CLOCK is Clock.PUBLICATION

    def test_pagination_is_stable_when_a_contradiction_is_appended(self, w):
        claim = w.claim("x", proposition=w.proposition())
        for index in range(4):
            _refute(w, claim, at=T0 + timedelta(hours=index), name=f"Denier {index}")
        page = contradictions_for_claim(w.graph, claim.id, limit=2).page
        seen = {r.contradicting_evidence_id for r in page.rows}

        _refute(w, claim, at=T0, name="Late denier")
        rest = contradictions_for_claim(w.graph, claim.id, after=page.cursor, limit=10).page
        assert not seen & {r.contradicting_evidence_id for r in rest.rows}


class TestRevisionChains:
    def test_a_corrected_chain_resolves_to_exactly_one_revision_in_force(self, w):
        claim = w.claim("Player signs", proposition=w.proposition())
        current = claim.id
        for index in range(3):
            current = w.graph.supersede(
                current,
                Claim(statement=f"revision {index}", created_at=T0 + timedelta(days=index + 1)),
                T0 + timedelta(days=index + 1),
            ).id

        chain = claim_revision_chain(w.graph, claim.id)
        assert chain.revision_in_force == current
        assert len([s for s in chain.steps if s.in_force]) == 1
        assert chain.correction_count == 3

    def test_the_chain_is_not_flattened_to_its_final_state(self, w):
        """A journalist needs what changed, when, and on whose evidence."""
        claim = w.claim("Player signs", proposition=w.proposition(valid_from=SEASON_START))
        successor = Claim(
            statement="corrected",
            proposition=w.proposition(valid_from=SEASON_END),
            created_at=T0 + timedelta(days=1),
        )
        w.graph.supersede(claim.id, successor, T0 + timedelta(days=1))

        chain = claim_revision_chain(w.graph, claim.id)
        assert len(chain.steps) == 2
        assert chain.steps[0].proposition.valid_from == SEASON_START
        assert chain.steps[1].proposition.valid_from == SEASON_END
        assert chain.steps[0].superseded_at == T0 + timedelta(days=1)

    def test_asking_from_a_mid_chain_revision_answers_about_that_revision(self, w):
        claim = w.claim("x", proposition=w.proposition())
        middle = w.graph.supersede(
            claim.id,
            Claim(statement="middle", created_at=T0 + timedelta(days=1)),
            T0 + timedelta(days=1),
        )
        last = w.graph.supersede(
            middle.id,
            Claim(statement="last", created_at=T0 + timedelta(days=2)),
            T0 + timedelta(days=2),
        )
        chain = claim_revision_chain(w.graph, middle.id)
        assert chain.original_claim_id == middle.id
        assert len(chain.steps) == 2
        assert chain.revision_in_force == last.id

    def test_a_relationship_disappearing_after_a_correction_is_visible(self, w):
        """The edge is gone; the history says why."""
        claim_id = w.confirmed_relationship(valid_from=SEASON_START)
        assert len(w.build().edges) == 1
        w.graph.transition_claim(claim_id, TruthStatus.UNRESOLVED, T0 + timedelta(days=2))
        assert w.build().edges == ()

        chain = claim_revision_chain(w.graph, claim_id)
        assert chain.steps[0].status is TruthStatus.CONFIRMED_FACT
        assert chain.steps[-1].status is TruthStatus.UNRESOLVED
        assert chain.steps[0].superseded_at == T0 + timedelta(days=2)

    def test_re_adjudicating_a_mention_does_not_rewrite_claim_history(self, w):
        """Identity decisions and claim corrections are different logs."""
        from nqfin.entities.models import EntityMention

        claim_id = w.confirmed_relationship(valid_from=SEASON_START)
        before = claim_revision_chain(w.graph, claim_id)

        other = w.registry.resolve(
            EntityMention(name="Someone else", kind=EntityKind.PLAYER, observed_at=T0), T0
        )
        w.registry.re_resolve(
            w.player, other.entity_id, T0 + timedelta(days=2), actor_id="editor:jane"
        )
        assert claim_revision_chain(w.graph, claim_id) == before

    def test_the_change_family_orders_on_the_ingestion_clock(self, w):
        w.confirmed_relationship(valid_from=SEASON_START)
        result = entity_relationship_changes(
            w.graph, start=T0 - timedelta(days=1), end=T0 + timedelta(days=30)
        )
        assert result.page.ordered_by is Clock.INGESTION
        assert SUPERSESSION_CLOCK is Clock.INGESTION

    def test_an_inverted_window_is_refused(self, w):
        with pytest.raises(ValueError, match="end must be after start"):
            entity_relationship_changes(w.graph, start=T0 + timedelta(days=1), end=T0)


class TestDormantCodesAreNowReachable:
    """Every declared exclusion code must be emitted by some path.

    A code no path can emit is worse than an absent one: a terminal that never
    sees it concludes the condition does not happen rather than that it cannot
    be represented.
    """

    def test_claim_superseded_is_emitted(self, w):
        from nqfin.queries.relationships import relationship_explanation

        claim_id = w.confirmed_relationship(valid_from=SEASON_START)
        w.confirm(w.claim("other", proposition=w.proposition(valid_from=SEASON_END)))
        # Corrected into a claim carrying no proposition: the relationship
        # disappears and nothing else speaks for the lineage, which is the only
        # case where CLAIM_SUPERSEDED is the useful answer.
        w.graph.supersede(
            claim_id,
            Claim(statement="corrected, no longer structural", created_at=T0 + timedelta(days=2)),
            T0 + timedelta(days=2),
        )
        build = w.build()
        found = relationship_explanation(
            build, w.graph, w.registry.resolution_summaries(), build.edges[0].edge_id
        )
        assert found is not None
        assert ExclusionCode.CLAIM_SUPERSEDED in {e.code for e in found.exclusions}

    def test_outside_validity_interval_is_emitted(self, w):
        w.confirmed_relationship(valid_from=SEASON_START, valid_to=SEASON_END)
        excluded = excluded_by_interval(
            w.build(), w.entity_of(w.player), as_of=SEASON_END + timedelta(days=1)
        )
        assert {e.code for e in excluded} == {ExclusionCode.OUTSIDE_VALIDITY_INTERVAL}

    def test_no_proposition_is_emitted(self, w):
        claim = w.claim("medical scheduled Tuesday")
        found = claim_projection_exclusion(w.graph, w.registry.resolution_summaries(), claim.id)
        assert found is not None
        assert found.code is ExclusionCode.NO_PROPOSITION
        assert "normal" in found.detail

    def test_withdrawn_resolution_was_removed_because_nothing_can_emit_it(self):
        """Nothing withdraws a resolution; re_resolve supersedes.

        Kept as a test rather than a comment so that reintroducing the code
        without the operation fails here.
        """
        assert "WITHDRAWN_RESOLUTION" not in {c.name for c in ExclusionCode}

    def test_every_declared_code_is_reachable(self, w):
        """The reachability sweep, as done for the legacy classifier."""
        from nqfin.queries.relationships import relationship_explanation

        emitted: set[ExclusionCode] = set()

        # unresolved endpoints, disputed, unconfirmed
        stranger = w.mention("Unknown Club", EntityKind.CLUB, resolve=False)
        w.confirm(w.claim("unresolved obj", proposition=w.proposition(object_mention_id=stranger)))
        unresolved_subject = w.mention("Unknown Player", EntityKind.PLAYER, resolve=False)
        w.confirm(
            w.claim(
                "unresolved subj", proposition=w.proposition(subject_mention_id=unresolved_subject)
            )
        )
        w.dispute(w.claim("contested", proposition=w.proposition(valid_from=SEASON_END)))
        w.claim("unconfirmed", proposition=w.proposition(valid_from=SEASON_START))

        # An edge that survives, so there is an explanation to read...
        w.confirm(
            w.claim(
                "survivor", proposition=w.proposition(valid_from=SEASON_START, valid_to=SEASON_END)
            )
        )
        # ...and a separate lineage corrected into a claim carrying no
        # proposition, which is the only shape that emits CLAIM_SUPERSEDED:
        # anywhere else the revision in force speaks for the lineage itself.
        dropped = w.mention("Dropped Club", EntityKind.CLUB)
        corrected_away = w.confirm(
            w.claim("was structural", proposition=w.proposition(object_mention_id=dropped))
        )
        w.graph.supersede(
            corrected_away,
            Claim(statement="corrected away", created_at=T0 + timedelta(days=2)),
            T0 + timedelta(days=2),
        )

        build = w.build()
        found = relationship_explanation(
            build, w.graph, w.registry.resolution_summaries(), build.edges[0].edge_id
        )
        assert found is not None
        emitted |= {e.code for e in found.exclusions}
        emitted |= {
            e.code
            for e in excluded_by_interval(
                build, w.entity_of(w.player), as_of=SEASON_END + timedelta(days=1)
            )
        }
        plain = claim_projection_exclusion(
            w.graph, w.registry.resolution_summaries(), w.claim("plain").id
        )
        assert plain is not None
        emitted.add(plain.code)

        # A second world for the stub-backed edge: UNVERIFIABLE_ONLY_SUPPORT is
        # a property of an edge's whole support, so it needs an edge with no
        # checkable origin at all.
        stub_world = World()
        stub = stub_world.graph.add_stub(
            ProvenanceStub(external_reference="https://gone.example", first_observed_at=T0)
        )
        outlet = stub_world.graph.add_source(
            make_source("Citing outlet", directness=SourceDirectness.AGGREGATOR)
        )
        citing = stub_world.graph.add_evidence(
            Evidence(
                kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT,
                source_id=outlet.id,
                summary="cites something unreachable",
                cites_stubs=(stub.id,),
                obtained_at=T0,
                created_at=T0,
            )
        )
        stub_claim = stub_world.claim("via a stub", proposition=stub_world.proposition())
        attach(stub_world.graph, stub_claim, citing)
        stub_world.graph.transition_claim(
            stub_claim.id, TruthStatus.CONFIRMED_FACT, T0 + timedelta(hours=2)
        )
        stub_build = stub_world.build()
        stub_found = relationship_explanation(
            stub_build,
            stub_world.graph,
            stub_world.registry.resolution_summaries(),
            stub_build.edges[0].edge_id,
        )
        assert stub_found is not None
        emitted |= {e.code for e in stub_found.exclusions}

        # BLOCKED_RELATIONSHIP_TYPE is unreachable by construction: Proposition
        # refuses a blocked predicate, which is the stronger guarantee.
        expected = set(ExclusionCode) - {ExclusionCode.BLOCKED_RELATIONSHIP_TYPE}
        assert expected <= emitted, f"unreachable codes: {sorted(expected - emitted)}"

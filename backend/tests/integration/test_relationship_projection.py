"""Projecting adjudicated claims into typed relationship edges.

The question every test here asks is the one from the review protocol: what can
the system now assert that it could not assert before, and who gets hurt if that
assertion is wrong. An edge says "this player is employed by this club" with
NQ-FIN's name on it. The tests that matter are therefore the ones about edges
that should *not* exist.

**The input authority changed in M5.1.1-impl increment 6.** Edges are derived
from the proposition on the claim revision in force, never from a declaration
pointing at a claim. The first test in this file is the exploit that motivated
the change; it now produces nothing.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import create_engine, select

from nqfin.domain.enums import RelationshipType, TruthStatus
from nqfin.domain.ids import MentionId
from nqfin.entities.models import EntityKind, EntityMention
from nqfin.persistence.entity_store import dump_registry
from nqfin.persistence.relationship_store import (
    drop_projection,
    read_latest_projection,
    write_projection,
)
from nqfin.persistence.store import create_schema, dump_graph
from nqfin.persistence.tables import relationship_edges_table
from nqfin.relationships.projection import (
    BUILDER_VERSION,
    build_relationship_projection,
    confirmed_at,
    sparse_type_report,
    unjustified_edges,
)
from tests.conftest import T0
from tests.conftest_propositions import World

SEASON_START = datetime(2025, 7, 1, tzinfo=UTC)
SEASON_END = datetime(2026, 6, 30, tzinfo=UTC)


@pytest.fixture
def w() -> World:
    return World()


class TestTheLaunderingPathIsClosed:
    """The defect this milestone exists to close, reproduced and then absent."""

    def test_a_stadium_claim_cannot_produce_an_employment_edge(self, w):
        """The exploit, verbatim.

        Before increment 6 this projected an `EMPLOYED_BY` edge between two
        unrelated entities, because the builder verified the claim was confirmed
        and never that the claim *said* what the declaration declared. The claim
        below is confirmed by a genuine announcement about naming rights and
        carries no proposition, so there is nothing for an edge to come from.
        """
        w.confirm(w.claim("Club renews stadium naming rights"))
        assert w.build().edges == ()

    def test_the_declaration_type_no_longer_exists(self):
        """Retired in increment 7. Nothing can construct one to try.

        The stronger statement than "the builder ignores declarations": there
        is no declaration.
        """
        import nqfin.relationships.models as models

        assert not hasattr(models, "RelationshipClaim")


class TestTheProjectionPredicate:
    """An edge exists only for a live, unsuperseded, CONFIRMED_FACT claim."""

    def test_a_confirmed_claim_with_a_proposition_produces_one_edge(self, w):
        w.confirmed_relationship()
        build = w.build()
        assert len(build.edges) == 1
        assert build.edges[0].relationship is RelationshipType.EMPLOYED_BY

    def test_a_claim_with_no_proposition_produces_no_edge(self, w):
        """Zero is normal. Most claims are not relationship claims."""
        w.confirm(w.claim("medical scheduled Tuesday"))
        assert w.build().edges == ()

    def test_a_disputed_relationship_produces_no_edge_and_stays_a_claim(self, w):
        """Two sources disagree about whether he signed. The graph must not pick one."""
        claim_id = w.dispute(w.claim(proposition=w.proposition()))
        assert w.build().edges == ()
        assert w.graph.current_revision(claim_id).status is TruthStatus.DISPUTED

    def test_an_unconfirmed_claim_produces_no_edge(self, w):
        """Everyone in the game knowing is not a document recording it."""
        w.claim(proposition=w.proposition())
        assert w.build().edges == ()

    def test_the_edge_names_the_claim_revision_whose_proposition_it_projected(self, w):
        claim_id = w.confirmed_relationship()
        assert w.build().edges[0].justifying_claim_ids == (claim_id,)

    def test_every_edge_field_comes_from_the_proposition(self, w):
        w.confirm(
            w.claim(
                proposition=w.proposition(
                    predicate=RelationshipType.LOANED_TO,
                    valid_from=SEASON_START,
                    valid_to=SEASON_END,
                )
            )
        )
        edge = w.build().edges[0]
        assert edge.relationship is RelationshipType.LOANED_TO
        assert edge.valid_from == SEASON_START
        assert edge.valid_to == SEASON_END


class TestEndpointResolution:
    def test_an_unresolved_subject_produces_no_edge(self, w):
        """An endpoint nobody has adjudicated is not a person we can name."""
        stranger = w.mention("Unknown Player", EntityKind.PLAYER, resolve=False)
        w.confirm(w.claim(proposition=w.proposition(subject_mention_id=stranger)))
        assert w.build().edges == ()

    def test_an_unresolved_object_produces_no_edge(self, w):
        stranger = w.mention("Unknown Club", EntityKind.CLUB, resolve=False)
        w.confirm(w.claim(proposition=w.proposition(object_mention_id=stranger)))
        assert w.build().edges == ()

    def test_endpoints_are_canonical_entities_not_mentions(self, w):
        w.confirmed_relationship()
        edge = w.build().edges[0]
        assert edge.subject_id.startswith("ent_")
        assert edge.subject_id == w.entity_of(w.player)

    def test_re_adjudicating_a_mention_repoints_the_edge_without_touching_the_claim(self, w):
        """The payoff for endpoints being mentions.

        An editor decides the name referred to a different player. No claim is
        rewritten, no proposition changes, and the next build points elsewhere.
        """
        claim_id = w.confirmed_relationship()
        before = w.build().edges[0].subject_id

        other = w.registry.resolve(
            EntityMention(
                name="Marcus Rashford the younger", kind=EntityKind.PLAYER, observed_at=T0
            ),
            T0,
        )
        w.registry.re_resolve(
            w.player, other.entity_id, T0 + timedelta(days=2), actor_id="editor:jane"
        )

        after = w.build().edges[0]
        assert after.subject_id != before
        assert after.subject_id == other.entity_id
        assert w.graph.claim(claim_id).proposition is not None

    def test_withdrawing_a_resolution_removes_the_edge(self, w):
        """Fail closed in both directions, not only on the way in."""
        w.confirmed_relationship()
        assert len(w.build().edges) == 1
        resolutions = dict(w.registry.canonical_by_mention())
        del resolutions[w.player]
        rebuilt = build_relationship_projection(
            w.graph, resolutions=resolutions, now=T0 + timedelta(days=1)
        )
        assert rebuilt.edges == ()

    def test_a_merge_repoints_the_edge_on_the_next_build(self, w):
        w.confirmed_relationship()
        before = w.build().edges[0].object_id
        duplicate = w.mention("Aston Villa FC", EntityKind.CLUB)
        w.registry.confirm_merge(
            w.entity_of(w.club),
            w.entity_of(duplicate),
            T0 + timedelta(days=2),
            actor_id="editor:jane",
        )
        after = w.build().edges[0].object_id
        assert after == min(before, w.entity_of(duplicate))


class TestCorrectionRemovesTheEdge:
    def test_superseding_the_claim_removes_its_edge(self, w):
        claim_id = w.confirmed_relationship()
        assert len(w.build().edges) == 1
        w.graph.transition_claim(claim_id, TruthStatus.UNRESOLVED, T0 + timedelta(days=2))
        assert w.build().edges == ()

    def test_only_the_revision_in_force_projects(self, w):
        """A corrected claim projects its successor's proposition, never both."""
        from nqfin.domain.models import Claim

        claim_id = w.confirmed_relationship()
        successor = Claim(
            statement="corrected",
            status=TruthStatus.CONFIRMED_FACT,
            proposition=w.proposition(predicate=RelationshipType.LOANED_TO),
            created_at=T0 + timedelta(days=2),
        )
        w.graph.supersede(claim_id, successor, T0 + timedelta(days=2))
        edges = w.build().edges
        assert len(edges) == 1
        assert edges[0].relationship is RelationshipType.LOANED_TO

    def test_two_confirmed_claims_about_one_interval_fold_into_one_edge(self, w):
        w.confirmed_relationship(valid_from=SEASON_START)
        second = w.confirm(
            w.claim("registration accepted", proposition=w.proposition(valid_from=SEASON_START))
        )
        build = w.build()
        assert len(build.edges) == 1
        assert second in build.edges[0].justifying_claim_ids


class TestValidToWithoutAnUpdate:
    def test_an_end_date_learned_later_closes_the_edge(self, w):
        w.confirmed_relationship(valid_from=SEASON_START)
        assert w.build().edges[0].valid_to is None

        w.confirm(
            w.claim(
                "the spell ended",
                proposition=w.proposition(valid_from=SEASON_START, valid_to=SEASON_END),
            )
        )
        assert w.build().edges[0].valid_to == SEASON_END

    def test_a_later_end_date_does_not_silently_extend_a_finished_relationship(self, w):
        w.confirm(w.claim("ended", proposition=w.proposition(valid_to=SEASON_END)))
        w.confirm(
            w.claim(
                "ran to 2027",
                proposition=w.proposition(valid_to=SEASON_END + timedelta(days=365)),
            )
        )
        edge = w.build().edges[0]
        assert edge.valid_to == SEASON_END
        assert len(edge.justifying_claim_ids) == 2

    def test_two_spells_at_one_club_stay_two_edges(self, w):
        w.confirmed_relationship(valid_from=SEASON_START, valid_to=SEASON_END)
        w.confirm(
            w.claim(
                "second spell",
                proposition=w.proposition(valid_from=SEASON_END + timedelta(days=730)),
            )
        )
        build = w.build()
        assert len(build.edges) == 2
        gap = SEASON_END + timedelta(days=30)
        assert not build.edges_for(
            w.entity_of(w.player), RelationshipType.EMPLOYED_BY, at=gap
        ).found


class TestTheFourClocks:
    def test_confirmed_at_is_when_it_was_adjudicated_not_when_it_began(self, w):
        confirmation = T0 + timedelta(days=30)
        w.confirm(w.claim(proposition=w.proposition(valid_from=SEASON_START)), at=confirmation)
        edge = w.build().edges[0]
        assert edge.confirmed_at == confirmation
        assert edge.valid_from == SEASON_START

    def test_asserted_at_reads_inherited_assertions_not_only_logged_ones(self, w):
        """Confirmation mints a new claim; its assertions are inherited.

        Reading only the log would date every confirmed transfer to the moment
        it was confirmed, which is the conflation the clock table forbids.
        """
        w.confirm(w.claim(proposition=w.proposition()), at=T0 + timedelta(days=30))
        assert w.build().edges[0].asserted_at == T0

    def test_a_claim_confirmed_at_creation_falls_back_to_its_creation_time(self, w):
        from nqfin.domain.models import Claim

        claim = w.graph.add_claim(
            Claim(statement="born confirmed", status=TruthStatus.CONFIRMED_FACT, created_at=T0)
        )
        assert confirmed_at(w.graph, claim) == claim.created_at


class TestDeterminism:
    def test_the_same_graph_replays_to_the_same_hash(self, w):
        w.confirmed_relationship()
        assert w.build().content_hash == w.build().content_hash

    def test_the_hash_ignores_the_wall_clock_the_build_ran_at(self, w):
        w.confirmed_relationship()
        early = w.build(now=T0 + timedelta(days=1))
        late = w.build(now=T0 + timedelta(days=90))
        assert early.content_hash == late.content_hash
        assert early.edges[0].confidence != late.edges[0].confidence

    def test_the_hash_changes_when_the_relationship_changes(self, w):
        w.confirmed_relationship()
        before = w.build().content_hash
        w.confirm(w.claim("loan", proposition=w.proposition(predicate=RelationshipType.LOANED_TO)))
        assert w.build().content_hash != before

    def test_the_builder_version_is_past_the_declaration_era(self):
        """A change that alters edges from an unchanged graph must move the version.

        Asserted as "not the M5.1 builder" rather than as a literal, because the
        exact pin lives in one place - `test_lineage_fold.py` - and two pins
        mean two edits every time a legitimate fix bumps it, which is how a pin
        gets deleted instead of updated.
        """
        assert BUILDER_VERSION != "relationship-projection/1"


class TestSparsityIsNeverANegativeFinding:
    def test_an_absent_representation_reads_as_no_record_not_no_agent(self, w):
        answer = w.build().edges_for(w.entity_of(w.player), RelationshipType.REPRESENTED_BY)
        assert not answer.found
        assert "no confirmed relationship recorded" in answer.summary()

    def test_the_sparse_answer_says_absence_is_not_evidence_of_absence(self, w):
        summary = (
            w.build().edges_for(w.entity_of(w.player), RelationshipType.REPRESENTED_BY).summary()
        )
        assert "not evidence that none exists" in summary

    def test_the_entity_is_never_the_subject_of_a_negative_predicate(self, w):
        build = w.build()
        subject = w.entity_of(w.player)
        for relationship in RelationshipType:
            summary = build.edges_for(subject, relationship).summary().lower()
            for negation in ("has no", "is not", "does not", "was not", "never"):
                assert f"{subject.lower()} {negation}" not in summary

    def test_a_confirmed_representation_is_reported_as_recorded(self, w):
        w.confirm(
            w.claim(
                proposition=w.proposition(
                    predicate=RelationshipType.REPRESENTED_BY, object_mention_id=w.agency
                )
            )
        )
        answer = w.build().edges_for(w.entity_of(w.player), RelationshipType.REPRESENTED_BY)
        assert answer.found
        assert sparse_type_report(w.build())[RelationshipType.REPRESENTED_BY] == 1


class TestInvariantCheck:
    def test_a_healthy_build_reports_no_unjustified_edges(self, w):
        w.confirmed_relationship()
        assert unjustified_edges(w.graph, w.build()) == ()

    def test_an_edge_left_behind_by_a_correction_is_reported(self, w):
        claim_id = w.confirmed_relationship()
        stale = w.build()
        w.graph.transition_claim(claim_id, TruthStatus.UNRESOLVED, T0 + timedelta(days=2))
        assert len(unjustified_edges(w.graph, stale)) == 1


class TestProjectionIsReadOnly:
    @pytest.fixture
    def conn(self, w):
        engine = create_engine("sqlite+pysqlite:///:memory:")
        create_schema(engine)
        with engine.begin() as conn:
            dump_registry(w.registry, conn)
            yield conn

    def test_building_changes_no_claim_mention_or_resolution(self, w):
        """The builder derives. It must not write back into what it reads."""
        w.confirmed_relationship()
        claims_before = {c.id: c for c in w.graph.claims()}
        mentions_before = w.registry.mentions()
        resolutions_before = w.registry.resolutions()

        w.build()

        assert {c.id: c for c in w.graph.claims()} == claims_before
        assert w.registry.mentions() == mentions_before
        assert w.registry.resolutions() == resolutions_before

    def test_a_stored_projection_reads_back_identically(self, w, conn):
        w.confirmed_relationship()
        dump_graph(w.graph, conn)
        build = w.build()
        write_projection(build, conn)
        restored = read_latest_projection(conn)
        assert restored is not None
        assert restored.content_hash == build.content_hash
        assert restored.edges == build.edges

    def test_dropping_every_projected_row_loses_nothing(self, w, conn):
        w.confirmed_relationship()
        dump_graph(w.graph, conn)
        original = w.build()
        write_projection(original, conn)

        drop_projection(conn)
        assert read_latest_projection(conn) is None

        write_projection(w.build(), conn)
        restored = read_latest_projection(conn)
        assert restored is not None
        assert restored.content_hash == original.content_hash

    def test_a_later_build_supersedes_an_earlier_one_for_readers(self, w, conn):
        claim_id = w.confirmed_relationship()
        dump_graph(w.graph, conn)
        write_projection(w.build(), conn)

        w.graph.transition_claim(claim_id, TruthStatus.UNRESOLVED, T0 + timedelta(days=2))
        write_projection(w.build(now=T0 + timedelta(days=3)), conn)

        restored = read_latest_projection(conn)
        assert restored is not None
        assert restored.edges == ()
        assert len(list(conn.execute(select(relationship_edges_table)))) == 1


def test_a_proposition_naming_a_mention_absent_from_resolutions_is_simply_skipped():
    """Defensive: a resolutions map missing a mention must not raise.

    A build runs against whatever the registry currently holds, and a mention
    can disappear from the map between builds when a resolution is withdrawn.
    """
    world = World()
    world.confirmed_relationship()
    build = build_relationship_projection(
        world.graph, resolutions={MentionId("men_unrelated"): "ent_x"}, now=T0
    )
    assert build.edges == ()

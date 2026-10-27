"""A claim may carry at most one structured proposition. Zero is normal.

This is the first change to the adjudication model, and the narrowness is the
design. The proposition is *part of* the claim rather than a record pointing at
one, so the laundering path ADR-0019 closes has nothing left to mis-point — but
nothing yet projects from it, no declaration is removed, and the truth-status
machine is untouched.

What must remain true after this increment is mostly negative: existing claims
still work, existing declarations still project, and the graph still adjudicates
identically whether or not a proposition is present.
"""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest
from sqlalchemy import create_engine, insert, text
from sqlalchemy.exc import IntegrityError

from nqfin.domain.enums import EvidenceKind, RelationshipType, SourceDirectness, TruthStatus
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import MentionId
from nqfin.domain.models import Claim, Proposition
from nqfin.entities.models import EntityKind, EntityMention
from nqfin.entities.registry import EntityRegistry
from nqfin.persistence.entity_store import dump_registry
from nqfin.persistence.store import create_schema, dump_graph, load_graph
from nqfin.persistence.tables import claim_propositions_table
from tests.conftest import T0, attach, make_claim, make_evidence, make_source

SUBJECT = MentionId("men_subject0000000000000")
OBJECT = MentionId("men_object00000000000000")


def proposition(**kwargs: object) -> Proposition:
    defaults: dict[str, object] = {
        "subject_mention_id": SUBJECT,
        "predicate": RelationshipType.EMPLOYED_BY,
        "object_mention_id": OBJECT,
    }
    defaults.update(kwargs)
    return Proposition(**defaults)  # type: ignore[arg-type]


@pytest.fixture
def engine():  # type: ignore[no-untyped-def]
    engine = create_engine("sqlite+pysqlite:///:memory:")
    create_schema(engine)
    registry = EntityRegistry()
    # Mentions must exist before a claim naming them: the endpoint foreign keys
    # make a dangling proposition a loud failure rather than a silent one.
    for mention_id, name in ((SUBJECT, "Marcus Rashford"), (OBJECT, "Aston Villa")):
        registry.resolve(
            EntityMention(
                id=mention_id,
                name=name,
                kind=EntityKind.PLAYER if mention_id == SUBJECT else EntityKind.CLUB,
                observed_at=T0,
            ),
            T0,
        )
    with engine.begin() as conn:
        dump_registry(registry, conn)
    return engine


class TestCardinality:
    def test_a_claim_with_no_proposition_is_valid_and_normal(self):
        """Most claims are not relationship claims and never will be."""
        assert Claim(statement="medical scheduled Tuesday").proposition is None

    def test_a_claim_may_carry_one(self):
        assert Claim(statement="x", proposition=proposition()).proposition is not None

    def test_two_propositions_are_unrepresentable_rather_than_validated_away(self):
        """The field is singular, so there is no second one to reject.

        Evidential piggybacking - one status covering two facts - cannot be
        expressed, which is stronger than being refused.
        """
        fields = Claim.model_fields
        assert "proposition" in fields
        assert "propositions" not in fields
        with pytest.raises(ValueError, match="propositions"):
            Claim(statement="x", propositions=[proposition(), proposition()])  # type: ignore[call-arg]


class TestPropositionShape:
    def test_it_carries_no_status_confidence_evidence_or_supersession(self):
        """Any of those would start moving the truth-status machine down a level.

        Whether the relationship holds is decided by adjudicating the claim, and
        ADR-0019 declines to move that decision.
        """
        fields = set(Proposition.model_fields)
        assert fields == {
            "subject_mention_id",
            "predicate",
            "object_mention_id",
            "valid_from",
            "valid_to",
        }

    def test_endpoints_are_mentions(self):
        assert proposition().subject_mention_id == SUBJECT

    def test_a_proposition_cannot_join_a_mention_to_itself(self):
        with pytest.raises(ValueError, match="itself"):
            proposition(object_mention_id=SUBJECT)

    def test_an_interval_ending_before_it_starts_is_rejected(self):
        with pytest.raises(ValueError, match="precedes"):
            proposition(valid_from=T0, valid_to=T0 - timedelta(days=1))

    def test_a_naive_timestamp_is_rejected_rather_than_assigned_a_timezone(self):
        with pytest.raises(ValueError, match="timezone-aware"):
            proposition(valid_from=datetime(2026, 1, 15, 12, 0))

    def test_an_unsupported_predicate_is_rejected(self):
        with pytest.raises(ValueError, match="predicate"):
            proposition(predicate="became_friends_with")

    def test_a_proposition_cannot_be_mutated(self):
        """Immutable because the claim is. Correcting one mints a new claim."""
        with pytest.raises(ValueError, match="frozen"):
            proposition().subject_mention_id = OBJECT  # type: ignore[misc]


class TestPersistence:
    def test_a_claim_with_a_proposition_round_trips(self, engine):
        graph = ProvenanceGraph()
        claim = graph.add_claim(
            Claim(statement="Rashford joins Villa", proposition=proposition(valid_from=T0))
        )
        with engine.begin() as conn:
            dump_graph(graph, conn)
        with engine.connect() as conn:
            restored = load_graph(conn).claim(claim.id)
        assert restored.proposition == claim.proposition

    def test_a_claim_without_one_round_trips_carrying_none(self, engine):
        graph = ProvenanceGraph()
        claim = graph.add_claim(make_claim("no proposition here"))
        with engine.begin() as conn:
            dump_graph(graph, conn)
        with engine.connect() as conn:
            assert load_graph(conn).claim(claim.id).proposition is None

    def test_a_second_proposition_row_for_one_claim_is_refused_by_the_schema(self, engine):
        """The primary key is where "at most one" is enforced at the storage tier."""
        graph = ProvenanceGraph()
        claim = graph.add_claim(Claim(statement="x", proposition=proposition()))
        with engine.begin() as conn:
            dump_graph(graph, conn)
        with pytest.raises(IntegrityError, match=r"UNIQUE|PRIMARY"), engine.begin() as conn:
            conn.execute(
                insert(claim_propositions_table),
                [
                    {
                        "claim_id": claim.id,
                        "subject_mention_id": OBJECT,
                        "predicate": "loaned_to",
                        "object_mention_id": SUBJECT,
                        "valid_from": None,
                        "valid_to": None,
                    }
                ],
            )

    def test_an_endpoint_naming_no_stored_mention_is_refused(self, engine):
        """A proposition about a mention nobody observed is about nobody.

        SQLite does not enforce foreign keys unless asked, so the pragma is set
        explicitly here. That is worth knowing beyond this test: every foreign
        key in this schema is advisory under SQLite and enforced under a backend
        that checks them. The constraint is real where it matters and this test
        proves the constraint itself is correct, not that SQLite applies it by
        default.
        """
        graph = ProvenanceGraph()
        graph.add_claim(
            Claim(
                statement="x",
                proposition=proposition(object_mention_id=MentionId("men_never_observed000000")),
            )
        )

        def store() -> None:
            with engine.begin() as conn:
                conn.execute(text("PRAGMA foreign_keys=ON"))
                dump_graph(graph, conn)

        with pytest.raises(IntegrityError, match="FOREIGN KEY"):
            store()

    def test_a_well_formed_endpoint_persists_with_foreign_keys_enforced(self):
        """Teeth for the case above: the same path must succeed when the mention exists.

        Without this, a rejection that happened for any other reason - a typo in
        the insert, a missing table - would read as the constraint working.
        """
        engine = create_engine("sqlite+pysqlite:///:memory:")
        create_schema(engine)
        registry = EntityRegistry()
        for mention_id, kind in ((SUBJECT, EntityKind.PLAYER), (OBJECT, EntityKind.CLUB)):
            registry.resolve(EntityMention(id=mention_id, name="x", kind=kind, observed_at=T0), T0)
        graph = ProvenanceGraph()
        claim = graph.add_claim(Claim(statement="x", proposition=proposition()))
        with engine.begin() as conn:
            conn.execute(text("PRAGMA foreign_keys=ON"))
            dump_registry(registry, conn)
            dump_graph(graph, conn)
        with engine.connect() as conn:
            assert load_graph(conn).claim(claim.id).proposition is not None


class TestSupersessionSemantics:
    """A proposition is immutable because the claim is.

    Correcting a relationship mints a new claim through the existing machinery.
    Nothing updates a proposition in place, and the prior one stays readable —
    which is what lets a claim published under the old reading be explained.
    """

    def _confirmed_graph(self) -> tuple[ProvenanceGraph, Claim]:
        graph = ProvenanceGraph()
        source = graph.add_source(make_source("Club press", directness=SourceDirectness.DIRECT))
        claim = graph.add_claim(
            Claim(statement="Rashford joins Villa", proposition=proposition(), created_at=T0)
        )
        evidence = graph.add_evidence(
            make_evidence(source, kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT)
        )
        attach(graph, claim, evidence)
        return graph, claim

    def test_correcting_a_relationship_mints_a_new_claim(self):
        graph, claim = self._confirmed_graph()
        other = MentionId("men_other000000000000000")
        successor = Claim(
            statement="Rashford joins Barcelona",
            proposition=proposition(object_mention_id=other),
            created_at=T0 + timedelta(days=1),
        )
        graph.supersede(claim.id, successor, T0 + timedelta(days=1))

        assert graph.current_revision(claim.id).id == successor.id
        assert graph.current_revision(claim.id).proposition is not None
        assert graph.current_revision(claim.id).proposition.object_mention_id == other

    def test_the_superseded_claim_and_its_proposition_remain_readable(self):
        graph, claim = self._confirmed_graph()
        successor = Claim(statement="corrected", created_at=T0 + timedelta(days=1))
        graph.supersede(claim.id, successor, T0 + timedelta(days=1))

        original = graph.claim(claim.id)
        assert original.proposition is not None
        assert original.proposition.object_mention_id == OBJECT

    def test_a_status_transition_carries_the_proposition_to_the_successor(self):
        """with_status copies the claim, so a promotion does not drop it."""
        graph, claim = self._confirmed_graph()
        promoted = graph.transition_claim(
            claim.id, TruthStatus.CONFIRMED_FACT, T0 + timedelta(hours=1)
        )
        assert promoted.proposition == claim.proposition


class TestTheTruthStatusMachineIsUnchanged:
    def _graph_with(self, prop: Proposition | None) -> tuple[ProvenanceGraph, Claim]:
        graph = ProvenanceGraph()
        source = graph.add_source(make_source("Press", directness=SourceDirectness.DIRECT))
        claim = graph.add_claim(Claim(statement="a claim", proposition=prop, created_at=T0))
        evidence = graph.add_evidence(
            make_evidence(source, kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT)
        )
        attach(graph, claim, evidence)
        return graph, claim

    def test_adjudication_behaves_identically_with_and_without_a_proposition(self):
        """A proposition changes what a claim *says*, never how it is judged."""
        outcomes = []
        for prop in (None, proposition()):
            graph, claim = self._graph_with(prop)
            promoted = graph.transition_claim(
                claim.id, TruthStatus.CONFIRMED_FACT, T0 + timedelta(hours=1)
            )
            outcomes.append(promoted.status)
        assert outcomes == [TruthStatus.CONFIRMED_FACT, TruthStatus.CONFIRMED_FACT]

    def test_an_unsupported_promotion_is_refused_the_same_way(self):
        from nqfin.domain.errors import EvidenceRequirementError

        graph = ProvenanceGraph()
        claim = graph.add_claim(Claim(statement="unsupported", proposition=proposition()))
        with pytest.raises(EvidenceRequirementError):
            graph.transition_claim(claim.id, TruthStatus.CONFIRMED_FACT, T0)


class TestTheInputAuthorityMoved:
    """These two tests pinned the half-migrated state in increment 5.

    They failed when increment 6 landed, which is what they were for: the
    temporary condition was asserted rather than assumed, so changing it was a
    visible act rather than a silent one. Updated here to the new truth.
    """

    def test_a_confirmed_claim_carrying_a_proposition_now_projects(self):
        """Increment 5 asserted this projected nothing. It projects now."""
        from tests.conftest_propositions import World

        world = World()
        world.confirmed_relationship()
        assert len(world.build().edges) == 1

    def test_the_declaration_type_is_gone(self):
        """Increment 5 asserted declarations still projected. Increment 6 stopped
        reading them. Increment 7 removed the type, its writer and its table."""
        import nqfin.persistence.relationship_store as store
        import nqfin.relationships.models as models

        assert not hasattr(models, "RelationshipClaim")
        assert not hasattr(store, "dump_relationship_claims")
        assert not hasattr(store, "load_relationship_claims")

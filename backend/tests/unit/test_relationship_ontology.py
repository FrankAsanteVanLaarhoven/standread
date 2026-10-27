"""The relationship vocabulary and the shape of what it records.

These tests are about the ontology itself, not about projection. They exist
because a vocabulary drifts silently: someone needs one more type, adds it, and
two releases later half the types are empty and every query has to know the
whole list. ADR-0017 makes that expensive on purpose, and the first test here is
what makes the expense visible.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from nqfin.domain.ids import ClaimId, MentionId, new_claim_id
from nqfin.domain.models import Proposition
from nqfin.entities.models import EntityId, EntityKind, new_entity_id
from nqfin.relationships.models import (
    NO_INGESTION_PATH,
    SPARSE_BY_NATURE,
    RelationshipEdge,
    RelationshipIngestionRefusedError,
    RelationshipType,
)

T0 = datetime(2026, 1, 15, 12, 0, tzinfo=UTC)

#: The node kinds M5.1 approved, verbatim from the milestone.
M5_1_NODE_KINDS = {
    "coach",
    "academy",
    "owner",
    "sponsor",
    "contract",
    "medical_record",
    "document",
    "journalist",
    "agency",
    "federation",
    "competition_season",
}

#: The relationship types M5.1 approved, verbatim from the milestone.
M5_1_RELATIONSHIP_TYPES = {
    "employed_by",
    "represented_by",
    "owns",
    "sponsors",
    "contracted_to",
    "loaned_to",
    "registered_with",
    "coaches",
    "member_of",
    "diagnosed_with",
    "authored_by",
}

#: Entity kinds that existed before M5.1. Their string values are persisted and
#: transmitted, so a rename is a migration, not a refactor.
M0_NODE_KINDS = {"player", "club", "competition", "agent", "official"}


def _proposition(**kwargs: object) -> Proposition:
    """A proposition is what carries a relationship type now, not a declaration."""
    defaults: dict[str, object] = {
        "subject_mention_id": MentionId("men_subject0000000000000"),
        "predicate": RelationshipType.EMPLOYED_BY,
        "object_mention_id": MentionId("men_object00000000000000"),
    }
    defaults.update(kwargs)
    return Proposition(**defaults)  # type: ignore[arg-type]


class TestVocabulary:
    def test_adding_a_type_without_amending_the_milestone_fails_here(self):
        """A twelfth relationship type is a decision, not an implementation detail.

        ADR-0017 requires the four admission tests to be answered in the pull
        request. This test is where an unanswered addition stops.
        """
        assert {t.value for t in RelationshipType} == M5_1_RELATIONSHIP_TYPES

    def test_node_kinds_match_the_approved_list_exactly(self):
        assert {k.value for k in EntityKind} == M0_NODE_KINDS | M5_1_NODE_KINDS

    def test_m0_entity_kind_values_are_unchanged_by_the_expansion(self):
        """Renaming a persisted enum value orphans every row already written."""
        assert {k.value for k in EntityKind} >= M0_NODE_KINDS
        assert EntityKind.PLAYER.value == "player"
        assert EntityKind.AGENT.value == "agent"

    def test_competition_and_competition_season_are_separate_kinds(self):
        """A registration belongs to a season, not to the competition forever.

        Collapsing them makes "was he registered in 2025/26" unanswerable
        without re-deriving the season from dates.
        """
        assert EntityKind.COMPETITION is not EntityKind.COMPETITION_SEASON

    def test_sparse_types_are_declared_so_the_read_layer_can_see_them(self):
        assert {
            RelationshipType.REPRESENTED_BY,
            RelationshipType.DIAGNOSED_WITH,
        } == SPARSE_BY_NATURE


class TestDiagnosedWith:
    """The type is modelled; nothing populates it. See ADR-0018."""

    def test_the_type_exists_so_the_model_does_not_have_to_change_later(self):
        assert RelationshipType.DIAGNOSED_WITH in RelationshipType

    def test_recording_a_specific_diagnosis_is_refused_outright(self):
        """A wrongly projected diagnosis is a disclosure about someone's health.

        Not a data-quality issue. The refusal is hard rather than advisory
        because an advisory flag is one that gets passed.
        """
        with pytest.raises(RelationshipIngestionRefusedError, match="data-protection"):
            _proposition(predicate=RelationshipType.DIAGNOSED_WITH)

    def test_the_block_list_names_only_the_medical_type(self):
        assert {RelationshipType.DIAGNOSED_WITH} == NO_INGESTION_PATH


class TestEdgeShape:
    def _edge(self, **kwargs: object) -> RelationshipEdge:
        defaults: dict[str, object] = {
            "relationship": RelationshipType.EMPLOYED_BY,
            "subject_id": new_entity_id(),
            "object_id": new_entity_id(),
            "valid_from": T0,
            "valid_to": None,
            "asserted_at": T0,
            "recorded_at": T0,
            "confirmed_at": T0,
            "justifying_claim_ids": (new_claim_id(),),
            "confidence": 0.9,
        }
        defaults.update(kwargs)
        return RelationshipEdge(**defaults)  # type: ignore[arg-type]

    def test_an_edge_with_no_justifying_claim_cannot_be_constructed(self):
        """This is invariant 1 enforced at the type, before the builder runs.

        An edge that outlives its claim is the failure that turns a retracted
        transfer into a standing fact.
        """
        with pytest.raises(ValueError, match="no justifying claim"):
            self._edge(justifying_claim_ids=())

    def test_an_open_ended_relationship_holds_after_its_start(self):
        edge = self._edge(valid_from=T0, valid_to=None)
        assert edge.held_at(T0 + timedelta(days=3650))

    def test_a_relationship_does_not_hold_before_it_started(self):
        edge = self._edge(valid_from=T0, valid_to=None)
        assert not edge.held_at(T0 - timedelta(seconds=1))

    def test_a_relationship_does_not_hold_on_the_day_it_ended(self):
        """``valid_to`` is exclusive. A contract expiring on the 30th means the
        player was not under it on the 30th, which is the question asked when a
        registration deadline falls that day."""
        edge = self._edge(valid_from=T0, valid_to=T0 + timedelta(days=10))
        assert edge.held_at(T0 + timedelta(days=10) - timedelta(seconds=1))
        assert not edge.held_at(T0 + timedelta(days=10))

    def test_a_past_relationship_stays_true_of_the_past(self):
        """Asking "was he a Liverpool player in March" must not depend on today."""
        edge = self._edge(valid_from=T0, valid_to=T0 + timedelta(days=10))
        assert edge.held_at(T0 + timedelta(days=5))

    def test_the_edge_reports_every_claim_holding_it_up_not_merely_one(self):
        left, right = new_claim_id(), new_claim_id()
        edge = self._edge(justifying_claim_ids=(left, right))
        assert set(edge.justifying_claim_ids) == {left, right}


def test_entity_ids_and_claim_ids_are_not_interchangeable():
    """Passing one where the other belongs is a type error, not a mystery.

    Kept as a runtime assertion too because ``NewType`` vanishes at runtime and
    the prefixes are what an operator reads in an audit record.
    """
    entity: EntityId = new_entity_id()
    claim: ClaimId = new_claim_id()
    assert entity.startswith("ent_")
    assert claim.startswith("clm_")

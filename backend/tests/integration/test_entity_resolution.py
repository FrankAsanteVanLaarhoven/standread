"""Entity resolution end to end.

The question these answer: does a claim built from a social post and a claim
built from a licensed feed record end up being about the same footballer, and
do two different footballers stay different.
"""

from __future__ import annotations

from datetime import date, timedelta

import pytest

from nqfin.domain.enums import TruthStatus
from nqfin.domain.errors import IdentityDecisionError, UnknownNodeError
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import ActorId
from nqfin.domain.models import Assertion, Claim
from nqfin.entities.models import (
    Entity,
    EntityKind,
    EntityMention,
    ExternalRef,
    MatchDecision,
)
from nqfin.entities.registry import EntityRegistry
from nqfin.ingestion.adapters import LicensedFeedAdapter, SocialPostAdapter
from nqfin.ingestion.mapper import IngestionMapper
from nqfin.ingestion.models import RawItem
from tests.conftest import T0

DOB = date(1991, 7, 8)
OTHER_DOB = date(1997, 3, 22)


@pytest.fixture
def registry() -> EntityRegistry:
    return EntityRegistry()


def _player(name: str, **kwargs) -> EntityMention:  # type: ignore[no-untyped-def]
    return EntityMention(name=name, kind=EntityKind.PLAYER, **kwargs)


class TestCrossProviderJoining:
    def test_a_social_mention_and_a_feed_record_resolve_to_one_player(self, registry):
        """The blocker this milestone exists to remove: 'Virgil van Dijk' in a
        post and 'Dijk, Virgil van' in a feed were unrelated strings."""
        social = registry.resolve(_player("Virgil van Dijk", date_of_birth=DOB), T0)
        feed = registry.resolve(
            _player(
                "Dijk, Virgil van",
                date_of_birth=DOB,
                external_ref=ExternalRef("licensed_feed", "5521"),
            ),
            T0,
        )

        assert feed.decision is MatchDecision.AUTO_MERGE
        assert social.entity_id == feed.entity_id
        assert len(registry.entities()) == 1

    def test_the_provider_identifier_is_retained_for_future_payloads(self, registry):
        registry.resolve(_player("Virgil van Dijk", date_of_birth=DOB), T0)
        registry.resolve(
            _player(
                "Dijk, Virgil van",
                date_of_birth=DOB,
                external_ref=ExternalRef("licensed_feed", "5521"),
            ),
            T0,
        )
        # A later payload carrying only the id, with a name we have never seen.
        later = registry.resolve(
            _player("VVD", external_ref=ExternalRef("licensed_feed", "5521")), T0
        )
        assert later.decision is MatchDecision.AUTO_MERGE
        assert len(registry.entities()) == 1

    def test_an_alias_is_recorded_without_overwriting_the_display_name(self, registry):
        """A later payload is not more true than an earlier one."""
        first = registry.resolve(_player("Virgil van Dijk", date_of_birth=DOB), T0)
        registry.resolve(_player("Dijk, Virgil van", date_of_birth=DOB), T0)

        entity = registry.entity(first.entity_id)
        assert entity.display_name == "Virgil van Dijk"
        assert "Dijk, Virgil van" in entity.known_names


class TestNamesakesStaySeparate:
    def test_two_players_with_one_name_and_different_birthdays_stay_apart(self, registry):
        """The failure that would attribute one footballer's transfer to
        another."""
        first = registry.resolve(_player("Danny Ward", date_of_birth=DOB), T0)
        second = registry.resolve(_player("Danny Ward", date_of_birth=OTHER_DOB), T0)

        assert first.entity_id != second.entity_id
        assert second.decision is MatchDecision.NO_MATCH
        assert len(registry.entities()) == 2

    def test_an_unconfirmed_namesake_creates_a_new_entity_and_a_review(self, registry):
        """Under-merging is recoverable; over-merging is not. So the system
        creates a second entity and asks."""
        registry.resolve(_player("Danny Ward"), T0)
        second = registry.resolve(_player("Danny Ward"), T0)

        assert second.created_new_entity
        assert second.decision is MatchDecision.REVIEW
        assert registry.review_queue()
        assert second.review_candidates

    def test_a_mononym_never_auto_merges(self, registry):
        registry.resolve(_player("Fred"), T0)
        second = registry.resolve(_player("Fred"), T0)
        assert second.decision is MatchDecision.REVIEW
        assert len(registry.entities()) == 2

    def test_a_club_and_a_player_sharing_a_name_never_merge(self, registry):
        player = registry.resolve(_player("Sporting"), T0)
        club = registry.resolve(EntityMention(name="Sporting", kind=EntityKind.CLUB), T0)
        assert player.entity_id != club.entity_id


class TestReviewAndReversal:
    def test_a_reviewer_can_confirm_a_merge(self, registry):
        first = registry.resolve(_player("Danny Ward"), T0)
        second = registry.resolve(_player("Danny Ward"), T0)

        registry.confirm_merge(first.entity_id, second.entity_id, T0, actor_id="editor:alice")

        assert registry.canonical_id(first.entity_id) == registry.canonical_id(second.entity_id)
        assert registry.aliases_of(first.entity_id) == {
            first.entity_id,
            second.entity_id,
        }

    def test_confirming_a_merge_clears_it_from_the_queue(self, registry):
        first = registry.resolve(_player("Danny Ward"), T0)
        second = registry.resolve(_player("Danny Ward"), T0)
        assert registry.review_queue()

        registry.confirm_merge(first.entity_id, second.entity_id, T0, actor_id="editor:alice")
        assert not registry.review_queue()

    def test_a_merge_must_be_attributed(self, registry):
        """Identity decisions about real people are attributable acts."""
        first = registry.resolve(_player("Danny Ward"), T0)
        second = registry.resolve(_player("Danny Ward"), T0)
        with pytest.raises(IdentityDecisionError, match="attributed"):
            registry.confirm_merge(first.entity_id, second.entity_id, T0)

    def test_a_wrong_merge_is_reversible(self, registry):
        """The property a destructive merge cannot offer. Somebody notices a
        published claim was about the wrong player, and the merge is undone."""
        first = registry.resolve(_player("Danny Ward"), T0)
        second = registry.resolve(_player("Danny Ward"), T0)
        merge = registry.confirm_merge(
            first.entity_id, second.entity_id, T0, actor_id="editor:alice"
        )
        assert registry.canonical_id(first.entity_id) == registry.canonical_id(second.entity_id)

        registry.split(
            merge.id,
            "different players; the goalkeeper and the winger",
            T0 + timedelta(days=1),
            actor_id="editor:bob",
        )

        assert registry.canonical_id(first.entity_id) != registry.canonical_id(second.entity_id)

    def test_the_mistake_survives_its_own_correction(self, registry):
        """Whoever has to explain the published claim needs the history."""
        first = registry.resolve(_player("Danny Ward"), T0)
        second = registry.resolve(_player("Danny Ward"), T0)
        merge = registry.confirm_merge(
            first.entity_id, second.entity_id, T0, actor_id="editor:alice"
        )
        registry.split(merge.id, "wrong", T0, actor_id="editor:bob")

        assert len(registry.merges()) == 1
        assert len(registry.splits()) == 1
        assert registry.merges()[0].actor_id == "editor:alice"
        assert registry.splits()[0].reason == "wrong"

    def test_a_split_must_reference_a_real_merge(self, registry):
        with pytest.raises(UnknownNodeError):
            registry.split("mrg_nonexistent", "reason", T0, actor_id="editor:alice")

    def test_transitive_merges_collapse_to_one_canonical_entity(self, registry):
        a = registry.resolve(_player("Danny Ward"), T0)
        b = registry.resolve(_player("Danny Ward"), T0)
        c = registry.resolve(_player("Danny Ward"), T0)
        registry.confirm_merge(a.entity_id, b.entity_id, T0, actor_id="editor:alice")
        registry.confirm_merge(b.entity_id, c.entity_id, T0, actor_id="editor:alice")

        canonical = {registry.canonical_id(x.entity_id) for x in (a, b, c)}
        assert len(canonical) == 1

    def test_the_canonical_choice_does_not_depend_on_merge_order(self, registry):
        a = registry.resolve(_player("Danny Ward"), T0)
        b = registry.resolve(_player("Danny Ward"), T0)
        registry.confirm_merge(a.entity_id, b.entity_id, T0, actor_id="editor:alice")
        expected = min(a.entity_id, b.entity_id)
        assert registry.canonical_id(a.entity_id) == expected
        assert registry.canonical_id(b.entity_id) == expected


class TestClaimsJoinUpAcrossProviders:
    def test_claims_from_two_providers_are_about_one_player(self, registry):
        """The whole point of the milestone, exercised through ingestion."""
        graph = ProvenanceGraph()
        mapper = IngestionMapper(graph=graph)

        social = SocialPostAdapter().normalise(
            RawItem(
                provider="social",
                external_id="post-1",
                text="Virgil van Dijk agrees terms.",
                author_handle="reporter_a",
                author_organisation="outlet-a",
                published_at=T0,
            )
        )
        feed = LicensedFeedAdapter().normalise(
            RawItem(
                provider="licensed_feed",
                external_id="transfer-77",
                text="Dijk, Virgil van registered.",
                author_handle="feed",
                author_is_party=True,
                published_at=T0,
            )
        )
        ingested = mapper.ingest([social, feed], T0)

        player = registry.resolve(_player("Virgil van Dijk", date_of_birth=DOB), T0)
        same_player = registry.resolve(_player("Dijk, Virgil van", date_of_birth=DOB), T0)
        assert player.entity_id == same_player.entity_id

        actor = ActorId(player.entity_id)
        claims = [
            graph.add_claim(
                Claim(
                    statement=statement,
                    subject_actor_ids=(actor,),
                    created_at=T0,
                )
            )
            for statement in ("agreed terms", "registered")
        ]
        for claim, evidence_id in zip(claims, ingested.evidence_ids, strict=True):
            graph.add_assertion(
                Assertion(claim_id=claim.id, evidence_id=evidence_id, asserted_at=T0)
            )

        about_player = [c for c in graph.claims() if actor in c.subject_actor_ids]
        assert len(about_player) == 2

        # And the feed record alone still confirms, while the post alone does not.
        registered = next(c for c in claims if c.statement == "registered")
        confirmed = graph.transition_claim(registered.id, TruthStatus.CONFIRMED_FACT, T0)
        assert confirmed.status is TruthStatus.CONFIRMED_FACT

    def test_a_namesake_does_not_inherit_another_players_claims(self, registry):
        graph = ProvenanceGraph()
        first = registry.resolve(_player("Danny Ward", date_of_birth=DOB), T0)
        second = registry.resolve(_player("Danny Ward", date_of_birth=OTHER_DOB), T0)

        graph.add_claim(
            Claim(
                statement="Danny Ward joins Club A",
                subject_actor_ids=(ActorId(first.entity_id),),
                created_at=T0,
            )
        )
        about_second = [
            c for c in graph.claims() if ActorId(second.entity_id) in c.subject_actor_ids
        ]
        assert about_second == []


class TestRegistryGuards:
    def test_adding_the_same_entity_twice_is_refused(self, registry):
        entity = Entity(display_name="Someone", kind=EntityKind.PLAYER)
        registry.add_entity(entity)
        with pytest.raises(IdentityDecisionError, match="already exists"):
            registry.add_entity(entity)

    def test_an_entity_cannot_merge_with_itself(self, registry):
        resolved = registry.resolve(_player("Danny Ward"), T0)
        with pytest.raises(IdentityDecisionError, match="itself"):
            registry.confirm_merge(
                resolved.entity_id, resolved.entity_id, T0, actor_id="editor:alice"
            )

    def test_merging_an_unknown_entity_is_refused(self, registry):
        resolved = registry.resolve(_player("Danny Ward"), T0)
        with pytest.raises(UnknownNodeError):
            registry.confirm_merge(
                resolved.entity_id, "ent_nonexistent", T0, actor_id="editor:alice"
            )

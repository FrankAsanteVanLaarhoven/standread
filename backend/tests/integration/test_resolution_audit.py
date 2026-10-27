"""Every identity decision survives a restart, not only the ambiguous ones.

The gap this closes: only `MatchDecision.REVIEW` outcomes were ever written.
Auto-merges and new-entity creations — the confident majority, the decisions no
human ever looked at — left no trace at all. That is backwards for an audit
chain. When someone asks why a published claim was attached to this footballer,
the answer for most claims was "the matcher decided, and we did not keep the
reasoning".

`EntityMention.evidence_id` is the sharp end of it. Its own docstring says it
exists so a resolution can be audited back to the artefact that produced it, and
it was discarded on every path.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import create_engine, select

from nqfin.domain.errors import IdentityDecisionError, UnknownNodeError
from nqfin.entities.models import (
    Entity,
    EntityKind,
    EntityMention,
    ExternalRef,
    MatchDecision,
    MentionId,
    new_entity_id,
)
from nqfin.entities.registry import EntityRegistry
from nqfin.persistence.entity_store import dump_registry, load_registry
from nqfin.persistence.store import create_schema
from nqfin.persistence.tables import entity_mentions_table, entity_resolutions_table

T0 = datetime(2026, 1, 15, 12, 0, tzinfo=UTC)
DOB = date(1999, 3, 14)


@pytest.fixture
def engine():  # type: ignore[no-untyped-def]
    engine = create_engine("sqlite+pysqlite:///:memory:")
    create_schema(engine)
    return engine


def roundtrip(registry: EntityRegistry, engine) -> EntityRegistry:
    with engine.begin() as conn:
        dump_registry(registry, conn)
    with engine.connect() as conn:
        return load_registry(conn)


def mention(name: str = "Marcus Rashford", **kwargs: object) -> EntityMention:
    defaults: dict[str, object] = {
        "name": name,
        "kind": EntityKind.PLAYER,
        "observed_at": T0,
        "evidence_id": "evd_originating_artefact",
        "source_provider": "opta",
    }
    defaults.update(kwargs)
    return EntityMention(**defaults)  # type: ignore[arg-type]


class TestEveryDecisionIsRecorded:
    def test_a_new_entity_creation_is_audited(self):
        """The moment a footballer first exists in this system.

        Previously unwritten: nothing recorded that a mention created rather
        than matched, so "when did we first see this player, and from what"
        had no answer.
        """
        registry = EntityRegistry()
        resolution = registry.resolve(mention(), T0)
        assert resolution.created_new_entity
        assert registry.resolutions() == (resolution,)
        assert registry.mentions() == (resolution.mention,)

    def test_an_auto_merge_is_audited(self):
        """The decision nobody reviews, and therefore the one most needing a record."""
        registry = EntityRegistry()
        ref = ExternalRef("opta", "p1234")
        first = registry.resolve(mention(external_ref=ref), T0)
        second = registry.resolve(mention(external_ref=ref), T0 + timedelta(days=1))

        assert second.decision is MatchDecision.AUTO_MERGE
        assert second.entity_id == first.entity_id
        assert len(registry.resolutions()) == 2

    def test_a_review_is_audited_alongside_the_others(self):
        registry = EntityRegistry()
        registry.add_entity(
            Entity(display_name="Marcus Rashford", kind=EntityKind.PLAYER, created_at=T0)
        )
        resolution = registry.resolve(mention(), T0)
        assert resolution.decision in {MatchDecision.REVIEW, MatchDecision.NO_MATCH}
        assert resolution in registry.resolutions()

    def test_the_resolver_version_is_recorded_on_every_decision(self):
        """A decision has to be re-examinable against the policy that made it."""
        registry = EntityRegistry()
        assert registry.resolve(mention(), T0).resolver_version


class TestTheActorIdIsNoLongerDiscarded:
    def test_the_actor_who_drove_a_resolution_is_recorded(self):
        """``resolve`` accepted ``actor_id`` and dropped it on the floor.

        The parameter existed, callers could pass it, and nothing kept it — so
        an attributable identity decision was silently unattributed.
        """
        registry = EntityRegistry()
        resolution = registry.resolve(mention(), T0, actor_id="editor:jane")
        assert resolution.resolved_by == "editor:jane"

    def test_an_unattributed_matcher_decision_records_no_actor(self):
        """Absence is honest here: the matcher decided, no person did."""
        assert EntityRegistry().resolve(mention(), T0).resolved_by is None


class TestReResolution:
    def _registry_with_two_players(self) -> tuple[EntityRegistry, object, object]:
        registry = EntityRegistry()
        other = registry.add_entity(
            Entity(
                id=new_entity_id(),
                display_name="Other Player",
                kind=EntityKind.PLAYER,
                created_at=T0,
            )
        )
        original = registry.resolve(mention(), T0)
        return registry, original, other

    def test_re_resolving_supersedes_without_rewriting(self):
        """Both decisions stay readable.

        A claim published under the first decision has to remain explainable
        after the correction, which it cannot be if the first record is edited.
        """
        registry, original, other = self._registry_with_two_players()
        corrected = registry.re_resolve(
            original.mention.id, other.id, T0 + timedelta(days=2), actor_id="editor:jane"
        )
        assert corrected.supersedes == original.id
        assert original in registry.resolutions()
        assert len(registry.resolutions()) == 2

    def test_only_the_current_resolution_is_in_force(self):
        registry, original, other = self._registry_with_two_players()
        registry.re_resolve(
            original.mention.id, other.id, T0 + timedelta(days=2), actor_id="editor:jane"
        )
        in_force = registry.resolution_in_force(original.mention.id)
        assert in_force is not None
        assert in_force.entity_id == other.id

    def test_a_re_resolution_must_be_attributed(self):
        """Deciding which real person a mention refers to is never a background job."""
        registry, original, other = self._registry_with_two_players()
        with pytest.raises(IdentityDecisionError, match="attributed"):
            registry.re_resolve(original.mention.id, other.id, T0, actor_id="")

    def test_re_resolving_an_unknown_mention_is_refused(self):
        registry = EntityRegistry()
        with pytest.raises(UnknownNodeError, match="no resolution to replace"):
            registry.re_resolve(MentionId("men_nope"), new_entity_id(), T0, actor_id="editor:jane")

    def test_re_resolving_to_an_unknown_entity_is_refused(self):
        """Fail closed. Pointing a mention at an entity that does not exist would
        produce an edge about nobody."""
        registry = EntityRegistry()
        original = registry.resolve(mention(), T0)
        with pytest.raises(UnknownNodeError, match="unknown entity"):
            registry.re_resolve(original.mention.id, new_entity_id(), T0, actor_id="editor:jane")


class TestSurvivesRestart:
    def test_a_new_entity_decision_survives(self, engine):
        registry = EntityRegistry()
        original = registry.resolve(mention(), T0)
        reloaded = roundtrip(registry, engine)
        assert [r.id for r in reloaded.resolutions()] == [original.id]
        assert reloaded.resolutions()[0].created_new_entity

    def test_an_auto_merge_survives(self, engine):
        registry = EntityRegistry()
        ref = ExternalRef("opta", "p1234")
        registry.resolve(mention(external_ref=ref), T0)
        registry.resolve(mention(external_ref=ref), T0 + timedelta(days=1))
        reloaded = roundtrip(registry, engine)
        decisions = [r.decision for r in reloaded.resolutions()]
        assert MatchDecision.AUTO_MERGE in decisions

    def test_evidence_id_survives_persistence_and_reload(self, engine):
        """The link the whole audit chain rests on, and the one that was dropped."""
        registry = EntityRegistry()
        registry.resolve(mention(evidence_id="evd_the_artefact"), T0)
        reloaded = roundtrip(registry, engine)
        assert reloaded.mentions()[0].evidence_id == "evd_the_artefact"

    def test_the_full_mention_survives_not_merely_its_name(self, engine):
        """Name and kind alone cannot be re-adjudicated against the payload."""
        registry = EntityRegistry()
        registry.resolve(
            mention(
                external_ref=ExternalRef("opta", "p1234"),
                date_of_birth=DOB,
                club_hint="Manchester United",
                nationality="ENG",
            ),
            T0,
        )
        restored = roundtrip(registry, engine).mentions()[0]
        assert restored.external_ref == ExternalRef("opta", "p1234")
        assert restored.date_of_birth == DOB
        assert restored.club_hint == "Manchester United"
        assert restored.nationality == "ENG"
        assert restored.source_provider == "opta"
        assert restored.observed_at == T0

    def test_a_provider_id_containing_a_colon_round_trips_intact(self, engine):
        """The one identifier strong enough to merge two people unaided.

        Stored as ``provider:id``; splitting greedily would corrupt it silently.
        """
        registry = EntityRegistry()
        registry.resolve(mention(external_ref=ExternalRef("feed", "a:b:c")), T0)
        assert roundtrip(registry, engine).mentions()[0].external_ref == ExternalRef(
            "feed", "a:b:c"
        )

    def test_both_records_of_a_re_resolution_survive(self, engine):
        registry = EntityRegistry()
        other = registry.add_entity(
            Entity(display_name="Other Player", kind=EntityKind.PLAYER, created_at=T0)
        )
        original = registry.resolve(mention(), T0)
        registry.re_resolve(
            original.mention.id, other.id, T0 + timedelta(days=2), actor_id="editor:jane"
        )
        reloaded = roundtrip(registry, engine)
        assert len(reloaded.resolutions()) == 2
        in_force = reloaded.resolution_in_force(original.mention.id)
        assert in_force is not None
        assert in_force.entity_id == other.id
        assert in_force.resolved_by == "editor:jane"

    def test_dumping_twice_writes_nothing_new(self, engine):
        registry = EntityRegistry()
        registry.resolve(mention(), T0)
        with engine.begin() as conn:
            dump_registry(registry, conn)
            dump_registry(registry, conn)
        with engine.connect() as conn:
            assert len(list(conn.execute(select(entity_mentions_table)))) == 1
            assert len(list(conn.execute(select(entity_resolutions_table)))) == 1


class TestReconstructionCannotInstallCorruptState:
    def test_a_resolution_without_its_mention_is_rejected(self):
        """Storage that lost a mention is corrupt, not a variant to tolerate."""
        registry = EntityRegistry()
        orphan = registry.resolve(mention(), T0)
        fresh = EntityRegistry()
        with pytest.raises(UnknownNodeError, match="unrestored mention"):
            fresh.restore(resolutions=[orphan])

    def test_a_resolution_pointing_at_an_unrestored_entity_is_rejected(self):
        registry = EntityRegistry()
        resolution = registry.resolve(mention(), T0)
        fresh = EntityRegistry()
        with pytest.raises(UnknownNodeError, match="unrestored entity"):
            fresh.restore(mentions=[resolution.mention], resolutions=[resolution])


class TestTheReviewQueueIsStillAWorkList:
    def test_working_a_review_does_not_erase_its_resolution(self, engine):
        """The queue empties; the audit record does not.

        Conflating them is how "how long did this sit unreviewed" and "what did
        we decide" end up as the same row, so answering one destroys the other.
        """
        registry = EntityRegistry()
        registry.add_entity(
            Entity(display_name="Marcus Rashford", kind=EntityKind.PLAYER, created_at=T0)
        )
        resolution = registry.resolve(mention(), T0)
        before = len(registry.resolutions())
        if resolution.decision is MatchDecision.REVIEW:
            registry.confirm_merge(
                resolution.entity_id,
                resolution.review_candidates[0],
                T0 + timedelta(days=1),
                actor_id="editor:jane",
            )
            assert registry.review_queue() == ()
        assert len(registry.resolutions()) == before


class TestTheReviewQueueIsDerivedWork:
    """Reported as a finding and reproduced before being fixed.

    `_drop_from_review` was reachable only from `apply_merge`, so a mention an
    editor re-resolved stayed queued for ever and was offered to the next
    reviewer indefinitely. `search_catalogue`'s `awaiting_review` inherited it,
    so the staleness was visible in the product rather than only internally.
    """

    def test_an_editorial_re_resolution_finishes_the_review_item(self):
        registry = EntityRegistry()
        first = registry.resolve(_mention("Rian Vale", club_hint="Northbridge"), T0)
        registry.resolve(_mention("Rian Vale", club_hint="Vale City"), T0)
        queued = registry.review_queue()
        assert len(queued) == 1  # positive control: something was queued

        registry.re_resolve(
            queued[0].mention.id, first.entity_id, T0, actor_id="editor-1", reason="same person"
        )

        assert list(registry.review_queue()) == []

    def test_the_durable_record_is_still_append_only(self):
        """The queue is derived work; the resolution history is not. Clearing
        the first must not touch the second."""
        registry = EntityRegistry()
        first = registry.resolve(_mention("Rian Vale", club_hint="Northbridge"), T0)
        registry.resolve(_mention("Rian Vale", club_hint="Vale City"), T0)
        queued = registry.review_queue()[0]
        before = len(registry.resolutions())

        replacement = registry.re_resolve(
            queued.mention.id, first.entity_id, T0, actor_id="editor-1", reason="same person"
        )

        assert len(registry.resolutions()) == before + 1
        assert replacement.supersedes is not None


class TestANoMatchRecordsWhyItWasNotAMatch:
    """The narrower half of a finding reported as "VETO collapses to NO_MATCH".

    That part is **not** a defect: `best_assessment` excludes vetoed candidates
    because a contradicted candidate is not a weak match but a wrong one, so
    creating a new entity is the correct outcome. `VETO` is a verdict about one
    candidate and never the outcome of resolving a mention.

    What was genuinely lost is the reason. A no-match over an entirely vetoed
    candidate set recorded `assessment=None`, discarding the strongest signal
    the matcher has — and a reviewer later asking why two same-named players
    were kept apart would find nothing, with merging them the obvious remedy.
    """

    def test_a_date_of_birth_conflict_survives_onto_the_resolution(self):
        registry = EntityRegistry()
        registry.resolve(_mention("Rian Vale", date_of_birth=date(2001, 3, 4)), T0)

        second = registry.resolve(_mention("Rian Vale", date_of_birth=date(1996, 11, 20)), T0)

        assert second.decision is MatchDecision.NO_MATCH
        assert second.created_new_entity is True
        assert second.assessment is not None
        assert "date_of_birth_conflict" in {reason.name for reason in second.assessment.reasons}

    def test_a_first_sighting_records_no_assessment_rather_than_an_empty_one(self):
        """With no candidates there is nothing to explain, and inventing an
        empty assessment would make "nobody to compare against" and "compared
        and rejected" read alike."""
        registry = EntityRegistry()

        first = registry.resolve(_mention("Tomas Ekwueme-Hart"), T0)

        assert first.assessment is None


class TestResolvedByRecordsWhoRanItNotWhoDecided:
    """`resolved_by` still means exactly what it always meant.

    `resolve` stamps its `actor_id` on every branch, so an ingestion service
    that ran the matcher is recorded here exactly as an editor who made a
    judgement. That is now answered by `decided_by_principal` beside it rather
    than by reinterpreting this column — reinterpreting it would decide, after
    the fact, what every historical value meant.

    So these assertions are unchanged on purpose. A reader relying on
    `resolved_by` must keep getting what it has always given; the new column is
    what tells them whether a person judged.
    """

    def test_an_automatic_resolution_carries_whatever_the_caller_passed(self):
        registry = EntityRegistry()

        automatic = registry.resolve(
            _mention("Tomas Ekwueme-Hart"), T0, actor_id="ingestion-service"
        )

        assert automatic.decision is MatchDecision.NO_MATCH
        assert automatic.resolved_by == "ingestion-service"
        assert automatic.decided_by_principal is None, "the matcher decided, not a person"

    def test_only_the_editorial_paths_require_one(self):
        """The distinction that does hold today, and the one a consumer may
        rely on: a re-resolution cannot be recorded without an actor."""
        registry = EntityRegistry()
        first = registry.resolve(_mention("Rian Vale"), T0)

        with pytest.raises(IdentityDecisionError):
            registry.re_resolve(first.mention.id, first.entity_id, T0, actor_id="")


def _mention(name: str, **overrides: object) -> EntityMention:
    return EntityMention(name=name, kind=EntityKind.PLAYER, **overrides)  # type: ignore[arg-type]

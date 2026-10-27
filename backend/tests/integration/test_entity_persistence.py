"""Entity persistence round-trip.

The failure this guards against: a restart quietly discarding identity
decisions, so two entities an editor merged last week are two entities again
and nobody notices until a claim is published about the wrong player.

Equivalence is asserted on *behaviour* — does the reloaded registry resolve the
same mentions to the same entities — not on rows matching.
"""

from __future__ import annotations

from datetime import date, timedelta

import pytest
from sqlalchemy import create_engine

from nqfin.entities.models import (
    EntityKind,
    EntityMention,
    ExternalRef,
    MatchDecision,
)
from nqfin.entities.registry import EntityRegistry
from nqfin.persistence.entity_store import dump_registry, load_registry
from nqfin.persistence.store import create_schema
from tests.conftest import T0

DOB = date(1991, 7, 8)
OTHER_DOB = date(1997, 3, 22)


@pytest.fixture
def engine():  # type: ignore[no-untyped-def]
    engine = create_engine("sqlite+pysqlite:///:memory:")
    create_schema(engine)
    return engine


def _player(name: str, **kwargs) -> EntityMention:  # type: ignore[no-untyped-def]
    return EntityMention(name=name, kind=EntityKind.PLAYER, **kwargs)


def _roundtrip(registry: EntityRegistry, engine) -> EntityRegistry:  # type: ignore[no-untyped-def]
    with engine.begin() as conn:
        dump_registry(registry, conn)
    with engine.connect() as conn:
        return load_registry(conn)


def _fingerprint(registry: EntityRegistry) -> dict[str, object]:
    return {
        "entities": sorted(
            (
                e.id,
                e.display_name,
                e.kind.value,
                e.date_of_birth.isoformat() if e.date_of_birth else None,
                tuple(sorted(e.known_names)),
                tuple(sorted(e.external_refs)),
            )
            for e in registry.entities()
        ),
        "canonical": sorted((e.id, registry.canonical_id(e.id)) for e in registry.entities()),
        "merges": sorted((m.id, m.left, m.right, m.actor_id) for m in registry.merges()),
        "splits": sorted((s.id, s.merge_id, s.reason) for s in registry.splits()),
        "queue": sorted((r.entity_id or "", r.mention.name) for r in registry.review_queue()),
    }


class TestRoundTrip:
    def test_a_reloaded_registry_is_equivalent(self, engine):
        registry = EntityRegistry()
        registry.resolve(_player("Virgil van Dijk", date_of_birth=DOB), T0)
        registry.resolve(
            _player(
                "Dijk, Virgil van",
                date_of_birth=DOB,
                external_ref=ExternalRef("licensed_feed", "5521"),
            ),
            T0,
        )
        registry.resolve(_player("Danny Ward", date_of_birth=OTHER_DOB), T0)

        restored = _roundtrip(registry, engine)
        assert _fingerprint(restored) == _fingerprint(registry)

    def test_a_reloaded_registry_resolves_new_mentions_the_same_way(self, engine):
        """The property that actually matters: the same mention still lands on
        the same entity after a restart."""
        registry = EntityRegistry()
        original = registry.resolve(
            _player(
                "Virgil van Dijk",
                date_of_birth=DOB,
                external_ref=ExternalRef("licensed_feed", "5521"),
            ),
            T0,
        )

        restored = _roundtrip(registry, engine)
        again = restored.resolve(
            _player("VVD", external_ref=ExternalRef("licensed_feed", "5521")), T0
        )

        assert again.decision is MatchDecision.AUTO_MERGE
        assert again.entity_id == original.entity_id

    def test_dumping_twice_writes_nothing_new(self, engine):
        registry = EntityRegistry()
        registry.resolve(_player("Virgil van Dijk", date_of_birth=DOB), T0)
        with engine.begin() as conn:
            dump_registry(registry, conn)
        with engine.begin() as conn:
            dump_registry(registry, conn)
        restored = _roundtrip(registry, engine)
        assert len(restored.entities()) == 1


class TestIdentityDecisionsSurvive:
    def test_a_confirmed_merge_survives_a_restart(self, engine):
        """Without this, an editor's decision is discarded on deploy."""
        registry = EntityRegistry()
        first = registry.resolve(_player("Danny Ward"), T0)
        second = registry.resolve(_player("Danny Ward"), T0)
        registry.confirm_merge(first.entity_id, second.entity_id, T0, actor_id="editor:alice")

        restored = _roundtrip(registry, engine)
        assert restored.canonical_id(first.entity_id) == restored.canonical_id(second.entity_id)
        assert restored.merges()[0].actor_id == "editor:alice"

    def test_a_reversed_merge_stays_reversed(self, engine):
        """And the reversal must survive too, or a split silently un-splits."""
        registry = EntityRegistry()
        first = registry.resolve(_player("Danny Ward"), T0)
        second = registry.resolve(_player("Danny Ward"), T0)
        merge = registry.confirm_merge(
            first.entity_id, second.entity_id, T0, actor_id="editor:alice"
        )
        registry.split(merge.id, "different players", T0 + timedelta(days=1), actor_id="editor:bob")

        restored = _roundtrip(registry, engine)
        assert restored.canonical_id(first.entity_id) != restored.canonical_id(second.entity_id)
        assert restored.splits()[0].reason == "different players"

    def test_the_mistake_and_its_correction_both_survive(self, engine):
        registry = EntityRegistry()
        first = registry.resolve(_player("Danny Ward"), T0)
        second = registry.resolve(_player("Danny Ward"), T0)
        merge = registry.confirm_merge(
            first.entity_id, second.entity_id, T0, actor_id="editor:alice"
        )
        registry.split(merge.id, "wrong", T0, actor_id="editor:bob")

        restored = _roundtrip(registry, engine)
        assert len(restored.merges()) == 1
        assert len(restored.splits()) == 1


class TestReviewQueue:
    def test_an_unworked_queue_survives_a_restart(self, engine):
        registry = EntityRegistry()
        registry.resolve(_player("Danny Ward"), T0)
        registry.resolve(_player("Danny Ward"), T0)
        assert len(registry.review_queue()) == 1

        restored = _roundtrip(registry, engine)
        assert len(restored.review_queue()) == 1
        assert restored.review_queue()[0].mention.name == "Danny Ward"
        assert restored.review_queue()[0].review_candidates

    def test_a_worked_item_does_not_come_back(self, engine):
        """A queue that refills itself on restart is worse than no queue."""
        registry = EntityRegistry()
        first = registry.resolve(_player("Danny Ward"), T0)
        second = registry.resolve(_player("Danny Ward"), T0)
        with engine.begin() as conn:
            dump_registry(registry, conn)

        registry.confirm_merge(first.entity_id, second.entity_id, T0, actor_id="editor:alice")
        assert not registry.review_queue()

        with engine.begin() as conn:
            dump_registry(registry, conn)
        with engine.connect() as conn:
            restored = load_registry(conn)

        assert not restored.review_queue()

    def test_the_stored_reasons_are_preserved_for_the_reviewer(self, engine):
        registry = EntityRegistry()
        registry.resolve(_player("Danny Ward"), T0)
        registry.resolve(_player("Danny Ward"), T0)

        restored = _roundtrip(registry, engine)
        assessment = restored.review_queue()[0].assessment
        assert assessment is not None
        assert assessment.explain()


class TestAttributeObservations:
    def test_a_date_of_birth_learned_later_is_retained(self, engine):
        """Filling in a null is a mutation in a column model. Here it is a new
        observation row."""
        registry = EntityRegistry()
        created = registry.resolve(
            _player("Virgil van Dijk", external_ref=ExternalRef("social", "1")), T0
        )
        assert registry.entity(created.entity_id).date_of_birth is None

        registry.resolve(
            _player(
                "Virgil van Dijk",
                date_of_birth=DOB,
                external_ref=ExternalRef("social", "1"),
            ),
            T0,
        )
        assert registry.entity(created.entity_id).date_of_birth == DOB

        restored = _roundtrip(registry, engine)
        assert restored.entity(created.entity_id).date_of_birth == DOB

    def test_every_known_name_survives(self, engine):
        registry = EntityRegistry()
        created = registry.resolve(_player("Virgil van Dijk", date_of_birth=DOB), T0)
        registry.resolve(_player("Dijk, Virgil van", date_of_birth=DOB), T0)

        restored = _roundtrip(registry, engine)
        names = restored.entity(created.entity_id).known_names
        assert {"Virgil van Dijk", "Dijk, Virgil van"} <= names

    def test_the_display_name_is_not_overwritten_by_a_later_payload(self, engine):
        registry = EntityRegistry()
        created = registry.resolve(_player("Virgil van Dijk", date_of_birth=DOB), T0)
        registry.resolve(_player("Dijk, Virgil van", date_of_birth=DOB), T0)

        restored = _roundtrip(registry, engine)
        assert restored.entity(created.entity_id).display_name == "Virgil van Dijk"


class TestRestoreGuards:
    def test_a_merge_referencing_a_missing_entity_is_refused(self, engine):
        """Reconstruction must not be able to install state the registry would
        never have produced."""
        from nqfin.domain.errors import UnknownNodeError
        from nqfin.entities.models import EntityId, MergeRecord

        registry = EntityRegistry()
        with pytest.raises(UnknownNodeError):
            registry.restore(
                merges=[
                    MergeRecord(
                        left=EntityId("ent_a"),
                        right=EntityId("ent_b"),
                        decision=MatchDecision.REVIEW,
                        recorded_at=T0,
                    )
                ]
            )

    def test_a_split_referencing_a_missing_merge_is_refused(self):
        from nqfin.domain.errors import UnknownNodeError
        from nqfin.entities.models import SplitRecord

        registry = EntityRegistry()
        with pytest.raises(UnknownNodeError):
            registry.restore(splits=[SplitRecord(merge_id="mrg_nope", reason="x", recorded_at=T0)])

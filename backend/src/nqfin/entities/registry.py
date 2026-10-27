"""The entity registry.

Append-only, like everything else. Entities are never deleted or rewritten;
identity is *derived* by traversing recorded merges. That is what makes a wrong
merge reversible: a split marks the merge inactive, the closure is recomputed,
and both the merge and the correction remain in the log.

A destructive merge — rewriting one entity's ids into another and deleting the
loser — is the usual implementation and it is unrecoverable. Once a merge has
been applied that way, nothing records that the two were ever separate, so the
error cannot be found later even when someone notices the published claim was
about the wrong player.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime

from nqfin.domain.errors import IdentityDecisionError, UnknownNodeError
from nqfin.entities import names
from nqfin.entities.matching import best_assessment, rejection_reasons, rejection_verdict
from nqfin.entities.models import (
    Entity,
    EntityId,
    EntityKind,
    EntityMention,
    MatchAssessment,
    MatchDecision,
    MentionId,
    MergeRecord,
    Resolution,
    SplitRecord,
)


@dataclass(frozen=True, slots=True)
class ResolutionPlan:
    """What resolving a mention would record, before anything is recorded.

    Handed between the validation and the write so a route can store an identity
    decision before applying it. Applying first would mean unwinding on a storage
    failure, and unwinding an identity decision is the one thing this registry is
    built never to do.
    """

    resolution: Resolution
    new_entity: Entity | None = None
    """The entity this resolution would create, or ``None`` when it matched an
    existing one. Creation is the reluctant branch: an unmatched mention makes a
    new entity rather than guessing."""

    absorbed_entity: Entity | None = None
    """The existing entity, updated with what this mention added."""

    learned_names: tuple[str, ...] = ()
    learned_refs: tuple[str, ...] = ()
    queue_review: bool = False


@dataclass
class EntityRegistry:
    """Resolves mentions to entities and records identity decisions."""

    _entities: dict[EntityId, Entity] = field(default_factory=dict)
    _by_blocking_key: dict[str, set[EntityId]] = field(default_factory=lambda: defaultdict(set))
    _by_external_ref: dict[str, EntityId] = field(default_factory=dict)
    _merges: list[MergeRecord] = field(default_factory=list)
    _splits: list[SplitRecord] = field(default_factory=list)
    _review_queue: list[Resolution] = field(default_factory=list)
    # Every mention ever seen and every resolution ever reached. Distinct from
    # the review queue, which is a work list that empties: these are the audit
    # record and they only grow.
    _mentions: dict[MentionId, EntityMention] = field(default_factory=dict)
    _resolutions: list[Resolution] = field(default_factory=list)

    # ---------------------------------------------------------------- reads

    def entity(self, entity_id: EntityId) -> Entity:
        return self._entities[entity_id]

    def entities(self) -> tuple[Entity, ...]:
        return tuple(self._entities.values())

    def merges(self) -> tuple[MergeRecord, ...]:
        return tuple(self._merges)

    def splits(self) -> tuple[SplitRecord, ...]:
        return tuple(self._splits)

    def review_queue(self) -> tuple[Resolution, ...]:
        """Mentions a person still needs to decide on.

        A queue nobody works is a queue that silently drops identity. Its depth
        is worth alerting on.
        """
        return tuple(self._review_queue)

    def mentions(self) -> tuple[EntityMention, ...]:
        """Every mention observed, in the order first seen.

        Immutable. A mention is what a source said on one occasion; re-reading
        the same payload does not change it, and a later payload saying
        something different is a new mention rather than an edit to this one.
        """
        return tuple(self._mentions.values())

    def mention(self, mention_id: MentionId) -> EntityMention:
        if mention_id not in self._mentions:
            raise UnknownNodeError(f"unknown mention {mention_id}")
        return self._mentions[mention_id]

    def resolutions(self) -> tuple[Resolution, ...]:
        """Every identity decision reached, including superseded ones."""
        return tuple(self._resolutions)

    def resolution_in_force(self, mention_id: MentionId) -> Resolution | None:
        """The decision currently standing for ``mention_id``, if any.

        Computed from the log rather than read off a flag, so re-adjudicating a
        mention takes effect immediately and cannot leave a stale pointer. The
        superseded record stays readable — which is what lets someone explain a
        claim published under the earlier decision.
        """
        superseded = {r.supersedes for r in self._resolutions if r.supersedes is not None}
        for resolution in reversed(self._resolutions):
            if resolution.mention.id == mention_id and resolution.id not in superseded:
                return resolution
        return None

    def canonical_by_mention(self) -> dict[MentionId, EntityId]:
        """Every mention with an in-force resolution, mapped to its canonical entity.

        The projection builder consumes this rather than the registry itself, so
        that nothing downstream of identity can reach a resolver. Two things
        move underneath it and both should: re-adjudicating a resolution
        re-points the mention, and a merge or split re-points the entity. A
        mention with no resolution in force is absent, so an unadjudicated
        endpoint projects nothing rather than guessing.
        """
        resolved: dict[MentionId, EntityId] = {}
        for mention_id in self._mentions:
            resolution = self.resolution_in_force(mention_id)
            if resolution is None or resolution.entity_id is None:
                continue
            resolved[mention_id] = self.canonical_id(resolution.entity_id)
        return resolved

    def resolution_summaries(self) -> dict[MentionId, Resolution]:
        """Every mention with a resolution in force, and which one it is.

        Handed to the query layer as plain data so nothing downstream of
        identity can reach a resolver (ADR-0010). Richer than
        :meth:`canonical_by_mention` because an explanation has to name the
        decision, who made it and when - "which entity" is the answer, and
        "on whose authority" is what makes it checkable.
        """
        out: dict[MentionId, Resolution] = {}
        for mention_id in self._mentions:
            resolution = self.resolution_in_force(mention_id)
            if resolution is not None:
                out[mention_id] = resolution
        return out

    def active_merges(self) -> tuple[MergeRecord, ...]:
        reversed_ids = {split.merge_id for split in self._splits}
        return tuple(m for m in self._merges if m.id not in reversed_ids)

    def canonical_id(self, entity_id: EntityId) -> EntityId:
        """The entity currently representing this one.

        Computed from active merges every time rather than cached, so a split
        takes effect immediately and cannot leave a stale pointer behind.
        """
        parent: dict[EntityId, EntityId] = {}

        def find(node: EntityId) -> EntityId:
            seen: set[EntityId] = set()
            while node in parent and parent[node] != node:
                if node in seen:  # pragma: no cover - defensive
                    break
                seen.add(node)
                node = parent[node]
            return node

        for merge in self.active_merges():
            left_root, right_root = find(merge.left), find(merge.right)
            if left_root == right_root:
                continue
            # Deterministic: the lexicographically smaller id wins, so the
            # canonical entity does not depend on merge ordering.
            winner, loser = sorted((left_root, right_root))
            parent.setdefault(winner, winner)
            parent[loser] = winner

        return find(entity_id)

    def canonical_entity(self, entity_id: EntityId) -> Entity:
        return self._entities[self.canonical_id(entity_id)]

    def aliases_of(self, entity_id: EntityId) -> frozenset[EntityId]:
        """Every entity id resolving to the same canonical entity."""
        canonical = self.canonical_id(entity_id)
        return frozenset(eid for eid in self._entities if self.canonical_id(eid) == canonical)

    # --------------------------------------------------------------- writes

    def add_entity(self, entity: Entity) -> Entity:
        if entity.id in self._entities:
            raise IdentityDecisionError(f"entity {entity.id} already exists")
        self._entities[entity.id] = entity
        for key in names.blocking_keys(entity.display_name):
            self._by_blocking_key[key].add(entity.id)
        for known in entity.known_names:
            for key in names.blocking_keys(known):
                self._by_blocking_key[key].add(entity.id)
        for ref in entity.external_refs:
            self._by_external_ref[ref] = entity.id
        return entity

    def candidates_for(self, mention: EntityMention) -> list[Entity]:
        """Narrow the comparison set.

        Blocking is a performance device, never a correctness one: keys are
        generated generously, and a missed block only costs a comparison.
        """
        ids: set[EntityId] = set()
        if mention.external_ref is not None:
            direct = self._by_external_ref.get(mention.external_ref.key())
            if direct is not None:
                ids.add(direct)
        for key in names.blocking_keys(mention.name):
            ids |= self._by_blocking_key.get(key, set())
        return [
            self._entities[eid] for eid in sorted(ids) if self._entities[eid].kind is mention.kind
        ]

    def observe(self, mention: EntityMention) -> EntityMention:
        """Record that a source named somebody, and decide nothing.

        The primitive structured ingestion needs and the one the registry did
        not have. Every existing path into ``_mentions`` also reaches a decision:
        :meth:`resolve` always produces a resolution, and :meth:`restore` is the
        persistence seam replaying decisions already made. An adapter filing a
        report had no way to say *this name appeared* without also asserting who
        it refers to — so the only supported ingestion path decided identity as a
        side effect of accepting a claim, which is exactly what ADR-0010 forbids.

        The mention is durable and immutable from here. Nothing about it is
        adjudicated: it has no resolution in force, so it is absent from
        :meth:`canonical_by_mention` and any proposition naming it projects
        nothing until a person decides. That is the fail-closed default, not a
        gap.

        Re-observing the same id is a no-op rather than an error. A mention is
        what a source said on one occasion; a retried delivery of the same
        payload is the same occasion.
        """
        return self._mentions.setdefault(mention.id, mention)

    def unresolved_mentions(self) -> tuple[EntityMention, ...]:
        """Mentions observed and never adjudicated, oldest first.

        A distinct queue from :meth:`review_queue`, and the distinction matters
        operationally. A review item is a decision the matcher *reached* and
        flagged as uncertain; these are mentions nobody has looked at, which is
        the state every structured ingestion starts in. Merging the two would
        hide a growing backlog of untouched names inside a list of adjudicated
        near-misses.
        """
        return tuple(
            mention
            for mention_id, mention in self._mentions.items()
            if self.resolution_in_force(mention_id) is None
        )

    def adjudicate(
        self, mention_id: MentionId, now: datetime, *, actor_id: str | None = None
    ) -> Resolution:
        """Run identity resolution over a mention already observed.

        The counterpart to :meth:`observe`: ingestion records the name, and this
        — a separate, separately authorised act — decides who it refers to.
        Deliberately the same matcher and the same reluctance as
        :meth:`resolve`; only the moment differs.
        """
        return self.resolve(self.mention(mention_id), now, actor_id=actor_id)

    def plan_resolution(
        self, mention: EntityMention, now: datetime, *, actor_id: str | None = None
    ) -> ResolutionPlan:
        """Decide what resolving this mention would record, and record nothing.

        The matching half of :meth:`resolve`, separated so a route can persist
        the decision before applying it. Applying first would mean unwinding on a
        storage failure, and unwinding an identity decision is the one thing this
        registry is built never to do.

        Pure: no entity is created, no queue is touched, no log is appended.
        """
        candidates = self.candidates_for(mention)
        entity, assessment = best_assessment(mention, candidates)

        if entity is not None and assessment is not None:
            if assessment.decision is MatchDecision.AUTO_MERGE:
                absorbed, names, refs = self._absorbed(entity, mention)
                return ResolutionPlan(
                    resolution=Resolution(
                        mention=mention,
                        entity_id=self.canonical_id(entity.id),
                        decision=MatchDecision.AUTO_MERGE,
                        assessment=assessment,
                        recorded_at=now,
                        resolved_by=actor_id,
                    ),
                    absorbed_entity=absorbed,
                    learned_names=names,
                    learned_refs=refs,
                )

            if assessment.decision is MatchDecision.REVIEW:
                created = self._entity_from_mention(mention, now)
                return ResolutionPlan(
                    resolution=Resolution(
                        mention=mention,
                        entity_id=created.id,
                        decision=MatchDecision.REVIEW,
                        assessment=assessment,
                        created_new_entity=True,
                        review_candidates=tuple(
                            sorted(
                                {self.canonical_id(c.id) for c in candidates if c.id != created.id}
                            )
                        ),
                        recorded_at=now,
                        resolved_by=actor_id,
                    ),
                    new_entity=created,
                    queue_review=True,
                )

        created = self._entity_from_mention(mention, now)
        return ResolutionPlan(
            resolution=Resolution(
                mention=mention,
                entity_id=created.id,
                decision=MatchDecision.NO_MATCH,
                # `best_assessment` returns None when every candidate was
                # vetoed, so this branch used to record a no-match with no
                # reason at all — discarding the date-of-birth conflict that
                # caused it. A reviewer later asking why two same-named players
                # were kept apart found nothing, and the obvious remedy is to
                # merge them.
                # The verdict is `VETO` when a candidate was actively ruled out
                # and `NO_MATCH` when none looked close enough. Recording both
                # as `NO_MATCH` discarded the strongest signal the matcher has —
                # a date-of-birth conflict between two footballers of one name —
                # leaving a merge-suggestion job to offer the same pair again
                # with no record that the system had already refused it.
                #
                # The *resolution's* decision stays `NO_MATCH`: a new entity was
                # created, and that is the outcome either way.
                assessment=assessment
                or (
                    MatchAssessment(
                        rejection_verdict(mention, candidates),
                        0.0,
                        rejection_reasons(mention, candidates),
                    )
                    if candidates
                    else None
                ),
                created_new_entity=True,
                recorded_at=now,
                resolved_by=actor_id,
            ),
            new_entity=created,
        )

    def apply_resolution(self, plan: ResolutionPlan) -> Resolution:
        """Commit a planned resolution to the in-memory registry.

        Every step is an append whose preconditions were settled when the plan
        was built, so this cannot fail against a decision that has already been
        stored.
        """
        if plan.new_entity is not None:
            self.add_entity(plan.new_entity)
        if plan.absorbed_entity is not None:
            self._install_absorbed(plan.absorbed_entity, plan.learned_names, plan.learned_refs)
        recorded = self._record(plan.resolution)
        if plan.queue_review:
            self._review_queue.append(recorded)
        return recorded

    def resolve(
        self, mention: EntityMention, now: datetime, *, actor_id: str | None = None
    ) -> Resolution:
        """Resolve a mention, creating or merging only where it is safe.

        An unresolved mention creates a **new entity** rather than guessing.
        Two entities that turn out to be one person can be merged later by a
        reviewer; one entity that turns out to be two people has already
        published a claim about the wrong footballer.
        """
        return self.apply_resolution(self.plan_resolution(mention, now, actor_id=actor_id))

    def re_resolve(
        self,
        mention_id: MentionId,
        entity_id: EntityId,
        now: datetime,
        *,
        actor_id: str,
        reason: str = "",
    ) -> Resolution:
        """Record an editor's decision that a mention belongs to a different entity.

        The only way a resolution changes. Requires an ``actor_id`` for the same
        reason a merge does: deciding which real person a mention refers to is
        an attributable act, never a background job (ADR-0008).

        The previous resolution is superseded, not rewritten. A projection built
        under the old decision can still be explained after the correction, and
        withdrawing the new decision restores nothing silently — it too would be
        a further append.
        """
        if not actor_id:
            raise IdentityDecisionError("a re-resolution must be attributed to an actor")
        current = self.resolution_in_force(mention_id)
        if current is None:
            raise UnknownNodeError(f"mention {mention_id} has no resolution to replace")
        if entity_id not in self._entities:
            raise UnknownNodeError(f"unknown entity {entity_id}")
        resolution = self._record(
            Resolution(
                mention=current.mention,
                entity_id=entity_id,
                decision=MatchDecision.REVIEW,
                assessment=current.assessment,
                review_candidates=current.review_candidates,
                recorded_at=now,
                resolved_by=actor_id,
                # The one place a person is required to have judged, so the one
                # place this can be filled in truthfully. `resolved_by` records
                # the same value here and something weaker everywhere else, and
                # a reader cannot tell the two apart from that column alone.
                decided_by_principal=actor_id,
                supersedes=current.id,
            )
        )
        # The queue is derived work, not identity history. An editor who has
        # just decided this mention has finished the review item, and leaving it
        # queued meant the same mention was offered to a reviewer for ever —
        # only `apply_merge` ever cleared the queue, so a re-resolution left it
        # behind. The durable record above is untouched and still append-only.
        self._drop_mention_from_review(current.mention.id)
        return resolution

    def plan_merge(
        self,
        left: EntityId,
        right: EntityId,
        now: datetime,
        *,
        actor_id: str | None = None,
    ) -> MergeRecord:
        """Validate a merge and build its record without applying it."""
        if not actor_id:
            raise IdentityDecisionError("a merge must be attributed to an actor")
        for entity_id in (left, right):
            if entity_id not in self._entities:
                raise UnknownNodeError(f"unknown entity {entity_id}")
        if left == right:
            raise IdentityDecisionError("an entity cannot be merged with itself")
        return MergeRecord(
            left=left,
            right=right,
            decision=MatchDecision.REVIEW,
            recorded_at=now,
            actor_id=actor_id,
        )

    def apply_merge(self, record: MergeRecord) -> MergeRecord:
        self._merges.append(record)
        self._drop_from_review(record.left, record.right)
        return record

    def confirm_merge(
        self,
        left: EntityId,
        right: EntityId,
        now: datetime,
        *,
        actor_id: str | None = None,
        reason: str = "",
    ) -> MergeRecord:
        """Record a reviewer's decision that two entities are one.

        Requires an ``actor_id``: identity decisions about real people are
        attributable acts, not background jobs.
        """
        return self.apply_merge(self.plan_merge(left, right, now, actor_id=actor_id))

    def split(
        self, merge_id: str, reason: str, now: datetime, *, actor_id: str | None = None
    ) -> SplitRecord:
        """Reverse a merge.

        The merge stays in the log. What is recorded is that it should no longer
        be applied, which keeps the history of the mistake available to whoever
        has to explain the published claim it produced.
        """
        return self.apply_split(self.plan_split(merge_id, reason, now, actor_id=actor_id))

    def plan_split(
        self, merge_id: str, reason: str, now: datetime, *, actor_id: str | None = None
    ) -> SplitRecord:
        """Validate a split and build its record without applying it."""
        if not actor_id:
            raise IdentityDecisionError("a split must be attributed to an actor")
        if not any(m.id == merge_id for m in self._merges):
            raise UnknownNodeError(f"unknown merge {merge_id}")
        return SplitRecord(merge_id=merge_id, reason=reason, recorded_at=now, actor_id=actor_id)

    def apply_split(self, record: SplitRecord) -> SplitRecord:
        self._splits.append(record)
        return record

    def restore(
        self,
        *,
        merges: Sequence[MergeRecord] = (),
        splits: Sequence[SplitRecord] = (),
        review_items: Sequence[Resolution] = (),
        mentions: Sequence[EntityMention] = (),
        resolutions: Sequence[Resolution] = (),
    ) -> None:
        """Reconstruct recorded decisions from storage.

        An explicit seam rather than the persistence layer reaching into
        private state. It appends only - it cannot invent an entity, and it
        cannot rewrite a decision - so a reconstructed registry answers exactly
        as the one that was stored.
        """
        for merge in merges:
            if merge.left not in self._entities or merge.right not in self._entities:
                raise UnknownNodeError(
                    f"merge {merge.id} references an entity that was not restored"
                )
        self._merges.extend(merges)
        known_merges = {m.id for m in self._merges}
        for split in splits:
            if split.merge_id not in known_merges:
                raise UnknownNodeError(
                    f"split {split.id} references unknown merge {split.merge_id}"
                )
        self._splits.extend(splits)
        self._review_queue.extend(review_items)

        for mention in mentions:
            self._mentions.setdefault(mention.id, mention)
        for resolution in resolutions:
            # Reconstruction must not be able to install state the registry
            # would never have produced. A resolution pointing at a mention or
            # an entity that was not restored is corrupt storage, not a variant.
            if resolution.mention.id not in self._mentions:
                raise UnknownNodeError(
                    f"resolution {resolution.id} references unrestored mention "
                    f"{resolution.mention.id}"
                )
            if resolution.entity_id is not None and resolution.entity_id not in self._entities:
                raise UnknownNodeError(
                    f"resolution {resolution.id} references unrestored entity "
                    f"{resolution.entity_id}"
                )
            self._resolutions.append(resolution)

    # -------------------------------------------------------------- helpers

    def _record(self, resolution: Resolution) -> Resolution:
        """Append a mention and its outcome to the audit log.

        Every branch of ``resolve`` goes through here, which is the whole point:
        the confident decisions nobody reviews are the ones most in need of a
        record.
        """
        self._mentions.setdefault(resolution.mention.id, resolution.mention)
        self._resolutions.append(resolution)
        return resolution

    def _entity_from_mention(self, mention: EntityMention, now: datetime) -> Entity:
        """Build the entity a mention would create. Registers nothing."""
        return Entity(
            display_name=mention.name,
            kind=mention.kind,
            date_of_birth=mention.date_of_birth,
            external_refs=(
                frozenset({mention.external_ref.key()})
                if mention.external_ref is not None
                else frozenset()
            ),
            known_names=frozenset({mention.name}),
            created_at=now,
        )

    def _create_from_mention(self, mention: EntityMention, now: datetime) -> Entity:
        return self.add_entity(self._entity_from_mention(mention, now))

    def _absorbed(
        self, entity: Entity, mention: EntityMention
    ) -> tuple[Entity, tuple[str, ...], tuple[str, ...]]:
        """What absorbing this mention would produce, and what it would learn.

        Attributes are only ever *added*. A mention never overwrites a date of
        birth or a display name, because a later payload is not more true than
        an earlier one and silent overwrites make history unreconstructable.

        Returns the updated entity plus the names and references that are new,
        so a caller can store the observations without diffing two frozensets.
        """
        ref = mention.external_ref.key() if mention.external_ref is not None else None
        updated = Entity(
            display_name=entity.display_name,
            kind=entity.kind,
            id=entity.id,
            date_of_birth=entity.date_of_birth or mention.date_of_birth,
            external_refs=entity.external_refs
            | (
                frozenset({mention.external_ref.key()})
                if mention.external_ref is not None
                else frozenset()
            ),
            known_names=entity.known_names | {mention.name},
            created_at=entity.created_at,
        )
        learned_names = () if mention.name in entity.known_names else (mention.name,)
        learned_refs = () if ref is None or ref in entity.external_refs else (ref,)
        return updated, learned_names, learned_refs

    def _install_absorbed(
        self, updated: Entity, learned_names: tuple[str, ...], learned_refs: tuple[str, ...]
    ) -> None:
        self._entities[updated.id] = updated
        for name in learned_names:
            for key in names.blocking_keys(name):
                self._by_blocking_key[key].add(updated.id)
        for ref in learned_refs:
            self._by_external_ref[ref] = updated.id

    def _absorb_mention(self, entity: Entity, mention: EntityMention) -> None:
        updated, learned_names, learned_refs = self._absorbed(entity, mention)
        self._install_absorbed(updated, learned_names, learned_refs)

    def _drop_mention_from_review(self, mention_id: MentionId) -> None:
        """Remove one mention's review item, whatever entity it now points at."""
        self._review_queue = [r for r in self._review_queue if r.mention.id != mention_id]

    def _drop_from_review(self, left: EntityId, right: EntityId) -> None:
        self._review_queue = [
            r
            for r in self._review_queue
            if not (
                r.entity_id in (left, right)
                or left in r.review_candidates
                or right in r.review_candidates
            )
        ]


def new_registry_with(entities: list[Entity]) -> EntityRegistry:
    """Convenience constructor for fixtures and tests."""
    registry = EntityRegistry()
    for entity in entities:
        registry.add_entity(entity)
    return registry


__all__ = [
    "Entity",
    "EntityKind",
    "EntityRegistry",
    "new_registry_with",
]

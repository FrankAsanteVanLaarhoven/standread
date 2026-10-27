"""Persistence for entity resolution.

Insert-only throughout, matching the rest of the schema. Two consequences worth
stating because they look like limitations and are actually the point:

**Learned attributes accumulate rather than overwrite.** A date of birth that
arrives in a later payload is a new row, not an update. If two payloads
disagree, both rows survive and the earliest wins on load — so a disagreement
between providers stays visible instead of being resolved silently by whichever
arrived last.

**Worked review items are marked, not deleted.** How long an identity decision
sat unreviewed is an operational fact, and a queue that empties without trace
cannot be measured.
"""

from __future__ import annotations

from datetime import date

from sqlalchemy import insert, select
from sqlalchemy.engine import Connection

from nqfin.entities.matching import assess
from nqfin.entities.models import (
    Entity,
    EntityId,
    EntityKind,
    EntityMention,
    ExternalRef,
    MatchAssessment,
    MatchDecision,
    MatchReason,
    MentionId,
    MergeRecord,
    Resolution,
    ResolutionId,
    SplitRecord,
)
from nqfin.entities.registry import EntityRegistry
from nqfin.persistence.tables import (
    entities_table,
    entity_dates_of_birth_table,
    entity_external_refs_table,
    entity_mentions_table,
    entity_merges_table,
    entity_names_table,
    entity_resolutions_table,
    entity_review_items_table,
    entity_review_resolutions_table,
    entity_splits_table,
)


def _existing(conn: Connection, table: object, *columns: str) -> set[tuple[str, ...]]:
    cols = [table.c[name] for name in columns]  # type: ignore[attr-defined]
    return {tuple(str(v) for v in row) for row in conn.execute(select(*cols))}


def dump_registry(registry: EntityRegistry, conn: Connection) -> None:
    """Persist everything not already stored. Idempotent by primary key."""
    known_entities = {row[0] for row in conn.execute(select(entities_table.c.id))}
    new_entities = [e for e in registry.entities() if e.id not in known_entities]
    if new_entities:
        conn.execute(
            insert(entities_table),
            [
                {
                    "id": e.id,
                    "display_name": e.display_name,
                    "kind": e.kind.value,
                    "created_at": e.created_at,
                }
                for e in new_entities
            ],
        )

    stamp = min((e.created_at for e in registry.entities() if e.created_at), default=None)

    known_names = _existing(conn, entity_names_table, "entity_id", "name")
    name_rows = [
        {"entity_id": e.id, "name": name, "recorded_at": e.created_at or stamp}
        for e in registry.entities()
        for name in sorted(e.known_names)
        if (e.id, name) not in known_names
    ]
    if name_rows:
        conn.execute(insert(entity_names_table), name_rows)

    known_refs = _existing(conn, entity_external_refs_table, "entity_id", "external_ref")
    ref_rows = [
        {"entity_id": e.id, "external_ref": ref, "recorded_at": e.created_at or stamp}
        for e in registry.entities()
        for ref in sorted(e.external_refs)
        if (e.id, ref) not in known_refs
    ]
    if ref_rows:
        conn.execute(insert(entity_external_refs_table), ref_rows)

    known_dobs = _existing(conn, entity_dates_of_birth_table, "entity_id", "date_of_birth")
    dob_rows = [
        {
            "entity_id": e.id,
            "date_of_birth": e.date_of_birth.isoformat(),
            "recorded_at": e.created_at or stamp,
        }
        for e in registry.entities()
        if e.date_of_birth is not None and (e.id, e.date_of_birth.isoformat()) not in known_dobs
    ]
    if dob_rows:
        conn.execute(insert(entity_dates_of_birth_table), dob_rows)

    known_merges = {row[0] for row in conn.execute(select(entity_merges_table.c.id))}
    merge_rows = [
        {
            "id": m.id,
            "left_entity_id": m.left,
            "right_entity_id": m.right,
            "decision": m.decision.value,
            "actor_id": m.actor_id,
            "recorded_at": m.recorded_at,
        }
        for m in registry.merges()
        if m.id not in known_merges
    ]
    if merge_rows:
        conn.execute(insert(entity_merges_table), merge_rows)

    known_splits = {row[0] for row in conn.execute(select(entity_splits_table.c.id))}
    split_rows = [
        {
            "id": s.id,
            "merge_id": s.merge_id,
            "reason": s.reason,
            "actor_id": s.actor_id,
            "recorded_at": s.recorded_at,
        }
        for s in registry.splits()
        if s.id not in known_splits
    ]
    if split_rows:
        conn.execute(insert(entity_splits_table), split_rows)

    _dump_mentions_and_resolutions(registry, conn, stamp)
    _dump_review_queue(registry, conn, stamp)


def _dump_mentions_and_resolutions(
    registry: EntityRegistry, conn: Connection, stamp: object
) -> None:
    """Persist the full audit chain: every mention, every decision.

    Not only the review queue. An auto-merge is an identity decision no human
    saw, and it is the one most in need of a record; a new-entity creation is
    the moment a footballer first exists in this system. Both were previously
    unwritten.
    """
    known_mentions = {row[0] for row in conn.execute(select(entity_mentions_table.c.id))}
    mention_rows = [
        {
            "id": m.id,
            "name": m.name,
            "kind": m.kind.value,
            "external_ref": m.external_ref.key() if m.external_ref is not None else None,
            "date_of_birth": m.date_of_birth.isoformat() if m.date_of_birth else None,
            "club_hint": m.club_hint,
            "nationality": m.nationality,
            "source_provider": m.source_provider,
            "observed_at": m.observed_at,
            "evidence_id": m.evidence_id,
            "recorded_at": m.observed_at or stamp,
        }
        for m in registry.mentions()
        if m.id not in known_mentions
    ]
    if mention_rows:
        conn.execute(insert(entity_mentions_table), mention_rows)

    known_resolutions = {row[0] for row in conn.execute(select(entity_resolutions_table.c.id))}
    # Superseding resolutions must land after the ones they supersede, or the
    # self-referential key has nothing to point at.
    ordered = sorted(
        (r for r in registry.resolutions() if r.id not in known_resolutions),
        key=lambda r: (r.supersedes is not None, r.recorded_at or stamp, r.id),
    )
    resolution_rows = [
        {
            "id": r.id,
            "mention_id": r.mention.id,
            "decision": r.decision.value,
            "selected_entity_id": r.entity_id,
            "created_new_entity": r.created_new_entity,
            "score": r.assessment.score if r.assessment else None,
            "reasons": list(r.assessment.explain()) if r.assessment else [],
            "candidate_entity_ids": list(r.review_candidates),
            "resolved_by": r.resolved_by,
            "decided_by_principal": r.decided_by_principal,
            "assessment_decision": r.assessment.decision.value if r.assessment else None,
            "resolver_version": r.resolver_version,
            "supersedes_resolution_id": r.supersedes,
            "recorded_at": r.recorded_at or stamp,
        }
        for r in ordered
    ]
    if resolution_rows:
        conn.execute(insert(entity_resolutions_table), resolution_rows)


def _dump_review_queue(registry: EntityRegistry, conn: Connection, stamp: object) -> None:
    queued = {r.entity_id: r for r in registry.review_queue() if r.entity_id}
    stored = {row[0] for row in conn.execute(select(entity_review_items_table.c.entity_id))}

    new_rows = [
        {
            "entity_id": entity_id,
            # Written so a restored item names the mention it is about. Without
            # it the restored item carries a fresh `MentionId`, and the only
            # thing that clears the queue — `re_resolve`, which matches by
            # mention id — can never match it again.
            "mention_id": resolution.mention.id,
            "mention_name": resolution.mention.name,
            "mention_kind": resolution.mention.kind.value,
            "decision": resolution.decision.value,
            "score": resolution.assessment.score if resolution.assessment else None,
            "reasons": list(resolution.assessment.explain()) if resolution.assessment else [],
            "candidates": list(resolution.review_candidates),
            "recorded_at": registry.entity(entity_id).created_at or stamp,
        }
        for entity_id, resolution in queued.items()
        if entity_id not in stored
    ]
    if new_rows:
        conn.execute(insert(entity_review_items_table), new_rows)

    # Anything previously queued and no longer queued has been worked. Marked,
    # never deleted: the queue's own history is operational evidence.
    resolved = {row[0] for row in conn.execute(select(entity_review_resolutions_table.c.entity_id))}
    newly_resolved = [
        {"entity_id": entity_id, "resolved_at": stamp}
        for entity_id in sorted(stored - set(queued) - resolved)
    ]
    if newly_resolved and stamp is not None:
        conn.execute(insert(entity_review_resolutions_table), newly_resolved)


def load_registry(conn: Connection) -> EntityRegistry:
    """Rebuild a registry from storage."""
    names_by_entity: dict[str, set[str]] = {}
    for row in conn.execute(select(entity_names_table)).mappings():
        names_by_entity.setdefault(row["entity_id"], set()).add(row["name"])

    refs_by_entity: dict[str, set[str]] = {}
    for row in conn.execute(select(entity_external_refs_table)).mappings():
        refs_by_entity.setdefault(row["entity_id"], set()).add(row["external_ref"])

    # Earliest observation wins. A later disagreeing payload does not overwrite
    # what we recorded first; the conflicting row simply stays on record.
    dob_by_entity: dict[str, tuple[object, str]] = {}
    for row in conn.execute(
        select(entity_dates_of_birth_table).order_by(entity_dates_of_birth_table.c.recorded_at)
    ).mappings():
        dob_by_entity.setdefault(row["entity_id"], (row["recorded_at"], row["date_of_birth"]))

    registry = EntityRegistry()
    for row in conn.execute(select(entities_table)).mappings():
        entity_id = row["id"]
        stored_dob = dob_by_entity.get(entity_id)
        registry.add_entity(
            Entity(
                id=EntityId(entity_id),
                display_name=row["display_name"],
                kind=EntityKind(row["kind"]),
                date_of_birth=date.fromisoformat(stored_dob[1]) if stored_dob else None,
                external_refs=frozenset(refs_by_entity.get(entity_id, set())),
                known_names=frozenset(names_by_entity.get(entity_id, set())),
                created_at=row["created_at"],
            )
        )

    merges = [
        MergeRecord(
            id=row["id"],
            left=EntityId(row["left_entity_id"]),
            right=EntityId(row["right_entity_id"]),
            decision=MatchDecision(row["decision"]),
            actor_id=row["actor_id"],
            recorded_at=row["recorded_at"],
        )
        for row in conn.execute(
            select(entity_merges_table).order_by(entity_merges_table.c.recorded_at)
        ).mappings()
    ]
    splits = [
        SplitRecord(
            id=row["id"],
            merge_id=row["merge_id"],
            reason=row["reason"],
            actor_id=row["actor_id"],
            recorded_at=row["recorded_at"],
        )
        for row in conn.execute(
            select(entity_splits_table).order_by(entity_splits_table.c.recorded_at)
        ).mappings()
    ]

    stored_mentions = {
        MentionId(row["id"]): EntityMention(
            id=MentionId(row["id"]),
            name=row["name"],
            kind=EntityKind(row["kind"]),
            external_ref=_split_ref(row["external_ref"]),
            date_of_birth=date.fromisoformat(row["date_of_birth"])
            if row["date_of_birth"]
            else None,
            club_hint=row["club_hint"],
            nationality=row["nationality"],
            source_provider=row["source_provider"],
            observed_at=row["observed_at"],
            evidence_id=row["evidence_id"],
        )
        for row in conn.execute(
            select(entity_mentions_table).order_by(entity_mentions_table.c.recorded_at)
        ).mappings()
    }

    resolved = {row[0] for row in conn.execute(select(entity_review_resolutions_table.c.entity_id))}
    review_items = [
        Resolution(
            # The mention this item is actually about, so that clearing the
            # queue by mention id still works after a restart. A row written
            # before `mention_id` existed falls back to a reconstruction from
            # the name and kind — which carries a fresh id, and therefore still
            # cannot be cleared by `re_resolve`. That is a property of the old
            # rows rather than of this code, and it is why the column is
            # nullable rather than backfilled with a guess: inventing a mention
            # id for a historical item would attach a review decision to
            # whichever mention happened to match by name.
            mention=stored_mentions.get(MentionId(row["mention_id"] or ""))
            or EntityMention(name=row["mention_name"], kind=EntityKind(row["mention_kind"])),
            entity_id=EntityId(row["entity_id"]),
            decision=MatchDecision(row["decision"]),
            assessment=MatchAssessment(
                decision=MatchDecision(row["decision"]),
                score=row["score"] or 0.0,
                reasons=tuple(
                    MatchReason(name="stored", detail=detail) for detail in (row["reasons"] or [])
                ),
            ),
            created_new_entity=True,
            review_candidates=tuple(EntityId(c) for c in (row["candidates"] or [])),
        )
        for row in conn.execute(select(entity_review_items_table)).mappings()
        if row["entity_id"] not in resolved
    ]

    resolutions = [
        Resolution(
            id=ResolutionId(row["id"]),
            mention=stored_mentions[MentionId(row["mention_id"])],
            entity_id=EntityId(row["selected_entity_id"]) if row["selected_entity_id"] else None,
            decision=MatchDecision(row["decision"]),
            # No assessment unless one was recorded. The verdict is never
            # inferred from `decision`.
            #
            # Those are different facts: `decision` is what resolving the
            # mention concluded, and `assessment_decision` is the verdict on one
            # candidate. A `no_match` resolution can sit on a `veto` assessment
            # — that pairing is the whole reason the column was added — so
            # substituting one for the other reports a candidate that was
            # actively contradicted as one that merely failed to match.
            #
            # The substitution was also load-bearing in the wrong direction.
            # Until the API writer was fixed, every row it wrote left this
            # column NULL, so the fallback fired on *all* production data and
            # turned "unrecorded" into a positive verdict everywhere. A
            # reconstruction that cannot say "we do not know" will always
            # eventually say something false.
            #
            # A pre-migration row keeps its score and reasons in storage and
            # still reconstructs as None here, deliberately: the reasons alone
            # do not determine which verdict produced them. The two cases stay
            # separable at the storage tier — a legacy row has NULL alongside a
            # non-null score, a genuinely unassessed one has NULL in both — so
            # nothing is lost that a later migration could not recover.
            assessment=MatchAssessment(
                decision=MatchDecision(row["assessment_decision"]),
                score=row["score"] or 0.0,
                reasons=tuple(
                    MatchReason(name="stored", detail=detail) for detail in (row["reasons"] or [])
                ),
            )
            if row["assessment_decision"]
            else None,
            created_new_entity=bool(row["created_new_entity"]),
            review_candidates=tuple(EntityId(c) for c in (row["candidate_entity_ids"] or [])),
            resolved_by=row["resolved_by"],
            decided_by_principal=row["decided_by_principal"],
            resolver_version=row["resolver_version"],
            supersedes=ResolutionId(row["supersedes_resolution_id"])
            if row["supersedes_resolution_id"]
            else None,
            recorded_at=row["recorded_at"],
        )
        for row in conn.execute(
            select(entity_resolutions_table).order_by(
                entity_resolutions_table.c.recorded_at, entity_resolutions_table.c.id
            )
        ).mappings()
    ]

    registry.restore(
        merges=merges,
        splits=splits,
        review_items=review_items,
        mentions=tuple(stored_mentions.values()),
        resolutions=resolutions,
    )
    return registry


def _split_ref(stored: str | None) -> ExternalRef | None:
    """Rebuild a provider reference from its stored ``provider:id`` key.

    Split on the first colon only: provider identifiers contain colons often
    enough that splitting greedily would silently corrupt them, and a corrupted
    external ref is the one identifier strong enough to merge two people on.
    """
    if not stored:
        return None
    provider, separator, external_id = stored.partition(":")
    if not separator:
        return None
    return ExternalRef(provider=provider, external_id=external_id)


def rebuild_assessment(mention: EntityMention, entity: Entity) -> MatchAssessment:
    """Recompute an assessment rather than trusting a stored one.

    Stored reasons are a record of what the system said at the time. When a
    reviewer is about to act on a queued item, the assessment should be
    recomputed, because the policy or the entity may have changed since it was
    queued.
    """
    return assess(mention, entity)

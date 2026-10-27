"""Entity resolution endpoints.

Resolving a mention is an ingestion-level act. Merging or splitting identities
is editorial: it decides which real person a published claim is about, and
getting it wrong attributes one footballer's transfer to another.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.engine import Connection

from nqfin.api.deps import AppState, get_state
from nqfin.api.persistence import audit_event, commit_and_apply
from nqfin.api.schemas import (
    EntityOut,
    MentionIn,
    MergeOut,
    MergeRequest,
    ResolutionOut,
    ReviewItemOut,
    SplitOut,
    SplitRequest,
    UnresolvedMentionOut,
)
from nqfin.auth.dependencies import requires
from nqfin.auth.policy import Operation
from nqfin.auth.principal import Principal
from nqfin.domain.ids import MentionId
from nqfin.entities.models import (
    Entity,
    EntityId,
    EntityMention,
    ExternalRef,
    MergeRecord,
    Resolution,
)
from nqfin.entities.registry import ResolutionPlan
from nqfin.persistence.repositories import (
    append_entity,
    append_entity_observations,
    append_mention,
    append_merge,
    append_resolution,
    append_review_item,
    append_split,
    complete_review_items,
)

router = APIRouter()

StateDep = Annotated[AppState, Depends(get_state)]
ReadDep = Annotated[Principal, Depends(requires(Operation.READ))]
EditorDep = Annotated[Principal, Depends(requires(Operation.MERGE_ENTITIES))]


def _entity_out(state: AppState, entity: Entity) -> EntityOut:
    return EntityOut(
        id=entity.id,
        canonical_id=state.entities.canonical_id(entity.id),
        display_name=entity.display_name,
        kind=entity.kind,
        date_of_birth=entity.date_of_birth,
        known_names=tuple(sorted(entity.known_names)),
        external_refs=tuple(sorted(entity.external_refs)),
    )


def _write_resolution(
    conn: Connection,
    plan: ResolutionPlan,
    *,
    at: datetime,
    mention: EntityMention | None,
) -> None:
    """The rows one identity decision creates, in foreign-key order.

    The mention first when it is new, then the entity the decision created or
    the observations it added to an existing one, then the resolution itself —
    which references both.
    """
    if mention is not None:
        append_mention(conn, mention, at=at)
    if plan.new_entity is not None:
        append_entity(conn, plan.new_entity, at=at)
    if plan.absorbed_entity is not None:
        append_entity_observations(
            conn,
            entity=plan.absorbed_entity,
            names=plan.learned_names,
            external_refs=plan.learned_refs,
            at=at,
        )
    append_resolution(conn, plan.resolution, at=at)
    # The queue is durable work state, not a cache. Written here rather than
    # left in memory, because the only other writer is `dump_registry` and no
    # request reaches it — so before this, a mention the matcher flagged as
    # ambiguous vanished at the next restart and the portal reported an empty
    # queue over unresolved identities.
    if plan.queue_review:
        append_review_item(
            conn,
            plan.resolution,
            entity_created_at=plan.new_entity.created_at if plan.new_entity else None,
            at=at,
        )


def _write_merge(
    conn: Connection, record: MergeRecord, *, settled: Sequence[str], at: datetime
) -> None:
    """The rows one merge creates.

    A merge settles whatever queue items named either side, so the completion
    has to be durable too. Persisting the queue's creation alone would
    resurrect every worked item on the next restart — the same defect from the
    other end.
    """
    append_merge(conn, record)
    complete_review_items(conn, settled, at=at)


def _queued_for(state: AppState, record: MergeRecord) -> list[str]:
    """Queue items this merge settles."""
    sides = {record.left, record.right}
    return [
        item.entity_id
        for item in state.entities.review_queue()
        if item.entity_id is not None
        and (item.entity_id in sides or sides & set(item.review_candidates))
    ]


def _resolution_out(resolution: Resolution) -> ResolutionOut:
    assessment = resolution.assessment
    return ResolutionOut(
        entity_id=resolution.entity_id,
        decision=resolution.decision,
        created_new_entity=resolution.created_new_entity,
        review_candidates=resolution.review_candidates,
        score=assessment.score if assessment else None,
        reasons=assessment.explain() if assessment else (),
    )


@router.post("/entities/resolve", response_model=ResolutionOut, status_code=status.HTTP_201_CREATED)
def resolve_mention(
    request: Request,
    payload: MentionIn,
    state: StateDep,
    principal: Annotated[Principal, Depends(requires(Operation.RESOLVE_ENTITY))],
) -> ResolutionOut:
    """Resolve a mention to an entity.

    An unresolved mention creates a **new** entity rather than guessing. Two
    entities that turn out to be one person can be merged later; one entity
    that turns out to be two people has already published a claim about the
    wrong footballer.
    """
    external_ref = (
        ExternalRef(payload.provider, payload.external_id)
        if payload.provider and payload.external_id
        else None
    )
    mention = EntityMention(
        name=payload.name,
        kind=payload.kind,
        external_ref=external_ref,
        date_of_birth=payload.date_of_birth,
        club_hint=payload.club_hint,
        evidence_id=payload.evidence_id,
    )
    now = state.clock()
    plan = state.entities.plan_resolution(mention, now)
    commit_and_apply(
        state,
        operation=Operation.RESOLVE_ENTITY,
        rows=lambda conn: _write_resolution(conn, plan, at=now, mention=mention),
        apply=lambda: state.entities.apply_resolution(plan),
        event=audit_event(
            principal,
            Operation.RESOLVE_ENTITY,
            at=now,
            subject_id=plan.resolution.entity_id,
            detail=f"{plan.resolution.decision.value} for {payload.name!r}",
        ),
    )
    return _resolution_out(plan.resolution)


@router.post(
    "/entities/mentions/{mention_id}/resolution",
    response_model=ResolutionOut,
    status_code=status.HTTP_201_CREATED,
)
def adjudicate_mention(
    request: Request,
    mention_id: str,
    state: StateDep,
    principal: Annotated[
        Principal, Depends(requires(Operation.RESOLVE_ENTITY, subject_param="mention_id"))
    ],
) -> ResolutionOut:
    """Decide who an already-observed mention refers to.

    The counterpart to ingestion. `POST /v1/mentions` and `POST /v1/claims`
    record names and decide nothing; this is the separate act that reaches a
    conclusion, and it exists so that recording and deciding can be granted,
    audited and refused independently.

    Same matcher and same reluctance as resolving a fresh mention: an unmatched
    name creates a **new** entity rather than guessing, because two entities
    that turn out to be one person can be merged later, and one entity that
    turns out to be two has already published a claim about the wrong
    footballer.
    """
    now = state.clock()
    known = state.entities.mention(MentionId(mention_id))
    plan = state.entities.plan_resolution(known, now, actor_id=principal.actor_id)
    commit_and_apply(
        state,
        operation=Operation.RESOLVE_ENTITY,
        rows=lambda conn: _write_resolution(conn, plan, at=now, mention=None),
        apply=lambda: state.entities.apply_resolution(plan),
        event=audit_event(
            principal,
            Operation.RESOLVE_ENTITY,
            at=now,
            subject_id=plan.resolution.entity_id,
            detail=f"{plan.resolution.decision.value} for mention {mention_id}",
        ),
    )
    return _resolution_out(plan.resolution)


@router.get("/entities/mentions/unresolved", response_model=list[UnresolvedMentionOut])
def unresolved_mentions(state: StateDep, _principal: ReadDep) -> list[UnresolvedMentionOut]:
    """Mentions observed and never adjudicated.

    A different queue from the review list, and the difference is operational. A
    review item is a decision the matcher reached and flagged as uncertain;
    these are names nobody has looked at, which is where every structured
    ingestion starts. Merging the two would hide a growing backlog of untouched
    names inside a list of adjudicated near-misses.
    """
    return [
        UnresolvedMentionOut(
            mention_id=m.id,
            name=m.name,
            kind=m.kind,
            observed_at=m.observed_at,
            evidence_id=m.evidence_id,
            club_hint=m.club_hint,
        )
        for m in state.entities.unresolved_mentions()
    ]


@router.get("/entities/{entity_id}", response_model=EntityOut)
def get_entity(entity_id: str, state: StateDep, _principal: ReadDep) -> EntityOut:
    return _entity_out(state, state.entities.entity(EntityId(entity_id)))


@router.get("/entities/{entity_id}/aliases", response_model=list[str])
def get_aliases(entity_id: str, state: StateDep, _principal: ReadDep) -> list[str]:
    """Every entity id resolving to the same canonical entity."""
    return sorted(state.entities.aliases_of(EntityId(entity_id)))


@router.get("/entities/review/queue", response_model=list[ReviewItemOut])
def review_queue(state: StateDep, _principal: ReadDep) -> list[ReviewItemOut]:
    """Mentions a person still needs to decide on.

    A queue nobody works silently splits identities, so its depth is worth
    alerting on rather than only displaying.
    """
    return [
        ReviewItemOut(
            entity_id=item.entity_id,
            mention_name=item.mention.name,
            decision=item.decision,
            score=item.assessment.score if item.assessment else None,
            reasons=item.assessment.explain() if item.assessment else (),
            candidates=item.review_candidates,
        )
        for item in state.entities.review_queue()
    ]


@router.post("/entities/merge", response_model=MergeOut)
def merge_entities(
    request: Request,
    payload: MergeRequest,
    state: StateDep,
    principal: EditorDep,
) -> MergeOut:
    """Record that two entities are the same person.

    Attributed to the acting editor, and reversible: the merge is a link, not a
    destructive rewrite.
    """
    now = state.clock()
    record = state.entities.plan_merge(
        EntityId(payload.left_entity_id),
        EntityId(payload.right_entity_id),
        now,
        actor_id=principal.actor_id,
    )
    # Read before the merge is applied. `apply_merge` drops these from the
    # in-memory queue, so asking afterwards returns nothing and the tombstones
    # are never written.
    settled = _queued_for(state, record)
    commit_and_apply(
        state,
        operation=Operation.MERGE_ENTITIES,
        rows=lambda conn: _write_merge(conn, record, settled=settled, at=now),
        apply=lambda: state.entities.apply_merge(record),
        event=audit_event(
            principal,
            Operation.MERGE_ENTITIES,
            at=now,
            subject_id=state.entities.canonical_id(EntityId(payload.left_entity_id)),
            detail=f"merged {payload.left_entity_id} with {payload.right_entity_id}",
        ),
    )
    canonical = state.entities.canonical_id(EntityId(payload.left_entity_id))
    return MergeOut(
        merge_id=record.id,
        canonical_entity_id=canonical,
        aliases=tuple(sorted(state.entities.aliases_of(canonical))),
    )


@router.post("/entities/split", response_model=SplitOut)
def split_entities(
    request: Request,
    payload: SplitRequest,
    state: StateDep,
    principal: EditorDep,
) -> SplitOut:
    """Reverse a merge.

    The merge stays in the log; this records that it should no longer apply.
    The history of the mistake survives, which matters when the mistake was
    published.
    """
    now = state.clock()
    record = state.entities.plan_split(
        payload.merge_id, payload.reason, now, actor_id=principal.actor_id
    )
    commit_and_apply(
        state,
        operation=Operation.MERGE_ENTITIES,
        rows=lambda conn: append_split(conn, record),
        apply=lambda: state.entities.apply_split(record),
        event=audit_event(
            principal,
            Operation.MERGE_ENTITIES,
            at=now,
            subject_id=payload.merge_id,
            detail=f"split: {payload.reason}",
        ),
    )
    return SplitOut(split_id=record.id, merge_id=record.merge_id, reason=record.reason)

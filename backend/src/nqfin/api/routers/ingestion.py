"""The Football Intelligence Ingestion API.

The first supported write path for proposition-bearing claims. Tagged
separately from the read API because they are different products with different
risks: the read API cannot damage the graph, and this one is the only way
anything enters it as structured relationship data.

**Ingestion records what a source said. It never decides who they meant.** A
mention created here is durable, immutable and *unadjudicated*: it has no
resolution in force, so a proposition naming it projects nothing until a person
decides. That is the fail-closed default of ADR-0010, and it is why an adapter
can file a report about "Rodrigo" all day without ever asserting which Rodrigo.

**Nothing here confirms anything.** Every claim starts at the initial status and
reaches ``CONFIRMED_FACT`` only through the governed transition path, which
requires documentary evidence and editorial authority. A write route that could
create a confirmed fact would route the single most consequential act in the
system around the machine built to gate it.

**Nothing here projects.** Projections are built explicitly, and the response
says which gate the claim is behind rather than implying a relationship exists.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import Engine
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from nqfin.api.deps import AppState, get_state
from nqfin.api.idempotency import fingerprint, key_digest
from nqfin.api.writes import (
    INITIAL_STATUS,
    IngestionPlan,
    IngestionRejectedError,
    ProjectionState,
    plan_claim,
    state_for_new_claim,
)
from nqfin.auth.audit import AuditLog, AuditOutcome
from nqfin.auth.dependencies import requires
from nqfin.auth.policy import Operation
from nqfin.auth.principal import Principal
from nqfin.domain.enums import RelationshipType, Stance, TruthStatus
from nqfin.domain.errors import RelationshipIngestionRefusedError
from nqfin.domain.ids import EvidenceId, MentionId
from nqfin.domain.models import Proposition
from nqfin.entities.models import EntityKind, EntityMention, ExternalRef
from nqfin.persistence.legacy_subjects import SubjectClass, classify
from nqfin.persistence.unit_of_work import (
    AppliedWrite,
    IdempotencyRecord,
    WriteRecord,
    commit_write,
    read_idempotency,
)
from nqfin.relationships.projection import build_relationship_projection

router = APIRouter(prefix="/v1", tags=["Football Intelligence Ingestion API"])

StateDep = Annotated[AppState, Depends(get_state)]
IngestDep = Annotated[Principal, Depends(requires(Operation.INGEST_STRUCTURED_CLAIM))]
ObserveDep = Annotated[Principal, Depends(requires(Operation.OBSERVE_MENTION))]

#: How long a stored response stays replayable.
#:
#: A published contract, not a tuning knob: a client retrying inside this window
#: gets its original answer, and one retrying outside it writes again. Long
#: enough to cover a feed adapter's backoff and an operator's manual replay;
#: short enough that the table grows with recent traffic rather than with all of
#: it. It is the only table in the schema whose size tracks request volume rather
#: than what is known, which is why it is the only one that expires.
IDEMPOTENCY_RETENTION = timedelta(hours=48)

IdempotencyKeyDep = Annotated[
    str | None,
    Header(
        alias="Idempotency-Key",
        max_length=200,
        description=(
            "Client-generated. Repeating a request with the same key returns the original "
            "result; reusing one with a different body is refused."
        ),
    ),
]


class ErrorCode:
    """Stable machine-readable failures for the ingestion surface."""

    INVALID_PROPOSITION = "INVALID_PROPOSITION"
    INVALID_MENTION = "INVALID_MENTION"
    BLOCKED_RELATIONSHIP_TYPE = "BLOCKED_RELATIONSHIP_TYPE"
    UNKNOWN_EVIDENCE = "UNKNOWN_EVIDENCE"
    IDEMPOTENCY_CONFLICT = "IDEMPOTENCY_CONFLICT"
    WRITE_NOT_AUTHORIZED = "WRITE_NOT_AUTHORIZED"
    TRANSACTION_ROLLED_BACK = "TRANSACTION_ROLLED_BACK"
    STATUS_NOT_INGESTIBLE = "STATUS_NOT_INGESTIBLE"
    PERSISTENCE_UNAVAILABLE = "PERSISTENCE_UNAVAILABLE"


def _fail(code: str, http_status: int, detail: str) -> HTTPException:
    return HTTPException(status_code=http_status, detail={"code": code, "detail": detail})


# --------------------------------------------------------------- request models


def _clean_name(value: str) -> str:
    """Reject names that are blank or made only of control characters.

    A name is the only identifier most sources supply and the only thing a
    reviewer has to work with. An entry of ``"\\u0000\\u0007"`` is not a hard
    identity problem, it is a corrupt payload, and admitting it puts an
    unadjudicatable row in a human's queue forever.
    """
    stripped = "".join(ch for ch in value if ch.isprintable()).strip()
    if not stripped:
        raise ValueError("a mention name must contain printable characters")
    return stripped


class NewMentionIn(BaseModel):
    """A name a source used, to be recorded without being identified."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=200)
    kind: EntityKind
    provider: str | None = Field(default=None, max_length=100)
    external_id: str | None = Field(default=None, max_length=200)
    date_of_birth: date | None = None
    club_hint: str | None = Field(default=None, max_length=200)
    nationality: str | None = Field(default=None, max_length=100)
    evidence_id: str | None = None
    """The artefact this name was read from. What makes a later resolution
    auditable back to the thing that produced it."""

    source_provider: str | None = Field(default=None, max_length=100)

    _check_name = field_validator("name")(classmethod(lambda cls, v: _clean_name(v)))

    def to_mention(self, observed_at: datetime) -> EntityMention:
        return EntityMention(
            name=self.name,
            kind=self.kind,
            external_ref=(
                ExternalRef(self.provider, self.external_id)
                if self.provider and self.external_id
                else None
            ),
            date_of_birth=self.date_of_birth,
            club_hint=self.club_hint,
            nationality=self.nationality,
            observed_at=observed_at,
            evidence_id=self.evidence_id,
            source_provider=self.source_provider,
        )


class ExistingMentionIn(BaseModel):
    """A mention already observed, named by its durable id."""

    model_config = ConfigDict(extra="forbid")

    mention_id: str = Field(min_length=1, max_length=64)

    @field_validator("mention_id")
    @classmethod
    def _must_be_a_mention(cls, value: str) -> str:
        """An entity id or a principal id here is a category error, not a typo.

        At the transport boundary every identifier is a string and the type
        system cannot help. An entity id would mean the caller had already
        decided which real person the relationship concerns (ADR-0010); a
        principal id would name a service account as a party to a football
        relationship.
        """
        classification = classify(value, frozenset())
        if classification.subject_class in {
            SubjectClass.VALID_ENTITY_ID,
            SubjectClass.DANGLING_ENTITY_REF,
        }:
            raise ValueError(
                "a proposition endpoint is a mention id, not an entity id; which entity a "
                "mention refers to is an editorial decision (ADR-0010)"
            )
        if classification.subject_class is SubjectClass.VALID_PRINCIPAL_ID:
            raise ValueError("a proposition endpoint is a mention id, not a security principal")
        return value


#: Either shape is accepted at each end. The high-level form spares an adapter
#: from needing ids it has no way to obtain; the low-level form lets a caller
#: reuse a mention it already filed, so two reports about the same name are two
#: claims about one mention rather than two mentions nobody can join.
Endpoint = NewMentionIn | ExistingMentionIn


class PropositionIngestIn(BaseModel):
    """The structured relationship a claim asserts. At most one, always."""

    model_config = ConfigDict(extra="forbid")

    subject: Endpoint
    predicate: RelationshipType
    object: Endpoint
    valid_from: datetime | None = None
    valid_to: datetime | None = None


class ClaimIngestIn(BaseModel):
    """One claim, zero or one proposition, zero or more new mentions.

    ``extra="forbid"`` is load-bearing: a payload carrying ``propositions``
    is rejected outright rather than having its second entry silently dropped.
    Two propositions on one claim would be evidential piggybacking — one status
    covering two facts, so documentary evidence of a transfer would confirm the
    shirt number nobody documented (ADR-0019).
    """

    model_config = ConfigDict(extra="forbid")

    statement: str = Field(min_length=1, max_length=2000)
    status: TruthStatus | None = Field(
        default=None,
        description=(
            "Optional, and only the initial status is accepted. Ingestion cannot confirm; "
            "confirmation is a separate governed act requiring documentary evidence."
        ),
    )
    proposition: PropositionIngestIn | None = None
    evidence_ids: tuple[str, ...] = ()
    stance: Stance = Stance.SUPPORTS


# Built at import rather than on first request. `Endpoint` is a union resolved
# from a string annotation, so its schema is constructed lazily — and two
# concurrent first requests race to build it, which surfaces as an
# `AttributeError: __pydantic_core_schema__` from inside a worker thread. A
# validation layer that can fail on the first two simultaneous requests of a
# process's life is a validation layer that fails during a deploy.
PropositionIngestIn.model_rebuild()


class MentionIngestIn(BaseModel):
    """Mentions to record with no claim attached."""

    model_config = ConfigDict(extra="forbid")

    mentions: tuple[NewMentionIn, ...] = Field(min_length=1, max_length=100)


# -------------------------------------------------------------- response models


ClaimIngestIn.model_rebuild()
MentionIngestIn.model_rebuild()


class MentionOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mention_id: str
    name: str
    kind: EntityKind
    observed_at: datetime | None
    evidence_id: str | None
    resolution_status: str = Field(
        description="Always 'unadjudicated' from this route. Ingestion decides no identity."
    )


class MentionsOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mentions: tuple[MentionOut, ...]


class IngestCoverageOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    structured_proposition: bool
    legacy_subjects_written: bool = Field(
        description=(
            "Always false. `subject_actor_ids` is deprecated and its migration is blocked "
            "on a production census; no new write populates it."
        )
    )


class ClaimIngestOut(BaseModel):
    """What was written, and how far it is from being a relationship."""

    model_config = ConfigDict(extra="forbid")

    claim_id: str
    status: TruthStatus
    mention_ids: tuple[str, ...]
    subject_mention_id: str | None
    object_mention_id: str | None
    proposition_created: bool
    projection_state: ProjectionState
    coverage: IngestCoverageOut
    notes: tuple[str, ...]


def _out(
    plan: IngestionPlan, projection: ProjectionState, status_value: TruthStatus
) -> ClaimIngestOut:
    notes = [
        "no relationship is asserted by this response; projections are built explicitly",
    ]
    if projection is ProjectionState.BLOCKED_PENDING_IDENTITY_RESOLUTION:
        notes.append(
            "at least one endpoint mention is unadjudicated; ingestion does not decide identity"
        )
    if projection is ProjectionState.BLOCKED_PENDING_CONFIRMATION:
        notes.append(
            "identity is settled; the claim has not reached the confirmation gate, which "
            "requires documentary evidence and editorial authority"
        )
    proposition = plan.proposition
    return ClaimIngestOut(
        claim_id=plan.claim.id,
        status=status_value,
        mention_ids=tuple(m.id for m in plan.mentions),
        subject_mention_id=proposition.subject_mention_id if proposition else None,
        object_mention_id=proposition.object_mention_id if proposition else None,
        proposition_created=proposition is not None,
        projection_state=projection,
        coverage=IngestCoverageOut(
            structured_proposition=proposition is not None,
            legacy_subjects_written=False,
        ),
        notes=tuple(notes),
    )


# --------------------------------------------------------------------- routes


def _engine(state: AppState) -> Engine:
    """The durable store, or a refusal.

    Structured writes fail closed when no store is configured. Falling back to
    memory would return the same 201 as a working deployment and lose the day's
    filings on the next restart, which is the failure this milestone exists to
    end.
    """
    if state.engine is None:
        raise _fail(
            ErrorCode.PERSISTENCE_UNAVAILABLE,
            503,
            "no durable store is configured; this deployment cannot accept writes it "
            "would not survive a restart",
        )
    return state.engine


def _replay(
    state: AppState, principal: Principal, key: str | None, payload: Any
) -> tuple[str, str, Any | None]:
    """The outcome a previous request stored under this key, from any process.

    Read from the database rather than from a per-process dictionary. The
    dictionary protected one worker against its own retries and nothing else:
    two workers behind a load balancer received the same retried request and
    both wrote it, which is the case a feed adapter actually produces.
    """
    if key is None:
        return "", "", None
    digest = fingerprint(payload)
    key_hash = key_digest(key)
    with _engine(state).connect() as conn:
        stored = read_idempotency(conn, principal_id=principal.actor_id, key_hash=key_hash)
    if stored is None:
        return digest, key_hash, None
    if stored.request_hash != digest:
        raise _fail(
            ErrorCode.IDEMPOTENCY_CONFLICT,
            409,
            "this idempotency key was used for a different request; reusing one across two "
            "payloads would either drop a claim or return another claim's identifiers",
        )
    return digest, key_hash, stored.response_body


def _endpoint_mention(
    state: AppState, endpoint: Endpoint, observed_at: datetime
) -> tuple[MentionId, EntityMention | None]:
    """Resolve an endpoint to a mention id, creating one only if it is new.

    Named for what it does: this is *identifier* resolution, not identity
    resolution. Nothing here decides which real person a mention refers to.
    """
    if isinstance(endpoint, ExistingMentionIn):
        return MentionId(endpoint.mention_id), None
    mention = endpoint.to_mention(observed_at)
    return mention.id, mention


@router.post("/mentions", response_model=MentionsOut, status_code=status.HTTP_201_CREATED)
def observe_mentions(
    request: Request,
    payload: MentionIngestIn,
    state: StateDep,
    principal: ObserveDep,
    idempotency_key: IdempotencyKeyDep = None,
) -> MentionsOut:
    """Record names a source used, deciding nothing about who they are.

    Returns durable ids so a later claim can reference them. The mentions are
    unadjudicated: they appear in the unresolved queue, they have no entity
    behind them, and any proposition naming them projects nothing until someone
    decides.
    """
    body = payload.model_dump(mode="json")
    digest, key_hash, replayed = _replay(state, principal, idempotency_key, body)
    if replayed is not None:
        return MentionsOut.model_validate(replayed)

    now = state.clock()
    mentions = tuple(m.to_mention(now) for m in payload.mentions)
    response = MentionsOut(
        mentions=tuple(
            MentionOut(
                mention_id=m.id,
                name=m.name,
                kind=m.kind,
                observed_at=m.observed_at,
                evidence_id=m.evidence_id,
                resolution_status="unadjudicated",
            )
            for m in mentions
        )
    )
    event = AuditLog.build(
        principal,
        Operation.OBSERVE_MENTION,
        AuditOutcome.PERMITTED,
        now,
        detail=_detail(idempotency_key, mentions=[m.id for m in mentions]),
    )
    _commit(
        state,
        WriteRecord(
            mentions=mentions,
            audit_events=(event,),
            idempotency=_idempotency(
                principal, idempotency_key, digest, key_hash, response, 201, None, now
            ),
        ),
        now,
    )
    state.audit.append(event)
    return response


@router.post("/claims", response_model=ClaimIngestOut, status_code=status.HTTP_201_CREATED)
def ingest_claim(
    request: Request,
    payload: ClaimIngestIn,
    state: StateDep,
    principal: IngestDep,
    idempotency_key: IdempotencyKeyDep = None,
) -> ClaimIngestOut:
    """Create a claim, optionally carrying one structured proposition.

    Endpoints may be described inline — the ordinary ingestion path, since an
    adapter has no way to obtain a mention id in advance — or named by an id a
    previous call returned. Either way the mentions are recorded and **not**
    resolved.

    Mentions, claim, proposition and assertions are one unit of work. A failure
    at any stage leaves no orphan mention and no unsupported claim.
    """
    body = payload.model_dump(mode="json")
    digest, key_hash, replayed = _replay(state, principal, idempotency_key, body)
    if replayed is not None:
        return ClaimIngestOut.model_validate(replayed)

    if payload.status is not None and payload.status is not INITIAL_STATUS:
        raise _fail(
            ErrorCode.STATUS_NOT_INGESTIBLE,
            422,
            f"ingestion creates claims at {INITIAL_STATUS.value}; reaching "
            f"{payload.status.value} is a separate governed act with its own evidence gate",
        )

    now = state.clock()
    new_mentions: list[EntityMention] = []
    proposition: Proposition | None = None

    if payload.proposition is not None:
        subject_id, subject_mention = _endpoint_mention(state, payload.proposition.subject, now)
        object_id, object_mention = _endpoint_mention(state, payload.proposition.object, now)
        new_mentions = [m for m in (subject_mention, object_mention) if m is not None]
        try:
            proposition = Proposition(
                subject_mention_id=subject_id,
                predicate=payload.proposition.predicate,
                object_mention_id=object_id,
                valid_from=payload.proposition.valid_from,
                valid_to=payload.proposition.valid_to,
            )
        except RelationshipIngestionRefusedError as error:
            raise _fail(ErrorCode.BLOCKED_RELATIONSHIP_TYPE, 422, str(error)) from error
        except ValueError as error:
            raise _fail(ErrorCode.INVALID_PROPOSITION, 422, str(error)) from error

    try:
        plan = plan_claim(
            state.graph,
            state.entities,
            statement=payload.statement,
            now=now,
            principal_id=principal.actor_id,
            mentions=new_mentions,
            proposition=proposition,
            evidence_ids=tuple(EvidenceId(e) for e in payload.evidence_ids),
            stance=payload.stance,
        )
    except IngestionRejectedError as error:
        raise _fail(error.code, 422, error.detail) from error

    projection = state_for_new_claim(state.entities, plan.claim)
    response = _out(plan, projection, INITIAL_STATUS)
    event = AuditLog.build(
        principal,
        Operation.INGEST_STRUCTURED_CLAIM,
        AuditOutcome.PERMITTED,
        now,
        subject_id=plan.claim.id,
        detail=_detail(
            idempotency_key,
            mentions=[m.id for m in plan.mentions],
            extra=f"projection={projection.value}",
        ),
    )
    _commit(
        state,
        WriteRecord(
            mentions=plan.mentions,
            claim=plan.claim,
            assertions=plan.assertions,
            audit_events=(event,),
            idempotency=_idempotency(
                principal,
                idempotency_key,
                digest,
                key_hash,
                response,
                201,
                plan.claim.id,
                now,
            ),
        ),
        now,
    )
    state.audit.append(event)
    return response


def _idempotency(
    principal: Principal,
    key: str | None,
    request_hash: str,
    key_hash: str,
    response: BaseModel,
    status_code: int,
    claim_id: str | None,
    now: datetime,
) -> IdempotencyRecord | None:
    if key is None:
        return None
    return IdempotencyRecord(
        principal_id=principal.actor_id,
        key_hash=key_hash,
        request_hash=request_hash,
        response_status=status_code,
        response_body=response.model_dump(mode="json"),
        claim_id=claim_id,
        created_at=now,
        expires_at=now + IDEMPOTENCY_RETENTION,
    )


def _commit(state: AppState, record: WriteRecord, now: datetime) -> None:
    """Write everything, then make it visible in memory.

    The transaction is the point of no return; the in-memory appends afterwards
    are ones whose preconditions were checked before it opened, so they cannot
    fail against a record that just committed.

    An integrity error is only reported as an idempotency conflict when this
    request actually carried a key. Without one, the constraint that fired was a
    foreign key or a duplicate id, and blaming idempotency would send a client
    to retry a request that will fail identically forever.
    """
    engine = _engine(state)
    try:
        with engine.begin() as conn:
            commit_write(conn, record, recorded_at=now)
    except IntegrityError as error:
        if record.idempotency is not None:
            raise _fail(
                ErrorCode.IDEMPOTENCY_CONFLICT,
                409,
                "a concurrent request committed first under this idempotency key; retry to "
                "receive its result",
            ) from error
        raise _fail(
            ErrorCode.TRANSACTION_ROLLED_BACK,
            500,
            "the write violated a storage constraint and did not commit; nothing was recorded",
        ) from error
    except SQLAlchemyError as error:
        raise _fail(
            ErrorCode.TRANSACTION_ROLLED_BACK,
            500,
            "the write did not commit and nothing was recorded; the request is safe to retry",
        ) from error
    AppliedWrite(graph=state.graph, registry=state.entities).apply(record)


def _detail(key: str | None, *, mentions: list[str], extra: str = "") -> str:
    """The audit detail line.

    The idempotency key is recorded as a **digest**. A client chooses that value
    and it can carry anything — an internal ticket reference, a subject's name —
    and the audit log is read by people investigating incidents rather than by
    the client that picked it.
    """
    parts = [f"mentions={','.join(mentions) or 'none'}"]
    if key is not None:
        parts.append(f"idempotency={key_digest(key)}")
    if extra:
        parts.append(extra)
    return " ".join(parts)


class ProjectionBuildOut(BaseModel):
    """What the rebuild produced, and when."""

    model_config = ConfigDict(extra="forbid")

    builder_version: str
    built_at: datetime
    content_hash: str
    edge_count: int
    notes: tuple[str, ...]


@router.post("/projections/rebuild", response_model=ProjectionBuildOut)
def rebuild_projection(
    request: Request,
    state: StateDep,
    principal: Annotated[Principal, Depends(requires(Operation.REBUILD_PROJECTION))],
) -> ProjectionBuildOut:
    """Recompute the relationship projection every read serves from.

    **Explicit, never implicit.** No read rebuilds, because a query that did
    would make its answer depend on resolution state and wall-clock decay at
    read time — two readers a second apart would get different edges and
    different confidence with nothing in either response explaining why. So the
    moment a projection changes is a deliberate, attributable act, and this is
    it.

    **Editorial, not routine.** A rebuild publishes every identity adjudication
    made since the last one. That is when a decision about which real person a
    claim concerns becomes a relationship other people read.

    Projections are disposable (ADR-0016): this recomputes from the graph and
    the resolutions in force, and discards the previous build rather than
    reconciling with it.
    """
    now = state.clock()
    build = build_relationship_projection(
        state.graph,
        resolutions=state.entities.canonical_by_mention(),
        now=now,
    )
    event = AuditLog.build(
        principal,
        Operation.REBUILD_PROJECTION,
        AuditOutcome.PERMITTED,
        now,
        detail=f"{len(build.edges)} edge(s) at {build.content_hash[:16]}",
    )
    # The projection itself is disposable and deliberately not stored here
    # (ADR-0016); what is durable is the record that somebody rebuilt it, and
    # when. That row is what explains why a published relationship appeared.
    _commit(state, WriteRecord(audit_events=(event,)), now)
    state.projection = build
    state.audit.append(event)
    return ProjectionBuildOut(
        builder_version=build.builder_version,
        built_at=build.built_at,
        content_hash=build.content_hash,
        edge_count=len(build.edges),
        notes=(
            "the previous build was discarded, not reconciled; projections are disposable",
            "confidence decays against the build clock, so two builds differ even when "
            "no claim changed",
        ),
    )


#: Every path this router publishes, for the read-only and write-boundary sweeps
#: to assert against. A new route absent from here fails the anti-vacuity check.
PUBLISHED_PATHS: tuple[str, ...] = (
    "/v1/mentions",
    "/v1/claims",
    "/v1/projections/rebuild",
)

__all__ = ["PUBLISHED_PATHS", "ErrorCode", "router"]

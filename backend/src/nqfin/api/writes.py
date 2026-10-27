"""Structured claim ingestion: plan it, then apply it, or leave nothing behind.

The first supported way to create a proposition-bearing claim over HTTP. Until
M6.2 there was none — a proposition's endpoints are mention ids (ADR-0019) and
no route returned one for a mention that resolved without review, so a real
deployment could authenticate, search, inspect and explain, and could not
populate the structured data those surfaces read.

**This lives in the API layer, not in ``nqfin/ingestion/``, and that is not an
accident.** Article IV forbids the ingestion package from naming a resolution
type at all, because an adapter that can reach a resolver can decide which real
person a claim is about. This module *does* hold a registry — it has to, to
record a mention — so it sits where holding one is already permitted, and is
constrained the other way instead: it may observe, and it may not resolve.
``tests/invariants/test_write_boundary.py`` asserts that structurally.

Two phases, and the split is the whole design.

**Plan** constructs every object and validates every precondition, touching no
state. Everything that can go wrong goes wrong here: a blocked predicate, an
entity id where a mention id belongs, an interval that ends before it starts,
evidence nobody holds. A plan that returns is a plan whose application has
nothing left to reject.

**Commit, then apply.** The plan is written to storage in one transaction and
only afterwards appended to the in-memory graph — see
:mod:`nqfin.persistence.unit_of_work`. M6.2 had this the other way round, which
meant a storage failure left records in memory that had to be unwound, which in
turn needed a removal primitive on an append-only store. Reversing the order
removed the need and the primitive with it: a failed transaction leaves memory
untouched because memory was never touched.

Nothing here projects a relationship, and nothing here says one exists. A
structured claim starts unresolved with unadjudicated endpoints, which is two
gates away from an edge. The response says which gate it is behind.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum, unique

from nqfin.domain.enums import Stance, TruthStatus
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import ClaimId, EvidenceId, PrincipalId
from nqfin.domain.models import Assertion, Claim, Proposition
from nqfin.entities.models import EntityMention
from nqfin.entities.registry import EntityRegistry
from nqfin.queries.relationships import ExclusionCode, claim_projection_exclusion

#: The status every ingested claim starts in. Named here so the route can refuse
#: a caller-supplied status rather than silently ignoring one: a client that
#: sent ``CONFIRMED_FACT`` and got a 201 would reasonably believe it had been
#: honoured, and confirmation is the single act this system is most exposed on.
INITIAL_STATUS = TruthStatus.UNRESOLVED


@unique
class ProjectionState(StrEnum):
    """Why the claim just written is, or is not, on its way to an edge.

    Returned so a client never has to infer it from an empty relationship
    query, and worded so that none of these reads as *the relationship exists*.
    """

    NO_PROPOSITION = "NO_PROPOSITION"
    """The normal case. Most claims are not relationship claims and project
    nothing, which is not a defect."""

    BLOCKED_PENDING_IDENTITY_RESOLUTION = "BLOCKED_PENDING_IDENTITY_RESOLUTION"
    """At least one endpoint mention has no resolution in force. A person
    decides; ingestion may not."""

    BLOCKED_PENDING_CONFIRMATION = "BLOCKED_PENDING_CONFIRMATION"
    """Identity is settled and the claim has not reached the confirmation gate.
    Confirmation requires documentary evidence and editorial authority."""

    BLOCKED_RELATIONSHIP_TYPE = "BLOCKED_RELATIONSHIP_TYPE"
    """The predicate has no ingestion path (ADR-0018). Unreachable from this
    module — the proposition cannot be constructed — and declared so the state
    machine is total rather than quietly partial."""

    PROJECTS_ON_NEXT_BUILD = "PROJECTS_ON_NEXT_BUILD"
    """Every gate is passed. Still not a claim that an edge exists: projections
    are built explicitly, and this says what the next build will find."""


#: Every exclusion the read layer can report, mapped to what ingestion tells a
#: client. Written literally and checked for totality against ``ExclusionCode``,
#: so a new exclusion cannot fall through to a default that reads as success.
_STATE_BY_EXCLUSION: dict[ExclusionCode, ProjectionState] = {
    ExclusionCode.NO_PROPOSITION: ProjectionState.NO_PROPOSITION,
    ExclusionCode.UNRESOLVED_SUBJECT_MENTION: (ProjectionState.BLOCKED_PENDING_IDENTITY_RESOLUTION),
    ExclusionCode.UNRESOLVED_OBJECT_MENTION: ProjectionState.BLOCKED_PENDING_IDENTITY_RESOLUTION,
    ExclusionCode.CLAIM_NOT_CONFIRMED: ProjectionState.BLOCKED_PENDING_CONFIRMATION,
    ExclusionCode.CLAIM_DISPUTED: ProjectionState.BLOCKED_PENDING_CONFIRMATION,
    ExclusionCode.CLAIM_SUPERSEDED: ProjectionState.BLOCKED_PENDING_CONFIRMATION,
    ExclusionCode.BLOCKED_RELATIONSHIP_TYPE: ProjectionState.BLOCKED_RELATIONSHIP_TYPE,
    ExclusionCode.OUTSIDE_VALIDITY_INTERVAL: ProjectionState.BLOCKED_PENDING_CONFIRMATION,
    ExclusionCode.UNVERIFIABLE_ONLY_SUPPORT: ProjectionState.BLOCKED_PENDING_CONFIRMATION,
}


class IngestionRejectedError(Exception):
    """A plan that cannot be built. Carries the stable code a client branches on."""

    def __init__(self, code: str, detail: str) -> None:
        super().__init__(detail)
        self.code = code
        self.detail = detail


@dataclass(frozen=True, slots=True)
class IngestionPlan:
    """Everything a request will write, constructed and validated, applied to nothing.

    Immutable and inspectable on purpose: the decision to write is separable
    from the writing, so a test can assert what *would* happen without it
    happening, and the apply step has no judgement left to exercise.
    """

    mentions: tuple[EntityMention, ...]
    """Mentions to record. Empty when the request named existing ids only."""

    claim: Claim
    assertions: tuple[Assertion, ...]

    @property
    def proposition(self) -> Proposition | None:
        return self.claim.proposition


def state_for_new_claim(registry: EntityRegistry, claim: Claim) -> ProjectionState:
    """The projection state of a claim that is about to be created.

    A second entry point into the same rules, and it exists for one reason: the
    idempotency record must commit in the same transaction as the claim, so the
    response body has to be known *before* the claim is in the graph — and
    :func:`projection_state` reads the graph.

    The two are held together by test rather than by luck:
    ``test_durable_ingestion.py`` asserts they agree for every state a created
    claim can reach. The rules stay in one place here; what differs is only
    where the inputs come from.

    Narrower than the general function on purpose. A claim being created has no
    supersession, no disputed history and no prior revisions, so the cases this
    cannot see are cases it cannot encounter.
    """
    proposition = claim.proposition
    if proposition is None:
        return ProjectionState.NO_PROPOSITION
    resolved = registry.resolution_summaries()
    if (
        proposition.subject_mention_id not in resolved
        or proposition.object_mention_id not in resolved
    ):
        return ProjectionState.BLOCKED_PENDING_IDENTITY_RESOLUTION
    if claim.status is not TruthStatus.CONFIRMED_FACT:
        return ProjectionState.BLOCKED_PENDING_CONFIRMATION
    return ProjectionState.PROJECTS_ON_NEXT_BUILD


def projection_state(
    graph: ProvenanceGraph, registry: EntityRegistry, claim_id: ClaimId
) -> ProjectionState:
    """How far this claim is from producing an edge.

    Whether an edge exists is decided by the read layer's own exclusion
    machinery, not reimplemented here: two answers to "is this showing" would
    eventually disagree, and the client would be reassured about a state the
    read API contradicts.

    **Which blocker is reported differs deliberately.** The read layer answers
    *why is there no edge* and reports the status gate first, which is true. This
    answers *what has to happen next*, and confirmation cannot be next while the
    endpoints are unadjudicated — a freshly ingested claim fails both gates at
    once, and telling the caller it is "pending confirmation" would say the
    identity work is done. Identity is also the gate ingestion is specifically
    forbidden from passing, so it is the one the caller has to act on.

    The membership test below reads the same resolutions the exclusion machinery
    reads. It re-orders one answer; it does not compute a second one.
    """
    exclusion = claim_projection_exclusion(graph, registry.resolution_summaries(), claim_id)
    if exclusion is None:
        return ProjectionState.PROJECTS_ON_NEXT_BUILD

    proposition = graph.claim(claim_id).proposition
    if proposition is not None:
        resolved = registry.resolution_summaries()
        if (
            proposition.subject_mention_id not in resolved
            or proposition.object_mention_id not in resolved
        ):
            return ProjectionState.BLOCKED_PENDING_IDENTITY_RESOLUTION
    return _STATE_BY_EXCLUSION[exclusion.code]


def plan_claim(
    graph: ProvenanceGraph,
    registry: EntityRegistry,
    *,
    statement: str,
    now: datetime,
    principal_id: PrincipalId,
    mentions: Sequence[EntityMention] = (),
    proposition: Proposition | None = None,
    evidence_ids: Sequence[EvidenceId] = (),
    stance: Stance = Stance.SUPPORTS,
) -> IngestionPlan:
    """Build and validate everything the request will write.

    Touches no state. Every rejection this route can produce is raised from
    here, which is what makes the apply step's failure modes empty enough for
    the unwind to be a backstop rather than a routine path.
    """
    known_mention_ids = {m.id for m in registry.mentions()} | {m.id for m in mentions}
    if proposition is not None:
        for role, mention_id in (
            ("subject", proposition.subject_mention_id),
            ("object", proposition.object_mention_id),
        ):
            if mention_id not in known_mention_ids:
                raise IngestionRejectedError(
                    "INVALID_MENTION",
                    f"{role} endpoint names mention {mention_id}, which nobody has observed",
                )

    for evidence_id in evidence_ids:
        if evidence_id not in graph.evidence_index:
            raise IngestionRejectedError("UNKNOWN_EVIDENCE", f"no evidence {evidence_id}")

    claim = Claim(
        statement=statement,
        status=INITIAL_STATUS,
        # Deliberately empty and deliberately not settable. `subject_actor_ids`
        # is the deprecated, unvalidated column whose migration is blocked on a
        # production census (ADR-0020); a new write path that could add rows to
        # it would keep growing the problem the migration exists to end.
        subject_actor_ids=(),
        proposition=proposition,
        created_at=now,
    )
    assertions = tuple(
        Assertion(
            claim_id=claim.id,
            evidence_id=evidence_id,
            stance=stance,
            asserted_at=now,
            asserted_by=principal_id,
        )
        for evidence_id in evidence_ids
    )
    return IngestionPlan(mentions=tuple(mentions), claim=claim, assertions=assertions)


__all__ = [
    "INITIAL_STATUS",
    "IngestionPlan",
    "IngestionRejectedError",
    "ProjectionState",
    "plan_claim",
    "projection_state",
    "state_for_new_claim",
]

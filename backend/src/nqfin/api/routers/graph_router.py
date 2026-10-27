"""Sources, evidence and claims.

Every route declares the `Operation` it performs. Reading the signature tells
you what authority the route requires without tracing into the handler.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status

from nqfin.api.deps import AppState, get_state
from nqfin.api.persistence import audit_event, commit_and_apply
from nqfin.api.schemas import (
    AssertionCreate,
    AuditEventOut,
    ClaimCreate,
    ClaimOut,
    ConfidenceOut,
    DependencyCreate,
    EvidenceCreate,
    EvidenceOut,
    ProvenanceEdgeOut,
    ReexaminationCreate,
    RetractionCreate,
    SourceCreate,
    SourceOut,
    TransitionOptionOut,
    TransitionRequest,
)
from nqfin.auth.dependencies import authorize_transition, requires
from nqfin.auth.policy import Operation
from nqfin.auth.principal import Principal
from nqfin.domain.confidence import score_claim
from nqfin.domain.enums import EvidenceKind, TruthStatus
from nqfin.domain.errors import UnknownNodeError
from nqfin.domain.ids import (
    ActorId,
    ClaimId,
    DealId,
    EvidenceId,
    MentionId,
    OrganisationId,
    SourceId,
)
from nqfin.domain.models import Assertion, Claim, Evidence, Proposition, Source
from nqfin.domain.public_status import project
from nqfin.domain.truth_status import apply_transition, evaluate_transition, is_structurally_legal
from nqfin.persistence.repositories import (
    append_assertions,
    append_claim,
    append_claim_revision,
    append_dependency,
    append_evidence,
    append_reexamination,
    append_retraction,
    append_source,
)

router = APIRouter()

StateDep = Annotated[AppState, Depends(get_state)]
ReadDep = Annotated[Principal, Depends(requires(Operation.READ))]


def _claim_out(state: AppState, claim: Claim) -> ClaimOut:
    graph = state.graph
    view = graph.evidence_view(claim.id)
    breakdown = score_claim(claim.status, view, graph.sources, state.clock())
    return ClaimOut(
        id=claim.id,
        statement=claim.statement,
        status=claim.status,
        public_status=project(claim.status, view),
        revision=claim.revision,
        superseded_by=graph.superseded_by(claim.id),
        independent_support_count=view.independent_support_count,
        supporting_count=len(view.active_supporting),
        refuting_count=len(view.active_refuting),
        depends_on_superseded=view.depends_on_superseded,
        confidence=ConfidenceOut.from_domain(breakdown),
        created_at=claim.created_at,
    )


def _evidence_out(state: AppState, evidence: Evidence) -> EvidenceOut:
    return EvidenceOut(
        id=evidence.id,
        kind=evidence.kind,
        source_id=evidence.source_id,
        summary=evidence.summary,
        permission=evidence.permission,
        derived_from=evidence.derived_from,
        is_quotable=evidence.is_quotable,
        retracted=state.graph.is_retracted(evidence.id),
        obtained_at=evidence.obtained_at,
    )


@router.post("/sources", response_model=SourceOut, status_code=status.HTTP_201_CREATED)
def create_source(
    request: Request,
    payload: SourceCreate,
    state: StateDep,
    principal: Annotated[Principal, Depends(requires(Operation.CREATE_SOURCE))],
) -> SourceOut:
    source = Source(
        display_name=payload.display_name,
        directness=payload.directness,
        organisation_id=(
            OrganisationId(payload.organisation_id) if payload.organisation_id else None
        ),
        root_source_id=SourceId(payload.root_source_id) if payload.root_source_id else None,
        reliability_prior=payload.reliability_prior,
        protected=payload.protected,
        created_at=state.clock(),
    )
    state.graph.check_source(source)
    commit_and_apply(
        state,
        operation=Operation.CREATE_SOURCE,
        rows=lambda conn: append_source(conn, source),
        apply=lambda: state.graph.add_source(source),
        event=audit_event(
            principal, Operation.CREATE_SOURCE, at=state.clock(), subject_id=source.id
        ),
    )
    return SourceOut.from_domain(source)


@router.get("/sources/{source_id}", response_model=SourceOut)
def get_source(source_id: str, state: StateDep, _principal: ReadDep) -> SourceOut:
    source = state.graph.sources.get(SourceId(source_id))
    if source is None:
        raise UnknownNodeError(f"unknown source {source_id}")
    return SourceOut.from_domain(source)


@router.post("/evidence", response_model=EvidenceOut, status_code=status.HTTP_201_CREATED)
def create_evidence(
    request: Request,
    payload: EvidenceCreate,
    state: StateDep,
    principal: Annotated[Principal, Depends(requires(Operation.CREATE_EVIDENCE))],
) -> EvidenceOut:
    now = state.clock()
    evidence = Evidence(
        kind=payload.kind,
        source_id=SourceId(payload.source_id),
        summary=payload.summary,
        permission=payload.permission,
        derived_from=tuple(EvidenceId(e) for e in payload.derived_from),
        content_hash=payload.content_hash,
        obtained_at=payload.obtained_at or now,
        created_at=now,
    )
    state.graph.check_evidence(evidence)
    commit_and_apply(
        state,
        operation=Operation.CREATE_EVIDENCE,
        rows=lambda conn: append_evidence(conn, evidence),
        apply=lambda: state.graph.add_evidence(evidence),
        event=audit_event(principal, Operation.CREATE_EVIDENCE, at=now, subject_id=evidence.id),
    )
    return _evidence_out(state, evidence)


@router.post(
    "/evidence/{evidence_id}/retraction",
    response_model=EvidenceOut,
    status_code=status.HTTP_201_CREATED,
)
def retract_evidence(
    request: Request,
    evidence_id: str,
    payload: RetractionCreate,
    state: StateDep,
    principal: Annotated[
        Principal,
        Depends(requires(Operation.RETRACT_EVIDENCE, subject_param="evidence_id")),
    ],
) -> EvidenceOut:
    """Record a publisher's withdrawal.

    Editorial authority required: a retraction removes support from every claim
    the evidence touches.
    """
    now = state.clock()
    notice = Evidence(
        kind=EvidenceKind.RETRACTION_NOTICE,
        source_id=SourceId(payload.notice_source_id),
        summary=payload.summary,
        obtained_at=now,
        created_at=now,
    )
    retracted = EvidenceId(evidence_id)
    state.graph.check_retraction(retracted)
    state.graph.check_evidence(notice)
    commit_and_apply(
        state,
        operation=Operation.RETRACT_EVIDENCE,
        rows=lambda conn: append_retraction(conn, retracted=retracted, notice=notice, at=now),
        apply=lambda: state.graph.retract_evidence(retracted, notice, now),
        event=audit_event(principal, Operation.RETRACT_EVIDENCE, at=now, subject_id=evidence_id),
    )
    return _evidence_out(state, state.graph.evidence_index[retracted])


@router.post("/claims", response_model=ClaimOut, status_code=status.HTTP_201_CREATED)
def create_claim(
    request: Request,
    payload: ClaimCreate,
    state: StateDep,
    principal: Annotated[Principal, Depends(requires(Operation.CREATE_CLAIM))],
) -> ClaimOut:
    proposition = None
    if payload.proposition is not None:
        # Endpoints must name mentions the registry actually holds. A
        # proposition pointing at a mention nobody observed is a relationship
        # about nobody, and rejecting it here is cheaper than discovering it
        # when a projection cannot resolve it.
        known = {m.id for m in state.entities.mentions()}
        unknown = sorted(
            {payload.proposition.subject_mention_id, payload.proposition.object_mention_id} - known
        )
        if unknown:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"unknown mention id(s): {unknown}",
            )
        proposition = Proposition(
            subject_mention_id=MentionId(payload.proposition.subject_mention_id),
            predicate=payload.proposition.predicate,
            object_mention_id=MentionId(payload.proposition.object_mention_id),
            valid_from=payload.proposition.valid_from,
            valid_to=payload.proposition.valid_to,
        )

    claim = Claim(
        statement=payload.statement,
        subject_actor_ids=tuple(ActorId(a) for a in payload.subject_actor_ids),
        deal_id=DealId(payload.deal_id) if payload.deal_id else None,
        proposition=proposition,
        created_at=state.clock(),
    )
    state.graph.check_claim(claim)
    commit_and_apply(
        state,
        operation=Operation.CREATE_CLAIM,
        rows=lambda conn: append_claim(conn, claim),
        apply=lambda: state.graph.add_claim(claim),
        event=audit_event(principal, Operation.CREATE_CLAIM, at=state.clock(), subject_id=claim.id),
    )
    return _claim_out(state, claim)


@router.get("/claims/{claim_id}", response_model=ClaimOut)
def get_claim(claim_id: str, state: StateDep, _principal: ReadDep) -> ClaimOut:
    return _claim_out(state, state.graph.claim(ClaimId(claim_id)))


@router.get("/claims/{claim_id}/current", response_model=ClaimOut)
def get_current_revision(claim_id: str, state: StateDep, _principal: ReadDep) -> ClaimOut:
    """Follow the correction chain to the revision currently in force."""
    return _claim_out(state, state.graph.current_revision(ClaimId(claim_id)))


@router.post(
    "/claims/{claim_id}/assertions", response_model=ClaimOut, status_code=status.HTTP_201_CREATED
)
def add_assertion(
    request: Request,
    claim_id: str,
    payload: AssertionCreate,
    state: StateDep,
    principal: Annotated[
        Principal, Depends(requires(Operation.ADD_ASSERTION, subject_param="claim_id"))
    ],
) -> ClaimOut:
    assertion = Assertion(
        claim_id=ClaimId(claim_id),
        evidence_id=EvidenceId(payload.evidence_id),
        stance=payload.stance,
        asserted_at=state.clock(),
        # Attribution on the node itself, not only in the audit log: "who
        # attached this evidence" is a provenance question.
        asserted_by=principal.actor_id,
    )
    state.graph.check_assertion(assertion)
    commit_and_apply(
        state,
        operation=Operation.ADD_ASSERTION,
        rows=lambda conn: append_assertions(conn, [assertion]),
        apply=lambda: state.graph.add_assertion(assertion),
        event=audit_event(
            principal, Operation.ADD_ASSERTION, at=state.clock(), subject_id=claim_id
        ),
    )
    return _claim_out(state, state.graph.claim(ClaimId(claim_id)))


@router.post("/claims/{claim_id}/dependencies", response_model=ClaimOut)
def add_dependency(
    request: Request,
    claim_id: str,
    payload: DependencyCreate,
    state: StateDep,
    principal: Annotated[
        Principal, Depends(requires(Operation.ADD_DEPENDENCY, subject_param="claim_id"))
    ],
) -> ClaimOut:
    now = state.clock()
    dependent, parent = ClaimId(claim_id), ClaimId(payload.depends_on_claim_id)
    state.graph.check_dependency(dependent, parent)
    commit_and_apply(
        state,
        operation=Operation.ADD_DEPENDENCY,
        rows=lambda conn: append_dependency(conn, dependent=dependent, depends_on=parent, at=now),
        apply=lambda: state.graph.add_dependency(dependent, parent, now),
        event=audit_event(principal, Operation.ADD_DEPENDENCY, at=now, subject_id=claim_id),
    )
    return _claim_out(state, state.graph.claim(dependent))


@router.post("/claims/{claim_id}/reexamination", response_model=ClaimOut)
def reexamine_dependency(
    request: Request,
    claim_id: str,
    payload: ReexaminationCreate,
    state: StateDep,
    principal: Annotated[
        Principal,
        Depends(requires(Operation.REEXAMINE_DEPENDENCY, subject_param="claim_id")),
    ],
) -> ClaimOut:
    """Clear the suspicion raised by a corrected premise.

    Editorial authority required. This is the only escape from correction
    propagation, and letting ingestion clear it would defeat the mechanism
    entirely (ADR-0005).
    """
    now = state.clock()
    dependent = ClaimId(claim_id)
    stale = ClaimId(payload.stale_parent_claim_id)
    current = ClaimId(payload.current_parent_claim_id)
    state.graph.check_reexamination(dependent, stale, current)
    commit_and_apply(
        state,
        operation=Operation.REEXAMINE_DEPENDENCY,
        rows=lambda conn: append_reexamination(
            conn, dependent=dependent, stale_parent=stale, current_parent=current, at=now
        ),
        apply=lambda: state.graph.reexamine_dependency(dependent, stale, current, now),
        event=audit_event(principal, Operation.REEXAMINE_DEPENDENCY, at=now, subject_id=claim_id),
    )
    return _claim_out(state, state.graph.claim(dependent))


@router.post("/claims/{claim_id}/transition", response_model=ClaimOut)
def transition_claim(
    request: Request,
    claim_id: str,
    payload: TransitionRequest,
    state: StateDep,
    principal: Annotated[
        Principal, Depends(requires(Operation.TRANSITION_CLAIM, subject_param="claim_id"))
    ],
) -> ClaimOut:
    """Move a claim to a new status.

    Confirming a fact or declaring one false additionally requires editorial
    authority, checked here because the requirement depends on the target.
    """
    authorize_transition(request, principal, payload.target, claim_id)
    now = state.clock()
    original = ClaimId(claim_id)
    graph = state.graph
    # Pure: computes the successor and raises if the evidence has not earned the
    # target status. Nothing is recorded until the transaction below commits.
    successor = apply_transition(
        graph.claim(original), payload.target, graph.evidence_view(original), graph.sources
    )
    graph.check_supersession(original, successor)
    commit_and_apply(
        state,
        operation=Operation.TRANSITION_CLAIM,
        rows=lambda conn: append_claim_revision(
            conn, successor=successor, supersedes=original, at=now
        ),
        apply=lambda: graph.supersede(original, successor, now),
        event=audit_event(
            principal,
            Operation.TRANSITION_CLAIM,
            at=now,
            subject_id=claim_id,
            detail=f"-> {payload.target.value} as {successor.id}",
        ),
    )
    return _claim_out(state, successor)


@router.get("/claims/{claim_id}/transitions", response_model=list[TransitionOptionOut])
def list_transitions(
    claim_id: str, state: StateDep, _principal: ReadDep
) -> list[TransitionOptionOut]:
    """Every possible next status, with the reasons each is or is not available."""
    graph = state.graph
    claim = graph.claim(ClaimId(claim_id))
    view = graph.evidence_view(claim.id)
    options: list[TransitionOptionOut] = []
    for target in TruthStatus:
        if target is claim.status:
            continue
        legal = is_structurally_legal(claim.status, target)
        result = evaluate_transition(claim.status, target, view, graph.sources)
        options.append(
            TransitionOptionOut(
                target=target,
                structurally_legal=legal,
                evidence_satisfied=bool(result) and legal,
                reasons=result.reasons,
            )
        )
    return options


@router.get("/claims/{claim_id}/provenance", response_model=list[ProvenanceEdgeOut])
def get_provenance(claim_id: str, state: StateDep, _principal: ReadDep) -> list[ProvenanceEdgeOut]:
    """Every edge touching this claim, its evidence, and their sources.

    The "show your working" endpoint. If it cannot answer, the claim should not
    be published.
    """
    graph = state.graph
    graph.claim(ClaimId(claim_id))
    view = graph.evidence_view(ClaimId(claim_id))
    relevant: set[str] = {claim_id}
    relevant |= {e.id for e in (*view.supporting, *view.refuting)}
    relevant |= {e.source_id for e in (*view.supporting, *view.refuting)}
    return [
        ProvenanceEdgeOut(
            edge_type=edge.edge_type.value,
            source_id=edge.source_id,
            target_id=edge.target_id,
            recorded_at=edge.recorded_at,
        )
        for edge in graph.edges
        if edge.source_id in relevant or edge.target_id in relevant
    ]


@router.get("/audit", response_model=list[AuditEventOut])
def list_audit_events(
    state: StateDep,
    _principal: Annotated[Principal, Depends(requires(Operation.MANAGE_CREDENTIALS))],
    subject_id: str | None = None,
    denied_only: bool = False,
) -> list[AuditEventOut]:
    """Read the editorial audit log.

    Admin scope rather than editor: the people who act in the system should not
    be the only people who can read what was done in it.
    """
    audit = state.audit
    if denied_only:
        events = audit.denials()
    elif subject_id is not None:
        events = audit.for_subject(subject_id)
    else:
        events = audit.events()
    return [
        AuditEventOut(
            id=e.id,
            actor_id=e.actor_id,
            credential_id=e.credential_id,
            principal_kind=e.principal_kind,
            operation=e.operation,
            outcome=e.outcome,
            subject_id=e.subject_id,
            detail=e.detail,
            recorded_at=e.recorded_at,
        )
        for e in events
    ]


__all__ = ["router"]

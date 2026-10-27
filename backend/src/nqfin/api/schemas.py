"""Transport models.

Separate from the domain models on purpose. The wire format is a published
contract that changes on its own schedule, and coupling it to the domain would
mean every internal refactor becomes a breaking API change.

Redaction lives here, at the serialisation boundary, because that is the only
place it can be guaranteed: a protected source that is safe in the domain but
serialised carelessly is still a burned source.
"""

from __future__ import annotations

from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from nqfin.auth.audit import AuditOutcome
from nqfin.auth.policy import Operation
from nqfin.auth.principal import PrincipalKind
from nqfin.auth.scopes import Role
from nqfin.domain.confidence import ConfidenceBreakdown
from nqfin.domain.enums import (
    EvidenceKind,
    PublicationPermission,
    PublicStatus,
    RelationshipType,
    SourceDirectness,
    Stance,
    TransferState,
    TruthStatus,
)
from nqfin.domain.models import Source
from nqfin.entities.models import EntityKind, MatchDecision
from nqfin.persistence.legacy_subjects import SubjectClass, classify

REDACTED_NAME = "[protected source]"


class SourceCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: str = Field(min_length=1, max_length=200)
    directness: SourceDirectness = SourceDirectness.UNKNOWN
    organisation_id: str | None = None
    root_source_id: str | None = None
    reliability_prior: float = Field(default=0.5, ge=0.0, le=1.0)
    protected: bool = False


class SourceOut(BaseModel):
    id: str
    display_name: str
    directness: SourceDirectness
    organisation_id: str | None
    root_source_id: str | None
    reliability_prior: float
    protected: bool

    @classmethod
    def from_domain(cls, source: Source) -> SourceOut:
        """Serialise a source, redacting identity when it is protected.

        The organisation is redacted too: naming the outlet of a protected
        source in a small newsroom identifies the person.
        """
        protected = source.protected
        return cls(
            id=source.id,
            display_name=REDACTED_NAME if protected else source.display_name,
            directness=source.directness,
            organisation_id=None if protected else source.organisation_id,
            root_source_id=None if protected else source.root_source_id,
            reliability_prior=source.reliability_prior,
            protected=protected,
        )


class EvidenceCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: EvidenceKind
    source_id: str
    summary: str = Field(min_length=1, max_length=2000)
    permission: PublicationPermission = PublicationPermission.BACKGROUND_ONLY
    derived_from: tuple[str, ...] = ()
    content_hash: str | None = None
    obtained_at: datetime | None = None


class EvidenceOut(BaseModel):
    id: str
    kind: EvidenceKind
    source_id: str
    summary: str
    permission: PublicationPermission
    derived_from: tuple[str, ...]
    is_quotable: bool
    retracted: bool
    obtained_at: datetime


class PropositionIn(BaseModel):
    """The structured relationship a claim asserts, as a caller supplies it.

    Endpoints are mention ids and nothing else. An entity id here would mean the
    caller had already decided which real person the relationship concerns, and
    that decision is editorial (ADR-0010); a principal id would mean a service
    account had been named as a party to a football relationship. Both shapes
    are rejected explicitly, because at the transport boundary every identifier
    is a string and the type system cannot help.
    """

    model_config = ConfigDict(extra="forbid")

    subject_mention_id: str = Field(min_length=1, max_length=64)
    predicate: RelationshipType
    object_mention_id: str = Field(min_length=1, max_length=64)
    valid_from: datetime | None = None
    valid_to: datetime | None = None

    @field_validator("subject_mention_id", "object_mention_id")
    @classmethod
    def _must_be_a_mention(cls, value: str) -> str:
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


class ClaimCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    statement: str = Field(min_length=1, max_length=2000)
    subject_actor_ids: tuple[str, ...] = ()
    deal_id: str | None = None
    proposition: PropositionIn | None = None
    """At most one. The field is singular, so two is unrepresentable rather than
    validated away — and `extra="forbid"` rejects a `propositions` list outright."""


class AssertionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    evidence_id: str
    stance: Stance = Stance.SUPPORTS


class TransitionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    target: TruthStatus


class DependencyCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    depends_on_claim_id: str


class RetractionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    notice_source_id: str
    summary: str = Field(min_length=1, max_length=2000)


class FactorOut(BaseModel):
    name: str
    multiplier: float
    explanation: str


class ConfidenceOut(BaseModel):
    score: float
    base: float
    factors: tuple[FactorOut, ...]
    explanation: tuple[str, ...]

    @classmethod
    def from_domain(cls, breakdown: ConfidenceBreakdown) -> ConfidenceOut:
        return cls(
            score=breakdown.score,
            base=breakdown.base,
            factors=tuple(
                FactorOut(name=f.name, multiplier=f.multiplier, explanation=f.explanation)
                for f in breakdown.factors
            ),
            explanation=breakdown.explain(),
        )


class ClaimOut(BaseModel):
    """A claim with everything needed to publish it responsibly."""

    id: str
    statement: str
    status: TruthStatus
    public_status: PublicStatus
    revision: int
    superseded_by: str | None
    independent_support_count: int
    supporting_count: int
    refuting_count: int
    depends_on_superseded: bool
    confidence: ConfidenceOut
    created_at: datetime


class TransitionOptionOut(BaseModel):
    """A candidate next status and whether the evidence currently supports it.

    Returned so an editor can see what is missing rather than guessing at
    refusals: the reasons are the same strings the gate produces internally.
    """

    target: TruthStatus
    structurally_legal: bool
    evidence_satisfied: bool
    reasons: tuple[str, ...]


class ProvenanceEdgeOut(BaseModel):
    edge_type: str
    source_id: str
    target_id: str
    recorded_at: datetime


class CorrectionImpactOut(BaseModel):
    claim_id: str
    successor_id: str
    previous_status: TruthStatus
    new_status: TruthStatus
    reasons: tuple[str, ...]


class CorrectionReportOut(BaseModel):
    origin_claim_id: str
    propagated_count: int
    duration_seconds: float
    impacts: tuple[CorrectionImpactOut, ...]


class TransferSequenceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    states: tuple[TransferState, ...]


class TransferSequenceResponse(BaseModel):
    valid: bool
    error: str | None = None
    next_legal_states: tuple[TransferState, ...] = ()


class ErrorOut(BaseModel):
    error: str
    detail: str
    reasons: tuple[str, ...] = ()


class ReexaminationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    stale_parent_claim_id: str
    current_parent_claim_id: str


class AuditEventOut(BaseModel):
    """One attempted editorial act, permitted or denied."""

    id: str
    actor_id: str
    credential_id: str
    principal_kind: PrincipalKind
    operation: Operation
    outcome: AuditOutcome
    subject_id: str | None
    detail: str
    recorded_at: datetime


class IssuedKeyOut(BaseModel):
    """The only response that ever carries a plaintext key secret."""

    key_id: str
    actor_id: str
    display_name: str
    roles: tuple[Role, ...]
    api_key: str
    expires_at: datetime | None


class MentionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=200)
    kind: EntityKind
    provider: str | None = None
    external_id: str | None = None
    date_of_birth: date | None = None
    club_hint: str | None = None
    evidence_id: str | None = None


class ResolutionOut(BaseModel):
    entity_id: str | None
    decision: MatchDecision
    created_new_entity: bool
    review_candidates: tuple[str, ...]
    score: float | None
    reasons: tuple[str, ...]


class EntityOut(BaseModel):
    id: str
    canonical_id: str
    display_name: str
    kind: EntityKind
    date_of_birth: date | None
    known_names: tuple[str, ...]
    external_refs: tuple[str, ...]


class UnresolvedMentionOut(BaseModel):
    """A mention recorded by ingestion and not yet adjudicated."""

    mention_id: str
    name: str
    kind: EntityKind
    observed_at: datetime | None
    evidence_id: str | None
    club_hint: str | None


class ReviewItemOut(BaseModel):
    """A mention a person still needs to decide on."""

    entity_id: str | None
    mention_name: str
    decision: MatchDecision
    score: float | None
    reasons: tuple[str, ...]
    candidates: tuple[str, ...]


class MergeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    left_entity_id: str
    right_entity_id: str
    reason: str = Field(default="", max_length=500)


class MergeOut(BaseModel):
    merge_id: str
    canonical_entity_id: str
    aliases: tuple[str, ...]


class SplitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    merge_id: str
    reason: str = Field(min_length=1, max_length=500)


class SplitOut(BaseModel):
    split_id: str
    merge_id: str
    reason: str

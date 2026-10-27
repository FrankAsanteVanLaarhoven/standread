"""Immutable node types of the provenance graph.

Every model is frozen. The graph is append-only, so a "change" is always a new
node plus an edge recording the relationship to what came before. This is the
single design decision the audit properties of the whole system rest on: if a
node could be edited in place, no downstream claim about provenance would be
verifiable after the fact.
"""

from __future__ import annotations

from datetime import UTC, datetime

from pydantic import BaseModel, ConfigDict, Field, model_validator

from nqfin.domain.enums import (
    NO_INGESTION_PATH,
    EvidenceKind,
    PublicationPermission,
    RelationshipType,
    SourceDirectness,
    Stance,
    StubStatus,
    TransferState,
    TruthStatus,
)
from nqfin.domain.errors import RelationshipIngestionRefusedError
from nqfin.domain.ids import (
    ActorId,
    ClaimId,
    DealId,
    EventId,
    EvidenceId,
    MentionId,
    OrganisationId,
    PrincipalId,
    SourceId,
    StubId,
    new_claim_id,
    new_evidence_id,
    new_source_id,
    new_stub_id,
)


def utcnow() -> datetime:
    """Current UTC time.

    Injected explicitly wherever behaviour depends on it, so that scoring and
    decay remain deterministic and testable.
    """
    return datetime.now(UTC)


class FrozenModel(BaseModel):
    """Base for immutable, strictly validated domain nodes."""

    model_config = ConfigDict(frozen=True, extra="forbid", str_strip_whitespace=True)


class Source(FrozenModel):
    """A person, organisation, or system that supplies evidence.

    ``root_source_id`` records that this source is republishing or relaying
    another. ``organisation_id`` groups colleagues: two reporters at the same
    outlet briefed by the same press office are not independent, and the
    independence calculation treats them accordingly.
    """

    id: SourceId = Field(default_factory=new_source_id)
    display_name: str = Field(min_length=1, max_length=200)
    directness: SourceDirectness = SourceDirectness.UNKNOWN
    organisation_id: OrganisationId | None = None
    root_source_id: SourceId | None = None
    reliability_prior: float = Field(default=0.5, ge=0.0, le=1.0)
    """Historical accuracy prior in [0, 1]. Set from an audited track record,
    not from impression. 0.5 means "no track record yet", never "average"."""

    protected: bool = False
    """True when the identity is confidential. Protected sources are redacted at
    every serialisation boundary; see docs/threat-model.md for the limits of
    what this flag does and does not guarantee."""

    created_at: datetime = Field(default_factory=utcnow)


class Evidence(FrozenModel):
    """A discrete artefact bearing on one or more claims.

    ``derived_from`` is what makes circular reporting detectable: a wire story
    rewritten by four outlets produces four evidence nodes that all resolve to a
    single origin, and therefore count once.
    """

    id: EvidenceId = Field(default_factory=new_evidence_id)
    kind: EvidenceKind
    source_id: SourceId
    summary: str = Field(min_length=1, max_length=2000)
    permission: PublicationPermission = PublicationPermission.BACKGROUND_ONLY
    derived_from: tuple[EvidenceId, ...] = ()
    cites_stubs: tuple[StubId, ...] = ()
    """Sources this evidence cites that we cannot reach (ADR-0021).

    Deliberately separate from ``derived_from``. "Derived from evidence we hold"
    and "cites something we cannot see" have opposite consequences for
    independence, and one field would force every consumer to re-derive which
    kind it was looking at - which is how the two get confused once."""

    content_hash: str | None = None
    """Hash of the underlying artefact, when one was captured. Lets an assertion
    be re-verified against the exact bytes that were seen at the time."""

    obtained_at: datetime = Field(default_factory=utcnow)
    created_at: datetime = Field(default_factory=utcnow)

    @property
    def is_quotable(self) -> bool:
        return self.permission is PublicationPermission.PUBLISHABLE


class ProvenanceStub(FrozenModel):
    """A source cited by evidence we hold, which we cannot reach (ADR-0021).

    **Records that a source was cited. Establishes nothing else** - not that the
    source exists, not that it says what is attributed to it, not that it is
    independent.

    Every ``asserted_*`` field is named for what it is: an attribution made by
    the citing report rather than a fact we hold. ``title`` would invite a
    reader to treat it as the document's title, and the document may not exist.
    """

    id: StubId = Field(default_factory=new_stub_id)
    external_reference: str = Field(min_length=1, max_length=2000)
    """What the citing report pointed at - a URL, a citation string, an
    identifier. Stored verbatim; it is evidence of what was cited."""

    status: StubStatus = StubStatus.UNKNOWN
    asserted_title: str | None = Field(default=None, max_length=500)
    asserted_publisher: str | None = Field(default=None, max_length=200)
    asserted_published_at: datetime | None = None
    first_observed_at: datetime = Field(default_factory=utcnow)


class Assertion(FrozenModel):
    """A directed link from evidence to a claim, with a stance.

    Kept as its own node rather than an edge attribute because an assertion has
    its own provenance: who attached this evidence to this claim, and when.
    """

    id: EventId = Field(default_factory=lambda: EventId(new_evidence_id()))
    claim_id: ClaimId
    evidence_id: EvidenceId
    stance: Stance = Stance.SUPPORTS
    asserted_at: datetime = Field(default_factory=utcnow)
    asserted_by: PrincipalId | None = None


class Proposition(FrozenModel):
    """The structured relationship a claim asserts, if it asserts one.

    Part of the claim rather than a record pointing at one. That is the whole of
    ADR-0019: the laundering path came from a *reference* that could point at the
    wrong claim, so the fix is to remove the reference rather than validate it.
    There is nothing here to mis-point.

    **Carries no status, no confidence, no evidence and no supersession.** Those
    belong to the claim, and putting any of them here would start moving the
    truth-status machine down a level — which ADR-0019 explicitly declines to do.
    Whether this relationship holds is decided by adjudicating the claim.

    **Endpoints are mentions, not entities.** A mention is what a source said;
    which real person it refers to is an editorial decision that ingestion must
    not make (ADR-0010). Naming mentions lets an adapter state structurally that
    *this name* is employed by *that name* without deciding who either party is,
    and lets a re-adjudicated resolution re-point the projection on the next
    build without rewriting a single claim.
    """

    subject_mention_id: MentionId
    predicate: RelationshipType
    object_mention_id: MentionId
    valid_from: datetime | None = None
    valid_to: datetime | None = None

    @model_validator(mode="after")
    def _check(self) -> Proposition:
        if self.predicate in NO_INGESTION_PATH:
            raise RelationshipIngestionRefusedError(
                f"{self.predicate.value} is modelled but has no ingestion path; recording "
                "one is blocked pending the data-protection review (ADR-0018)"
            )
        if self.subject_mention_id == self.object_mention_id:
            raise ValueError(
                f"{self.predicate.value} cannot join mention {self.subject_mention_id} to itself"
            )
        if (
            self.valid_from is not None
            and self.valid_to is not None
            and self.valid_to < self.valid_from
        ):
            raise ValueError(
                f"valid_to {self.valid_to.isoformat()} precedes "
                f"valid_from {self.valid_from.isoformat()}"
            )
        for name in ("valid_from", "valid_to"):
            value: datetime | None = getattr(self, name)
            if value is not None and value.tzinfo is None:
                raise ValueError(f"{name} must be timezone-aware; naive timestamps are rejected")
        return self


class Claim(FrozenModel):
    """A single checkable proposition.

    A claim carries its status but never mutates it: :meth:`with_status` returns
    a new claim, and the caller records the relationship in the graph.
    """

    id: ClaimId = Field(default_factory=new_claim_id)
    statement: str = Field(min_length=1, max_length=2000)
    status: TruthStatus = TruthStatus.UNRESOLVED
    subject_actor_ids: tuple[ActorId, ...] = ()
    deal_id: DealId | None = None
    proposition: Proposition | None = None
    """At most one, never two. Zero is normal and expected.

    Most claims are not relationship claims — *"medical scheduled Tuesday"*,
    *"fee agreed at £40m"* — and they adjudicate, supersede and contradict
    exactly as before while projecting nothing. Requiring one would need a
    predicate vocabulary total over football journalism, which does not exist;
    the escape hatch would be a catch-all predicate that is free text in
    disguise (ADR-0019).

    Two would be evidential piggybacking: one status covering two facts means
    documentary evidence of a transfer would confirm the shirt number nobody
    documented. The field is singular, so that is unrepresentable rather than
    merely forbidden.
    """

    revision: int = Field(default=1, ge=1)
    created_at: datetime = Field(default_factory=utcnow)

    def with_status(self, status: TruthStatus) -> Claim:
        """Return a successor claim carrying ``status``.

        The successor keeps the same identity fields but a new id and an
        incremented revision, so the pair can be joined by a SUPERSEDES edge.
        """
        return self.model_copy(
            update={"id": new_claim_id(), "status": status, "revision": self.revision + 1}
        )


# `Actor` was retired in M5.1.1 (ADR-0020). It was declared in the first domain
# commit alongside Source, Evidence and Claim, and never constructed anywhere in
# `src` or `tests` — no export, no OpenAPI presence, no `act_` identifier ever
# minted. Its docstring described "a football entity a claim can be about",
# which is exactly what `Entity` and `EntityKind` implement, added in M3 with
# resolution, reversible merges and persistence behind them.
#
# Two types for one concept is how `ActorId` came to mean three different
# things. If the placeholder was standing in for something intended and never
# built, that intent belongs in an ADR rather than in an empty class lending its
# id type to security identities.


class TransferEvent(FrozenModel):
    """An observed lifecycle transition on a transfer deal."""

    id: EventId
    deal_id: DealId
    state: TransferState
    claim_id: ClaimId
    """The claim whose status justifies this event. An event is never recorded
    without a claim behind it, which is what keeps the tracker auditable."""

    occurred_at: datetime = Field(default_factory=utcnow)
    recorded_at: datetime = Field(default_factory=utcnow)

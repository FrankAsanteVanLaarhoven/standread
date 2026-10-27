"""What the internal intelligence API returns, as types.

Two envelopes served fourteen routes here, and both carried `rows: tuple[Any,
...]`. FastAPI cannot describe `Any`, so `docs/openapi.json` published
`items: {}` — an array of anything — and not one row shape appeared in the
contract. The explorer that renders these responses therefore had a
hand-written mirror with nothing comparing it to the backend, which is the same
condition that let a protected identifier reach a customer twice: the shape was
a thing an author remembered, not a thing the contract stated.

This module is the internal half of that contract. It is **journalist-facing**,
and the boundary against the customer half is deliberate:

* An internal model may carry what an authorised reader is allowed to see —
  mention identifiers, resolution decisions, exclusion codes, evidence
  identifiers, the reasons a projection was blocked. These are the working
  materials of a newsroom.
* A customer model may carry none of it, and lives in
  :mod:`nqfin.api.customer_schemas`.

**The two families never inherit from each other.** A customer model deriving
from an internal one would publish every field later added to the parent, to
every member, with nothing failing — the precise mechanism the append-only
graph and the projection-not-passthrough rule exist to prevent. Conversion
between them is explicit and one-way, and a test asserts the classes are
unrelated.

Protected sources are still protected here. That is not this module's doing:
`SourceOut.from_domain` redacts identity and organisation, and the discovery
layer never admits a protected source to a candidate set at all. Both are
properties of the layers below, and these models inherit them by carrying
identifiers rather than names.
"""

from __future__ import annotations

from datetime import datetime
from typing import Generic, TypeVar

from pydantic import BaseModel, ConfigDict, Field

from nqfin.api.schemas import SourceOut
from nqfin.domain.enums import SourceDirectness, Stance, TruthStatus
from nqfin.domain.models import Proposition
from nqfin.entities.models import EntityKind
from nqfin.queries import claims as claims_q
from nqfin.queries import discovery as discovery_q
from nqfin.queries import editorial as editorial_q
from nqfin.queries import history as history_q
from nqfin.queries import provenance as provenance_q
from nqfin.queries import relationships as relationships_q
from nqfin.queries import search as search_q
from nqfin.queries import sources as sources_q
from nqfin.queries.discovery import SearchCategory
from nqfin.queries.relationships import ExclusionCode
from nqfin.queries.results import Clock, Ordering, OriginCertainty
from nqfin.queries.search import MatchType, ResolutionStatus
from nqfin.queries.sources import OriginRole
from nqfin.relationships.models import RelationshipEdge, RelationshipType

# ------------------------------------------------------------------- shared


class InternalExplanationStep(BaseModel):
    """One hop of the path that produced a result.

    Published rather than summarised. A journalist checking a claim needs the
    route the answer took, and a rendered sentence is not something they can
    follow back to a record.
    """

    model_config = ConfigDict(extra="forbid")

    kind: str
    id: str
    detail: str


class InternalExplanation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    steps: tuple[InternalExplanationStep, ...]


class InternalCoverage(BaseModel):
    """What the answer does not include, on the answer itself.

    In the response body rather than only in the OpenAPI description, because a
    caller reads the response and a partial result read as complete is the
    failure this exists to prevent.
    """

    model_config = ConfigDict(extra="forbid")

    scope: str
    includes_unstructured_claims: bool
    legacy_subjects_included: bool
    reason: str | None
    notes: tuple[str, ...]


class InternalPagination(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ordered_by: Clock
    next_cursor: str | None = Field(
        default=None, description="Present only when another page exists."
    )
    has_more: bool
    total_matched: int | None = Field(
        default=None,
        description=(
            "Rows this query matched before the page was cut, or null when the "
            "implementation cannot say. Never estimated — a client may render it "
            "as a count or not at all."
        ),
    )


class InternalRankedPagination(BaseModel):
    """Pagination for a relevance-ranked family.

    Separate from :class:`InternalPagination` because its ordering is not a
    clock. Sharing the model would publish "relevance" in a field named
    `ordered_by` that every existing client reads as a clock name.
    """

    model_config = ConfigDict(extra="forbid")

    ordered_by: Ordering
    next_cursor: str | None = None
    has_more: bool
    total_matched: int | None = None


# --------------------------------------------------------------------- rows


class InternalSearchEntityRow(BaseModel):
    """One entity candidate. Never an identification.

    Shared by the ranked entity search and the entity category of global
    search, because those return the same shape from the same matcher — not
    because two models felt like duplication. If they diverge, they split.
    """

    model_config = ConfigDict(extra="forbid")

    entity_id: str
    canonical_name: str
    entity_kind: EntityKind
    aliases: tuple[str, ...]
    context: tuple[str, ...]
    match_type: MatchType
    match_score: float
    resolution_status: ResolutionStatus
    matched_on: str = Field(description="The recorded string this query hit.")
    requires_context: bool
    merged_from: tuple[str, ...]
    auto_selectable: bool = Field(
        description=(
            "The only field a client may use to open a row unprompted. A mononym "
            "is never auto-selectable, and neither is an entity whose identity is "
            "queued for review."
        )
    )
    explanation: InternalExplanation


class InternalSearchClaimRow(BaseModel):
    model_config = ConfigDict(extra="forbid")

    claim_lineage_id: str
    revision_in_force: str
    statement: str
    status: TruthStatus
    recorded_at: datetime
    match_score: float
    superseded: bool


class InternalSearchSourceRow(BaseModel):
    """A source hit.

    Carries a display name, which is safe here for a structural reason rather
    than a policy one: the discovery layer never admits a protected source to
    the candidate set, so a protected source cannot reach this model at all.
    Redaction by absence from the match, rather than by blanking a field.
    """

    model_config = ConfigDict(extra="forbid")

    source_id: str
    display_name: str
    directness: SourceDirectness
    match_type: MatchType
    match_score: float


class InternalSearchRelationshipRow(BaseModel):
    model_config = ConfigDict(extra="forbid")

    edge_id: str
    subject_entity_id: str
    predicate: RelationshipType
    object_entity_id: str
    valid_from: datetime | None
    valid_to: datetime | None
    confidence: float
    matched_entity_id: str
    matched_as: str


class InternalFirstAssertionRow(BaseModel):
    """The earliest origin behind a claim, resolved through the derivation
    closure. Carries the source identifier: this is the internal API, and
    attribution is the question it exists to answer."""

    model_config = ConfigDict(extra="forbid")

    claim_id: str
    origin_evidence_id: str | None
    origin_source_id: str | None
    published_at: datetime
    certainty: OriginCertainty
    republisher_count: int
    is_attributable: bool = Field(
        description=(
            "False when the origin is a stub — earlier reporting exists and "
            "nobody can say whose. Distinct from a redaction, which is a decision."
        )
    )
    explanation: InternalExplanation


class InternalLineageRow(BaseModel):
    """One independent route to a claim."""

    model_config = ConfigDict(extra="forbid")

    root_keys: tuple[str, ...]
    evidence_ids: tuple[str, ...]
    source_ids: tuple[str, ...]
    earliest_published_at: datetime
    verifiable: bool = Field(
        description="False when this lineage rests only on something NQ-FIN cannot reach."
    )


class InternalCorroborationRow(BaseModel):
    """How many independent lineages support a claim, and how many are checkable.

    Two numbers, never one. Collapsing them into a single confidence figure is
    the move this product exists to refuse, and it would be no less wrong on an
    internal surface than on a customer one.
    """

    model_config = ConfigDict(extra="forbid")

    claim_id: str
    lineages: tuple[InternalLineageRow, ...]
    independent_count: int
    verifiable_count: int
    explanation: InternalExplanation


class InternalContradictionRow(BaseModel):
    """Evidence pointing against a claim, active and withdrawn alike."""

    model_config = ConfigDict(extra="forbid")

    subject_claim_id: str
    contradicting_evidence_id: str
    stance: Stance
    source_id: str
    published_at: datetime
    subject_status: TruthStatus
    active: bool = Field(
        description=(
            "False when the contradicting evidence has been retracted. Retracted "
            "contradictions stay: a denial that was withdrawn is part of the "
            "story of a claim."
        )
    )
    against_superseded_revision: bool = Field(
        description=(
            "True when this contradicts a revision since corrected. It stays "
            "attributed to the revision it was made against; re-pointing it at "
            "the successor would attribute a denial to a statement nobody saw."
        )
    )
    origin_lineage: tuple[str, ...]
    verifiable_origin: bool
    subject_confidence: float
    reason: str


class InternalRelationshipRow(BaseModel):
    """A projected relationship interval. Derived, disposable, never authoritative."""

    model_config = ConfigDict(extra="forbid")

    relationship: RelationshipType
    subject_id: str
    object_id: str
    valid_from: datetime | None
    valid_to: datetime | None
    asserted_at: datetime
    recorded_at: datetime
    confirmed_at: datetime = Field(
        description=(
            "When the justifying claim reached CONFIRMED_FACT. Answers what was "
            "believed last Tuesday — not when the relationship began."
        )
    )
    justifying_claim_ids: tuple[str, ...]
    independent_lineages: int = Field(
        description=(
            "Distinct from the claim count and usually smaller. Three confirmed "
            "claims tracing to one press release are three claims and one lineage."
        )
    )
    confidence: float


class InternalProposition(BaseModel):
    """What a claim asserts, with mention endpoints rather than entities.

    Endpoints stay mentions on purpose: they are what a source said, before any
    decision about who it refers to. Resolving them here would publish an
    editorial judgement the resolution layer may not have made.
    """

    model_config = ConfigDict(extra="forbid")

    subject_mention_id: str
    predicate: RelationshipType
    object_mention_id: str
    valid_from: datetime | None
    valid_to: datetime | None


class InternalMentionResolution(BaseModel):
    """Who decided a mention refers to an entity, and when."""

    model_config = ConfigDict(extra="forbid")

    mention_id: str
    entity_id: str | None
    resolution_id: str | None
    decision: str | None
    resolved_by: str | None
    decided_by_principal: str | None
    recorded_at: datetime | None


class InternalExclusion(BaseModel):
    """One reason something was left out, machine-readable."""

    model_config = ConfigDict(extra="forbid")

    code: ExclusionCode
    claim_id: str | None
    detail: str


class InternalRelationshipExplanationRow(BaseModel):
    """Everything behind one edge: proposition, claims, lineages, resolutions."""

    model_config = ConfigDict(extra="forbid")

    edge_id: str
    subject_entity_id: str
    predicate: RelationshipType
    object_entity_id: str
    valid_from: datetime | None
    valid_to: datetime | None

    claim_revision_in_force: str
    proposition: InternalProposition | None
    justifying_claim_ids: tuple[str, ...]

    independent_lineages: int
    verifiable_independent_lineages: int = Field(
        description="Deliberately a second number. Reported and checkable are different facts."
    )
    origin_keys: tuple[str, ...]

    subject_resolution: InternalMentionResolution | None
    object_resolution: InternalMentionResolution | None

    asserted_at: datetime
    published_at: datetime
    confirmed_at: datetime
    projected_at: datetime
    query_as_of: datetime | None

    confidence: float
    confidence_components: tuple[str, ...] = Field(
        description="What the figure is made of, so it can be argued with rather than trusted."
    )
    exclusions: tuple[InternalExclusion, ...]
    explanation: InternalExplanation


class InternalRevisionRow(BaseModel):
    """One revision of a claim."""

    model_config = ConfigDict(extra="forbid")

    claim_id: str
    status: TruthStatus
    proposition: InternalProposition | None
    superseded_at: datetime | None
    successor_claim_id: str | None


class InternalRevisionChainRow(BaseModel):
    """A claim's whole history, never flattened to its final state.

    Returning only the revision in force would hand a reader a graph with the
    corrections already stripped out, which is the failure the append-only
    design exists to prevent.
    """

    model_config = ConfigDict(extra="forbid")

    original_claim_id: str
    steps: tuple[InternalRevisionRow, ...]
    revision_in_force: str
    explanation: InternalExplanation


class InternalPendingMentionRow(BaseModel):
    """A mention awaiting a human identity decision.

    Editorial, and internal-only by construction: the candidates and the score
    are the state of an unfinished judgement about a real person, and nothing
    in the customer contract can carry them.
    """

    model_config = ConfigDict(extra="forbid")

    mention_id: str
    name: str
    kind: EntityKind
    observed_at: datetime | None
    evidence_id: str | None
    provisional_entity_id: str | None
    candidate_entity_ids: tuple[str, ...]
    score: float | None
    reasons: tuple[str, ...]
    waiting_since: datetime | None
    explanation: InternalExplanation


class InternalBlockedProjectionRow(BaseModel):
    """A proposition-bearing claim that produced no edge, and why."""

    model_config = ConfigDict(extra="forbid")

    claim_id: str
    statement: str
    code: ExclusionCode
    detail: str
    recorded_at: datetime
    explanation: InternalExplanation


class InternalClaimRow(BaseModel):
    """A claim reaching an entity through a proposition endpoint."""

    model_config = ConfigDict(extra="forbid")

    claim_id: str
    statement: str
    status: TruthStatus
    predicate: RelationshipType
    role: str = Field(
        description=(
            "`subject` or `object` — which end of the relationship this entity "
            "is. Conflating the two would answer 'who does this club employ' "
            "with everyone who employs it."
        )
    )
    counterpart_entity_id: str | None
    valid_from: datetime | None
    valid_to: datetime | None
    recorded_at: datetime
    superseded: bool
    explanation: InternalExplanation


class InternalSourceClaimRow(BaseModel):
    """One claim lineage a source asserted. Never one row per revision.

    A claim corrected three times is four nodes and one piece of journalism,
    and counting it four times on a source page would be a reputation score
    with the arithmetic left out.
    """

    model_config = ConfigDict(extra="forbid")

    source_id: str
    claim_lineage_id: str
    revision_in_force: str
    statement_summary: str
    status: TruthStatus
    stance: Stance
    first_published_at: datetime
    first_asserted_at: datetime
    origin_role: OriginRole
    independent_lineages: int
    verifiable_independent_lineages: int
    warnings: tuple[str, ...]
    explanation: InternalExplanation


class InternalSourceHistory(BaseModel):
    """A source's recorded history. Counts of things that happened, and no score.

    `reliability_prior` is deliberately absent. It is a prior rather than an
    earned score, and on a page headed with a source's history a reader has no
    way to tell those apart.
    """

    model_config = ConfigDict(extra="forbid")

    source_id: str
    directness: SourceDirectness
    protected: bool
    first_published_at: datetime | None
    latest_published_at: datetime | None

    evidence_count: int
    originating_count: int
    derivative_count: int
    unverifiable_ancestry_count: int
    retracted_evidence_count: int
    cited_stub_count: int

    claim_lineage_count: int
    supporting_count: int
    refuting_count: int
    corrected_lineage_count: int

    reputation_note: str
    explanation: InternalExplanation


# ---------------------------------------------------------------- envelopes


#: A row an authorised internal reader may be shown. Bounded to `BaseModel`, so
#: a query-layer dataclass is not one — which is what makes "every envelope
#: carries projected rows" a thing the type checker enforces.
RowT = TypeVar("RowT", bound=BaseModel, covariant=True)


class InternalEnvelopeBase(BaseModel, Generic[RowT]):
    """The shape every clock-ordered internal response shares.

    Generic in its row type and subclassed once per family, so each response has
    a name a reader can look up *and* a pinned row shape. One envelope with
    `rows: tuple[Any, ...]` is what this replaces, and what it cost was the
    whole published contract for fourteen routes.
    """

    model_config = ConfigDict(extra="forbid")

    rows: tuple[RowT, ...]
    clock_name: Clock
    as_of: datetime | None
    filters: tuple[str, ...] = Field(
        description="What was applied, echoed so a narrowed answer never reads as the whole record."
    )
    coverage: InternalCoverage
    pagination: InternalPagination
    warnings: tuple[str, ...]


class InternalRankedEnvelopeBase(BaseModel, Generic[RowT]):
    """The shape a relevance-ranked internal response shares."""

    model_config = ConfigDict(extra="forbid")

    rows: tuple[RowT, ...]
    query: str
    ordered_by: Ordering
    filters: tuple[str, ...]
    coverage: InternalCoverage
    pagination: InternalRankedPagination
    warnings: tuple[str, ...]


class InternalFirstAssertionsOut(InternalEnvelopeBase[InternalFirstAssertionRow]):
    pass


class InternalCorroborationOut(InternalEnvelopeBase[InternalCorroborationRow]):
    pass


class InternalRelationshipsOut(InternalEnvelopeBase[InternalRelationshipRow]):
    pass


class InternalRelationshipExplanationOut(InternalEnvelopeBase[InternalRelationshipExplanationRow]):
    pass


class InternalContradictionsOut(InternalEnvelopeBase[InternalContradictionRow]):
    pass


class InternalSupersessionOut(InternalEnvelopeBase[InternalRevisionChainRow]):
    pass


class InternalPendingMentionsOut(InternalEnvelopeBase[InternalPendingMentionRow]):
    pass


class InternalBlockedProjectionsOut(InternalEnvelopeBase[InternalBlockedProjectionRow]):
    pass


class InternalPropositionClaimsOut(InternalEnvelopeBase[InternalClaimRow]):
    pass


class InternalSourceClaimsOut(InternalEnvelopeBase[InternalSourceClaimRow]):
    pass


class InternalEntitySearchOut(InternalRankedEnvelopeBase[InternalSearchEntityRow]):
    pass


# ------------------------------------------------------------ global search


class InternalCategoryBase(BaseModel, Generic[RowT]):
    """One global-search category, with what it left out.

    `matched` against `len(rows)` is the anti-silent-cap contract: a category
    that returned its best ten of two hundred and said nothing would read as
    *that is all there is*.
    """

    model_config = ConfigDict(extra="forbid")

    category: SearchCategory
    rows: tuple[RowT, ...]
    matched: int
    limit: int
    truncated: bool


class InternalEntityCategoryOut(InternalCategoryBase[InternalSearchEntityRow]):
    pass


class InternalClaimCategoryOut(InternalCategoryBase[InternalSearchClaimRow]):
    pass


class InternalSourceCategoryOut(InternalCategoryBase[InternalSearchSourceRow]):
    pass


class InternalRelationshipCategoryOut(InternalCategoryBase[InternalSearchRelationshipRow]):
    pass


class InternalGlobalSearchOut(BaseModel):
    """Four independently bounded answers, never merged into one ranking.

    The scores measure different things, so a single ranking would let a
    well-named club outrank a directly relevant claim for no reason a reader
    could inspect. Each category is a distinct type for the same reason it is a
    distinct field: they are not four instances of one thing.
    """

    model_config = ConfigDict(extra="forbid")

    query: str
    entities: InternalEntityCategoryOut
    claims: InternalClaimCategoryOut
    sources: InternalSourceCategoryOut
    relationships: InternalRelationshipCategoryOut
    coverage: InternalCoverage
    warnings: tuple[str, ...]


class InternalSourceDetailOut(BaseModel):
    """A source page: who they are, what they published, and no score.

    Identity and history stay separate fields. Identity is serialised through
    `SourceOut`, which is where a protected source is redacted; history comes
    from a record that never held a name. Flattening them would put a display
    name back on the type that exists in order not to carry one.
    """

    model_config = ConfigDict(extra="forbid")

    identity: SourceOut
    history: InternalSourceHistory
    reputation_note: str = Field(
        description=(
            "Rendered verbatim by every surface. Reputation scoring is not "
            "implemented; this page is descriptive history, not a ranking."
        )
    )
    warnings: tuple[str, ...]


#: Fields no internal model may carry either.
#:
#: Shorter than the customer list by design — a journalist may see a source
#: identifier, an evidence identifier and a mention. What nobody gets is a
#: number presented as an earned judgement about a person or an outlet, or a
#: blob that smuggles the whole record through one field.
FORBIDDEN_FIELDS = frozenset(
    {
        "reliability_prior",
        "reputation_score",
        "trust_score",
        "raw_evidence",
        "evidence_payload",
        "payload",
        "extra",
        "metadata",
    }
)


__all__ = [
    "FORBIDDEN_FIELDS",
    "InternalBlockedProjectionRow",
    "InternalBlockedProjectionsOut",
    "InternalCategoryBase",
    "InternalClaimCategoryOut",
    "InternalClaimRow",
    "InternalContradictionRow",
    "InternalContradictionsOut",
    "InternalCorroborationOut",
    "InternalCorroborationRow",
    "InternalCoverage",
    "InternalEntityCategoryOut",
    "InternalEntitySearchOut",
    "InternalEnvelopeBase",
    "InternalExclusion",
    "InternalExplanation",
    "InternalExplanationStep",
    "InternalFirstAssertionRow",
    "InternalFirstAssertionsOut",
    "InternalGlobalSearchOut",
    "InternalLineageRow",
    "InternalMentionResolution",
    "InternalPagination",
    "InternalPendingMentionRow",
    "InternalPendingMentionsOut",
    "InternalProposition",
    "InternalPropositionClaimsOut",
    "InternalRankedEnvelopeBase",
    "InternalRankedPagination",
    "InternalRelationshipCategoryOut",
    "InternalRelationshipExplanationOut",
    "InternalRelationshipExplanationRow",
    "InternalRelationshipRow",
    "InternalRelationshipsOut",
    "InternalRevisionChainRow",
    "InternalRevisionRow",
    "InternalSearchClaimRow",
    "InternalSearchEntityRow",
    "InternalSearchRelationshipRow",
    "InternalSearchSourceRow",
    "InternalSourceCategoryOut",
    "InternalSourceClaimRow",
    "InternalSourceClaimsOut",
    "InternalSourceDetailOut",
    "InternalSourceHistory",
    "InternalSupersessionOut",
]


# --------------------------------------------------------------- projections
#
# Written as explicit field lists rather than `model_validate(row)`.
#
# A structural conversion copies whatever the dataclass happens to hold, which
# is how a field added to a query row for one caller reaches every response
# with nothing failing — the passthrough this whole module replaces. A
# projection cannot publish a field nobody wrote down, and adding one to a query
# row is then a deliberate act here rather than an automatic consequence there.


def _explanation(explanation: object) -> InternalExplanation:
    steps = getattr(explanation, "steps", ())
    return InternalExplanation(
        steps=tuple(
            InternalExplanationStep(kind=step.kind, id=str(step.id), detail=step.detail)
            for step in steps
        )
    )


def _proposition(proposition: Proposition | None) -> InternalProposition | None:
    if proposition is None:
        return None
    return InternalProposition(
        subject_mention_id=str(proposition.subject_mention_id),
        predicate=proposition.predicate,
        object_mention_id=str(proposition.object_mention_id),
        valid_from=proposition.valid_from,
        valid_to=proposition.valid_to,
    )


def _resolution(
    resolution: relationships_q.MentionResolution | None,
) -> InternalMentionResolution | None:
    if resolution is None:
        return None
    return InternalMentionResolution(
        mention_id=str(resolution.mention_id),
        entity_id=None if resolution.entity_id is None else str(resolution.entity_id),
        resolution_id=resolution.resolution_id,
        decision=resolution.decision,
        resolved_by=resolution.resolved_by,
        decided_by_principal=resolution.decided_by_principal,
        recorded_at=resolution.recorded_at,
    )


def search_entity_row(row: search_q.EntityMatch) -> InternalSearchEntityRow:
    return InternalSearchEntityRow(
        entity_id=str(row.entity_id),
        canonical_name=row.canonical_name,
        entity_kind=row.entity_kind,
        aliases=row.aliases,
        context=row.context,
        match_type=row.match_type,
        match_score=row.match_score,
        resolution_status=row.resolution_status,
        matched_on=row.matched_on,
        requires_context=row.requires_context,
        merged_from=tuple(str(entity_id) for entity_id in row.merged_from),
        auto_selectable=row.auto_selectable,
        explanation=_explanation(row.explanation),
    )


def search_claim_row(row: discovery_q.ClaimMatch) -> InternalSearchClaimRow:
    return InternalSearchClaimRow(
        claim_lineage_id=str(row.claim_lineage_id),
        revision_in_force=str(row.revision_in_force),
        statement=row.statement,
        status=row.status,
        recorded_at=row.recorded_at,
        match_score=row.match_score,
        superseded=row.superseded,
    )


def search_source_row(row: discovery_q.SourceMatch) -> InternalSearchSourceRow:
    return InternalSearchSourceRow(
        source_id=str(row.source_id),
        display_name=row.display_name,
        directness=row.directness,
        match_type=row.match_type,
        match_score=row.match_score,
    )


def search_relationship_row(row: discovery_q.RelationshipMatch) -> InternalSearchRelationshipRow:
    return InternalSearchRelationshipRow(
        edge_id=row.edge_id,
        subject_entity_id=str(row.subject_entity_id),
        predicate=row.predicate,
        object_entity_id=str(row.object_entity_id),
        valid_from=row.valid_from,
        valid_to=row.valid_to,
        confidence=row.confidence,
        matched_entity_id=str(row.matched_entity_id),
        matched_as=row.matched_as,
    )


def first_assertion_row(row: provenance_q.FirstAssertion) -> InternalFirstAssertionRow:
    return InternalFirstAssertionRow(
        claim_id=str(row.claim_id),
        origin_evidence_id=None if row.origin_evidence_id is None else str(row.origin_evidence_id),
        origin_source_id=None if row.origin_source_id is None else str(row.origin_source_id),
        published_at=row.published_at,
        certainty=row.certainty,
        republisher_count=row.republisher_count,
        # Derived on the row rather than left for a client to infer from a null
        # identifier: "we do not know whose" and "there is no origin" would
        # otherwise be the same absence.
        is_attributable=row.is_attributable,
        explanation=_explanation(row.explanation),
    )


def lineage_row(row: provenance_q.Lineage) -> InternalLineageRow:
    return InternalLineageRow(
        root_keys=tuple(str(key) for key in row.root_keys),
        evidence_ids=tuple(str(identifier) for identifier in row.evidence_ids),
        source_ids=tuple(str(identifier) for identifier in row.source_ids),
        earliest_published_at=row.earliest_published_at,
        verifiable=row.verifiable,
    )


def corroboration_row(row: provenance_q.Corroboration) -> InternalCorroborationRow:
    return InternalCorroborationRow(
        claim_id=str(row.claim_id),
        lineages=tuple(lineage_row(lineage) for lineage in row.lineages),
        independent_count=row.independent_count,
        verifiable_count=row.verifiable_count,
        explanation=_explanation(row.explanation),
    )


def contradiction_row(row: history_q.Contradiction) -> InternalContradictionRow:
    return InternalContradictionRow(
        subject_claim_id=str(row.subject_claim_id),
        contradicting_evidence_id=str(row.contradicting_evidence_id),
        stance=row.stance,
        source_id=str(row.source_id),
        published_at=row.published_at,
        subject_status=row.subject_status,
        active=row.active,
        against_superseded_revision=row.against_superseded_revision,
        origin_lineage=tuple(str(key) for key in row.origin_lineage),
        verifiable_origin=row.verifiable_origin,
        subject_confidence=row.subject_confidence,
        reason=row.reason,
    )


def relationship_row(row: RelationshipEdge) -> InternalRelationshipRow:
    return InternalRelationshipRow(
        relationship=row.relationship,
        subject_id=str(row.subject_id),
        object_id=str(row.object_id),
        valid_from=row.valid_from,
        valid_to=row.valid_to,
        asserted_at=row.asserted_at,
        recorded_at=row.recorded_at,
        confirmed_at=row.confirmed_at,
        justifying_claim_ids=tuple(str(claim_id) for claim_id in row.justifying_claim_ids),
        independent_lineages=row.independent_lineages,
        confidence=row.confidence,
    )


def relationship_explanation_row(
    row: relationships_q.RelationshipExplanation,
) -> InternalRelationshipExplanationRow:
    return InternalRelationshipExplanationRow(
        edge_id=row.edge_id,
        subject_entity_id=str(row.subject_entity_id),
        predicate=row.predicate,
        object_entity_id=str(row.object_entity_id),
        valid_from=row.valid_from,
        valid_to=row.valid_to,
        claim_revision_in_force=str(row.claim_revision_in_force),
        proposition=_proposition(row.proposition),
        justifying_claim_ids=tuple(str(claim_id) for claim_id in row.justifying_claim_ids),
        independent_lineages=row.independent_lineages,
        verifiable_independent_lineages=row.verifiable_independent_lineages,
        origin_keys=tuple(str(key) for key in row.origin_keys),
        subject_resolution=_resolution(row.subject_resolution),
        object_resolution=_resolution(row.object_resolution),
        asserted_at=row.asserted_at,
        published_at=row.published_at,
        confirmed_at=row.confirmed_at,
        projected_at=row.projected_at,
        query_as_of=row.query_as_of,
        confidence=row.confidence,
        confidence_components=row.confidence_components,
        exclusions=tuple(
            InternalExclusion(
                code=exclusion.code,
                claim_id=None if exclusion.claim_id is None else str(exclusion.claim_id),
                detail=exclusion.detail,
            )
            for exclusion in row.exclusions
        ),
        explanation=_explanation(row.explanation),
    )


def revision_chain_row(row: history_q.RevisionChain) -> InternalRevisionChainRow:
    return InternalRevisionChainRow(
        original_claim_id=str(row.original_claim_id),
        steps=tuple(
            InternalRevisionRow(
                claim_id=str(step.claim_id),
                status=step.status,
                proposition=_proposition(step.proposition),
                superseded_at=step.superseded_at,
                successor_claim_id=(
                    None if step.successor_claim_id is None else str(step.successor_claim_id)
                ),
            )
            for step in row.steps
        ),
        revision_in_force=str(row.revision_in_force),
        explanation=_explanation(row.explanation),
    )


def pending_mention_row(row: editorial_q.PendingMention) -> InternalPendingMentionRow:
    return InternalPendingMentionRow(
        mention_id=str(row.mention_id),
        name=row.name,
        kind=row.kind,
        observed_at=row.observed_at,
        evidence_id=row.evidence_id,
        provisional_entity_id=(
            None if row.provisional_entity_id is None else str(row.provisional_entity_id)
        ),
        candidate_entity_ids=tuple(str(entity_id) for entity_id in row.candidate_entity_ids),
        score=row.score,
        reasons=row.reasons,
        waiting_since=row.waiting_since,
        explanation=_explanation(row.explanation),
    )


def blocked_projection_row(row: editorial_q.BlockedProjection) -> InternalBlockedProjectionRow:
    return InternalBlockedProjectionRow(
        claim_id=str(row.claim_id),
        statement=row.statement,
        code=row.code,
        detail=row.detail,
        recorded_at=row.recorded_at,
        explanation=_explanation(row.explanation),
    )


def claim_row(row: claims_q.EntityClaim) -> InternalClaimRow:
    return InternalClaimRow(
        claim_id=str(row.claim_id),
        statement=row.statement,
        status=row.status,
        predicate=row.predicate,
        role=row.role,
        counterpart_entity_id=(
            None if row.counterpart_entity_id is None else str(row.counterpart_entity_id)
        ),
        valid_from=row.valid_from,
        valid_to=row.valid_to,
        recorded_at=row.recorded_at,
        superseded=row.superseded,
        explanation=_explanation(row.explanation),
    )


def source_claim_row(row: sources_q.SourceClaim) -> InternalSourceClaimRow:
    return InternalSourceClaimRow(
        source_id=str(row.source_id),
        claim_lineage_id=str(row.claim_lineage_id),
        revision_in_force=str(row.revision_in_force),
        statement_summary=row.statement_summary,
        status=row.status,
        stance=row.stance,
        first_published_at=row.first_published_at,
        first_asserted_at=row.first_asserted_at,
        origin_role=row.origin_role,
        independent_lineages=row.independent_lineages,
        verifiable_independent_lineages=row.verifiable_independent_lineages,
        warnings=row.warnings,
        explanation=_explanation(row.explanation),
    )


def source_history(row: sources_q.SourceProfile) -> InternalSourceHistory:
    return InternalSourceHistory(
        source_id=str(row.source_id),
        directness=row.directness,
        protected=row.protected,
        first_published_at=row.first_published_at,
        latest_published_at=row.latest_published_at,
        evidence_count=row.evidence_count,
        originating_count=row.originating_count,
        derivative_count=row.derivative_count,
        unverifiable_ancestry_count=row.unverifiable_ancestry_count,
        retracted_evidence_count=row.retracted_evidence_count,
        cited_stub_count=row.cited_stub_count,
        claim_lineage_count=row.claim_lineage_count,
        supporting_count=row.supporting_count,
        refuting_count=row.refuting_count,
        corrected_lineage_count=row.corrected_lineage_count,
        reputation_note=row.reputation_note,
        explanation=_explanation(row.explanation),
    )

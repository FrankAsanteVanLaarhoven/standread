"""What a member is permitted to be told, as types.

These models exist so the frontend cannot become the schema. A response typed
`Any` is a contract nobody has written down: the UI reads whatever the query
layer happens to return today, redaction becomes a property of what somebody
remembered not to render, and the first internal field added to a dataclass is
published to every customer without anything failing.

So each model is a **projection, not a passthrough**. It names the fields a
customer may see and cannot carry others: `extra="forbid"` rejects an unexpected
key on the way in, and the field list is the whole of what goes out. A new
field on `SourceProfile` appears here only when somebody adds it here.

Two decisions worth stating plainly.

**A protected source has no reference at all.** Not an opaque pseudonym — that
would let a reader correlate "the same hidden source said X and Y", which is a
re-identification vector built out of the thing we promised to withhold. The
cautious direction costs a member the ability to group claims by a source they
were never going to be able to name.

**Reported and checkable stay two numbers.** `independent_lineages` and
`verifiable_independent_lineages` are different facts, and the whole product
exists to refuse the single confidence figure that would replace them.
"""

from __future__ import annotations

from datetime import datetime
from typing import Generic, TypeVar

from pydantic import BaseModel, ConfigDict, Field

from nqfin.queries.history import RevisionChain
from nqfin.queries.sources import SourceProfile

#: Stated wherever a field is withheld, so a member can tell withheld from
#: missing. "We are not telling you" and "there is nothing" are different facts.
PROTECTED_SOURCE = "PROTECTED_SOURCE"


class CustomerCoverage(BaseModel):
    """What a response does not look at, declared on the response."""

    model_config = ConfigDict(extra="forbid")

    scope: str
    known_gaps: tuple[str, ...] = ()


class CustomerRedaction(BaseModel):
    """One thing withheld, and why."""

    model_config = ConfigDict(extra="forbid")

    field: str
    reason: str


class CustomerEnvelopeCoverage(BaseModel):
    """What a list response does not look at, declared on the response.

    Separate from `CustomerCoverage` and named `summary` rather than `scope`
    because the query layer's own coverage object is carried verbatim and spells
    it that way. Two models with one interface in front of them is not tidiness
    lost — a single mirrored type across both put a blank coverage line under
    every list in the portal, and a blank coverage line reads as "nothing is out
    of scope".
    """

    model_config = ConfigDict(extra="forbid")

    summary: str
    known_gaps: tuple[str, ...]


class CustomerPagination(BaseModel):
    model_config = ConfigDict(extra="forbid")

    next_cursor: str | None
    has_more: bool
    ordered_by: str
    total: int | None = Field(
        default=None,
        description=(
            "Rows the scan matched before the page was cut, or null when the "
            "implementation cannot say. Never estimated: a figure a reader would "
            "take for a count has to be one."
        ),
    )


class CustomerSourceProfile(BaseModel):
    """A source's record, as a member may see it.

    Counts of things that happened, and no score. Ranking sources is an
    editorial judgement this system does not make, and a number here would be
    read as one.
    """

    model_config = ConfigDict(extra="forbid")

    source_ref: str | None = Field(
        description=(
            "Absent for a protected source. Deliberately not a stable pseudonym: "
            "one would let a reader correlate claims back to a single hidden "
            "source, which rebuilds identity out of the thing we withheld."
        )
    )
    display_label: str
    source_type: str
    origin_role: str = Field(
        description="Whether this source did the reporting or passed it along."
    )

    publication_count: int
    correction_count: int

    independent_lineages: int = Field(description="How many independent lineages reported this.")
    verifiable_independent_lineages: int = Field(
        description=(
            "How many of those can actually be checked. Deliberately a second "
            "number: collapsing the two into one confidence figure is the move "
            "this product exists to refuse."
        )
    )

    redacted: bool
    redaction_reason: str | None
    redactions: tuple[CustomerRedaction, ...] = ()

    coverage: CustomerCoverage
    warnings: tuple[str, ...] = ()

    @classmethod
    def from_profile(
        cls, profile: SourceProfile, *, coverage: CustomerCoverage, warnings: tuple[str, ...]
    ) -> CustomerSourceProfile:
        """Project a source profile into what a customer may see.

        Written as an explicit field list rather than a copy-with-exclusions.
        An exclusion list is a promise to remember; a projection cannot leak a
        field nobody wrote down.
        """
        protected = profile.protected
        return cls(
            source_ref=None if protected else str(profile.source_id),
            display_label="Protected source" if protected else str(profile.source_id),
            source_type=profile.directness.value,
            origin_role=("originating" if profile.originating_count else "derivative"),
            publication_count=profile.evidence_count,
            correction_count=profile.corrected_lineage_count,
            independent_lineages=profile.claim_lineage_count,
            # Lineages resting on a source nobody can retrieve are reported and
            # not checkable, so they are subtracted here rather than counted
            # twice.
            verifiable_independent_lineages=max(
                profile.claim_lineage_count - profile.unverifiable_ancestry_count, 0
            ),
            redacted=protected,
            redaction_reason=PROTECTED_SOURCE if protected else None,
            redactions=(
                (
                    CustomerRedaction(field="source_ref", reason=PROTECTED_SOURCE),
                    CustomerRedaction(field="display_label", reason=PROTECTED_SOURCE),
                )
                if protected
                else ()
            ),
            coverage=coverage,
            warnings=warnings,
        )


def _summarise(proposition: object | None) -> str:
    """What a revision asserts, without naming anybody.

    A proposition's endpoints are *mentions* — what a source said, before any
    decision about who it refers to. Publishing those identifiers would let a
    reader correlate claims through an internal key and would leak an editorial
    decision the resolution layer has not made. So the summary is the predicate
    and its validity, and the identity question is answered elsewhere.
    """
    if proposition is None:
        return "no structured proposition recorded"
    predicate = getattr(proposition, "predicate", None)
    label = getattr(predicate, "value", str(predicate)) if predicate else "relationship"
    valid_from = getattr(proposition, "valid_from", None)
    valid_to = getattr(proposition, "valid_to", None)
    if valid_from and valid_to:
        return f"asserts {label} from {valid_from.date()} to {valid_to.date()}"
    if valid_from:
        return f"asserts {label} from {valid_from.date()}"
    return f"asserts {label}"


class CustomerRevisionNode(BaseModel):
    """One revision of a claim."""

    model_config = ConfigDict(extra="forbid")

    revision_id: str
    status: str
    statement_summary: str = Field(
        description="What this revision asserts. Never the raw evidence behind it."
    )
    asserted_at: datetime | None = Field(
        description=(
            "When the relationship this revision asserts began, if it states one. Event clock."
        )
    )
    published_at: datetime | None = Field(
        description=(
            "Not carried by the revision chain today; the chain records supersession "
            "rather than publication. Null here means unrecorded, not unpublished."
        )
    )
    recorded_at: datetime | None = Field(
        description="Not carried by the revision chain today. Null means unrecorded."
    )
    superseded_at: datetime | None
    active_as_of: bool = Field(description="Whether this is the revision in force.")


class CustomerRevisionTransition(BaseModel):
    """One correction, as a move between revisions.

    Carries no reviewer identity and no correction note. Who adjudicated a claim
    is editorial information, and a free-text note is the likeliest place for a
    protected source's name to appear in prose.
    """

    model_config = ConfigDict(extra="forbid")

    from_revision_id: str
    to_revision_id: str
    transition_type: str
    occurred_at: datetime | None
    reason_code: str | None


class CustomerRevisionChain(BaseModel):
    """A claim's whole history, never flattened to its final state.

    Returning only the revision in force would hand a reader a graph with the
    corrections already stripped out, which is the failure the append-only
    design exists to prevent.
    """

    model_config = ConfigDict(extra="forbid")

    claim_id: str
    lineage_id: str = Field(description="The original claim every revision descends from.")
    revision_in_force: str
    nodes: tuple[CustomerRevisionNode, ...]
    transitions: tuple[CustomerRevisionTransition, ...]

    clock_name: str
    as_of: datetime | None
    coverage: CustomerCoverage
    warnings: tuple[str, ...] = ()

    @classmethod
    def from_chain(
        cls,
        chain: RevisionChain,
        *,
        claim_id: str,
        clock_name: str,
        coverage: CustomerCoverage,
        warnings: tuple[str, ...] = (),
    ) -> CustomerRevisionChain:
        nodes = tuple(
            CustomerRevisionNode(
                revision_id=str(step.claim_id),
                status=step.status.value,
                statement_summary=_summarise(step.proposition),
                asserted_at=(step.proposition.valid_from if step.proposition is not None else None),
                published_at=None,
                recorded_at=None,
                superseded_at=step.superseded_at,
                active_as_of=step.in_force,
            )
            for step in chain.steps
        )
        transitions = tuple(
            CustomerRevisionTransition(
                from_revision_id=str(step.claim_id),
                to_revision_id=str(step.successor_claim_id),
                transition_type="SUPERSEDED",
                occurred_at=step.superseded_at,
                reason_code=None,
            )
            for step in chain.steps
            if step.successor_claim_id is not None
        )
        return cls(
            claim_id=claim_id,
            lineage_id=str(chain.original_claim_id),
            revision_in_force=str(chain.revision_in_force),
            nodes=nodes,
            transitions=transitions,
            clock_name=clock_name,
            as_of=None,
            coverage=coverage,
            warnings=warnings,
        )


class CustomerOriginRef(BaseModel):
    """Where something came from, or the fact that we will not say.

    The leak this closes was found by a browser journey rather than by review.
    `FirstAssertion.origin_source_id` and `Lineage.source_ids` are raw
    identifiers, and a claim page returning them handed a member the identifier
    of a **protected** source — one they had never seen and could then match
    across every other claim that source supports.

    Omitting `source_ref` on the source page alone was therefore only half the
    job: a correlation handle reached through the claim endpoint is the same
    handle. Redaction has to happen wherever an identifier is emitted, not
    wherever a source is the subject.
    """

    model_config = ConfigDict(extra="forbid")

    source_ref: str | None
    redacted: bool
    redaction_reason: str | None

    @classmethod
    def of(cls, source_id: object | None, *, protected: bool) -> CustomerOriginRef:
        if source_id is None:
            # A stub origin: something earlier exists and we do not know whose.
            return cls(source_ref=None, redacted=False, redaction_reason=None)
        if protected:
            return cls(source_ref=None, redacted=True, redaction_reason=PROTECTED_SOURCE)
        return cls(source_ref=str(source_id), redacted=False, redaction_reason=None)


class CustomerFirstAssertion(BaseModel):
    """The earliest origin behind a claim, as a member may see it."""

    model_config = ConfigDict(extra="forbid")

    claim_id: str
    origin: CustomerOriginRef
    published_at: datetime
    certainty: str
    republisher_count: int
    #: True when the origin is a stub — earlier reporting exists and nobody can
    #: say whose. Distinct from a redaction, which is a decision.
    attributable: bool


class CustomerLineage(BaseModel):
    """One independent route to a claim.

    Carries a count of sources rather than their identifiers. The count is what
    makes independence legible; the identifiers are what make a protected source
    findable, and only one of those is worth publishing.
    """

    model_config = ConfigDict(extra="forbid")

    source_count: int
    redacted_source_count: int
    earliest_published_at: datetime | None
    verifiable: bool


class CustomerCorroboration(BaseModel):
    """How many independent lineages support a claim, and how many are checkable."""

    model_config = ConfigDict(extra="forbid")

    claim_id: str
    lineages: tuple[CustomerLineage, ...]
    independent_count: int
    verifiable_count: int
    redactions: tuple[CustomerRedaction, ...] = ()


class CustomerContradiction(BaseModel):
    """One piece of evidence pointing against a claim.

    Never filtered for comfort: a retracted denial and a denial made against a
    since-corrected revision both stay, because removing either would erase the
    fact that the claim was once contested.

    What *is* removed is the identity behind the denial. The query row carries
    `source_id` and an `origin_lineage` of root keys unconditionally — it was
    built for an editorial reader — and passing it through published a protected
    source's identifier to any member who opened a claim that source refuted.
    That is the same failure [[CustomerOriginRef]] was written for, on the one
    route the first fix did not reach: a source that *supports* a claim was
    projected, and a source that *contradicts* one was not.
    """

    model_config = ConfigDict(extra="forbid")

    subject_claim_id: str
    origin: CustomerOriginRef
    evidence_ref: str | None = Field(
        description=(
            "Absent when the contradicting source is protected. An evidence "
            "identifier is a handle to a specific thing a hidden source said, "
            "and two of them are enough to place that source at two claims."
        )
    )
    stance: str
    published_at: datetime
    subject_status: str
    subject_confidence: float

    active: bool = Field(description="False when the contradicting evidence has been retracted.")
    against_superseded_revision: bool = Field(
        description=(
            "True when this contradicts a revision that has since been corrected. "
            "It stays attributed to the revision it was made against; re-pointing "
            "it at the successor would attribute a denial to a statement nobody saw."
        )
    )

    origin_lineage_count: int = Field(
        description="How many independent origins stand behind this contradiction."
    )
    redacted_lineage_count: int = Field(
        description="How many of those are withheld. Counts, never the root keys themselves."
    )
    verifiable_origin: bool = Field(
        description="False when every origin traces to something NQ-FIN cannot reach."
    )

    reason: str
    redactions: tuple[CustomerRedaction, ...] = ()


class CustomerSearchEntityRow(BaseModel):
    """One search candidate. Never an identification.

    `auto_selectable` is carried verbatim from the resolver. A client may open a
    row unprompted only when it is true, and no tier changes it: a mononym is
    unanswerable for an Enterprise member exactly as it is for a Free one.
    """

    model_config = ConfigDict(extra="forbid")

    entity_id: str
    display_name: str
    kind: str
    match_type: str
    auto_selectable: bool
    requires_context: bool
    resolution_status: str
    matched_on: str = Field(
        description=(
            "The recorded string this query actually hit. Without it a reader "
            "cannot tell a canonical name from a decade-old alias."
        )
    )


class CustomerEntityRelationshipRow(BaseModel):
    """One projected relationship, current or historical.

    Shared by the two relationship routes because they return the same shape
    from the same projection — one asks for the interval in force and the other
    for a window of them. A second identical model per route would be ceremony,
    and the two counts below are the reason a single model is safe to share:
    they are what the row is *for*.
    """

    model_config = ConfigDict(extra="forbid")

    relationship: str
    subject_entity_id: str
    object_entity_id: str

    valid_from: datetime | None
    valid_to: datetime | None = Field(
        description="Null means the interval is open, not that it ended and nobody said when."
    )
    asserted_at: datetime
    recorded_at: datetime
    confirmed_at: datetime = Field(
        description=(
            "When the justifying claim reached CONFIRMED_FACT. Answers what was "
            "believed last Tuesday — not when the relationship began."
        )
    )

    justifying_claim_ids: tuple[str, ...] = Field(
        description="Every live, unsuperseded, confirmed claim supporting this edge."
    )
    independent_lineages: int = Field(
        description=(
            "How many independent evidential lineages support it. Deliberately a "
            "second number: three confirmed claims tracing to one press release "
            "are three claims and one lineage, and a reader given only the claim "
            "count would read that as three-way corroboration."
        )
    )
    confidence: float


class CustomerEntityClaimRow(BaseModel):
    """A claim reaching an entity through a proposition endpoint.

    No `explanation`. The query row carries one, and its steps are safe today —
    a claim id, a predicate, a status — but it is a free-form list of
    `(kind, id, detail)` triples that any future family may extend, and a
    passthrough of one publishes whatever the next author puts in it. What the
    explanation says is already stated by the fields here.
    """

    model_config = ConfigDict(extra="forbid")

    claim_id: str
    statement: str
    status: str
    predicate: str
    role: str = Field(
        description=(
            "`subject` or `object` — which end of the relationship this entity is. "
            "Conflating the two would answer 'who does this club employ' with "
            "everyone who employs it."
        )
    )
    counterpart_entity_id: str | None
    valid_from: datetime | None
    valid_to: datetime | None
    recorded_at: datetime
    superseded: bool


# --------------------------------------------------------------- the envelope


#: A row a customer may be shown. Bounded to `BaseModel`, so a query-layer
#: dataclass is not one — which is what makes "every envelope carries projected
#: rows" a thing the type checker enforces rather than a convention.
RowT = TypeVar("RowT", bound=BaseModel, covariant=True)


class CustomerEnvelopeBase(BaseModel, Generic[RowT]):
    """Everything a customer list response carries.

    Generic in its row type and subclassed once per route, so each response has
    a name a reader can look up *and* a pinned row shape. The alternative — one
    envelope with `rows: tuple[Any, ...]` — is what this replaces: FastAPI
    cannot describe `Any`, so the published contract declared an array with no
    item schema, every row model was invisible to it, and the frontend narrowed
    by hand against whatever happened to arrive.

    The last three fields exist so a member can tell a *narrow* answer from an
    *empty* one. "You are seeing this much because of your tier" and "there is
    nothing here" are different facts, and a product that conflates them looks
    emptier than its graph is — while quietly teaching members that absence is
    evidence.
    """

    model_config = ConfigDict(extra="forbid")

    rows: tuple[RowT, ...]
    clock_name: str
    as_of: datetime | None
    coverage: CustomerEnvelopeCoverage
    pagination: CustomerPagination
    warnings: tuple[str, ...] = Field(
        description=(
            "Never filtered by tier. A member seeing a reduced view needs these "
            "more than a member seeing everything, not less."
        )
    )
    redactions: tuple[CustomerRedaction, ...] = Field(
        default=(),
        description=(
            "What was withheld across these rows, so withheld is distinguishable "
            "from missing without reading every row to find out."
        ),
    )

    membership_tier: str
    capability_applied: str
    redaction_policy: str


class CustomerEntityRelationshipsOut(CustomerEnvelopeBase[CustomerEntityRelationshipRow]):
    pass


class CustomerEntityClaimsOut(CustomerEnvelopeBase[CustomerEntityClaimRow]):
    pass


class CustomerFirstAssertionOut(CustomerEnvelopeBase[CustomerFirstAssertion]):
    pass


class CustomerCorroborationOut(CustomerEnvelopeBase[CustomerCorroboration]):
    pass


class CustomerContradictionsOut(CustomerEnvelopeBase[CustomerContradiction]):
    pass


class CustomerSearchOut(BaseModel):
    """Search answers a different question and carries a different shape.

    Not an envelope: there is no clock, no cursor and no coverage statement to
    make, because a name lookup is not a read of the graph over an interval.
    Forcing it into the envelope would require inventing all three.
    """

    model_config = ConfigDict(extra="forbid")

    query: str
    entities: tuple[CustomerSearchEntityRow, ...]
    ambiguous: bool = Field(
        description=(
            "True when any candidate is not auto-selectable. Stated rather than "
            "left for a client to infer from the rows."
        )
    )
    warnings: tuple[str, ...]
    categories_searched: tuple[str, ...]
    membership_tier: str
    capability_applied: str
    redaction_policy: str


class CustomerSourceOut(BaseModel):
    """A source page, with every field named rather than passed through.

    The profile is a *projection*: it carries what a customer may see and cannot
    carry anything else. A passthrough would publish the next field somebody adds
    to `SourceProfile` to every member, with nothing failing.
    """

    model_config = ConfigDict(extra="forbid")

    profile: CustomerSourceProfile
    membership_tier: str
    capability_applied: str
    redaction_policy: str
    reputation_note: str


#: Fields no customer-safe model may ever carry.
#:
#: Enforced by a test over every model in this module rather than by review, so
#: adding one is a build failure rather than something a reader has to notice.
FORBIDDEN_FIELDS = frozenset(
    {
        "name",
        "publisher",
        "url",
        "external_ref",
        "external_reference",
        "raw_evidence",
        "evidence_payload",
        "protected_identifier",
        "reviewer",
        "reviewer_id",
        "correction_note",
        "notes",
        # Raw identifiers the query rows carry and no customer model may.
        "source_id",
        "source_ids",
        "origin_source_id",
        "root_keys",
        "origin_lineage",
        "contradicting_evidence_id",
    }
)


__all__ = [
    "FORBIDDEN_FIELDS",
    "PROTECTED_SOURCE",
    "CustomerContradiction",
    "CustomerContradictionsOut",
    "CustomerCorroboration",
    "CustomerCorroborationOut",
    "CustomerCoverage",
    "CustomerEntityClaimRow",
    "CustomerEntityClaimsOut",
    "CustomerEntityRelationshipRow",
    "CustomerEntityRelationshipsOut",
    "CustomerEnvelopeBase",
    "CustomerEnvelopeCoverage",
    "CustomerFirstAssertion",
    "CustomerFirstAssertionOut",
    "CustomerLineage",
    "CustomerOriginRef",
    "CustomerPagination",
    "CustomerRedaction",
    "CustomerRevisionChain",
    "CustomerRevisionNode",
    "CustomerRevisionTransition",
    "CustomerSearchEntityRow",
    "CustomerSearchOut",
    "CustomerSourceOut",
    "CustomerSourceProfile",
]

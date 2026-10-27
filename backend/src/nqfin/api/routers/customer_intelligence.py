"""Football intelligence for members, deliberately narrower than the real thing.

A separate router rather than a permission flag on the editorial one, because
the two audiences differ in what they may be *told*, not only in what they may
do. A flag would leave every internal route one missing check away from a
customer, and the check would live in ten places. Here there are nine routes, and
a customer session can reach nothing else — the internal family requires a
`Principal`, which a customer session cannot produce.

Three properties this module holds, each with a test that fails if it stops
being true:

* **Tier changes scope, never truth.** A contested claim is contested for a Free
  member and for an Enterprise one. Membership decides how much of a record is
  returned and how many rows at a time; it never touches what the record says.
* **No tier unlocks a protected source.** Redaction is not a feature anybody
  buys. Paying more must never purchase the thing a source was promised.
* **Warnings and coverage survive every reduction.** A member seeing less needs
  *more* statement about the edges of it, not less — otherwise a narrow answer
  is indistinguishable from an empty world.

Redaction itself is not implemented here. The query layer never holds a
protected source's name, so there is nothing at this boundary to strip; that is
a structural property of `sources.py` and this router inherits it rather than
re-earning it.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Annotated, Any, TypeVar

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from nqfin.api.customer_schemas import (
    PROTECTED_SOURCE,
    CustomerContradiction,
    CustomerContradictionsOut,
    CustomerCorroboration,
    CustomerCorroborationOut,
    CustomerCoverage,
    CustomerEntityClaimRow,
    CustomerEntityClaimsOut,
    CustomerEntityRelationshipRow,
    CustomerEntityRelationshipsOut,
    CustomerEnvelopeBase,
    CustomerEnvelopeCoverage,
    CustomerFirstAssertion,
    CustomerFirstAssertionOut,
    CustomerLineage,
    CustomerOriginRef,
    CustomerPagination,
    CustomerRedaction,
    CustomerRevisionChain,
    CustomerSearchEntityRow,
    CustomerSearchOut,
    CustomerSourceOut,
    CustomerSourceProfile,
)
from nqfin.api.deps import AppState
from nqfin.api.routers.customers import CustomerDep, StateDep
from nqfin.api.routers.intelligence import _projection
from nqfin.customers.intelligence_policy import (
    REDACTION_POLICY,
    IntelligenceCapability,
    effective_limit,
    scope_for,
)
from nqfin.customers.models import MembershipTier
from nqfin.domain.errors import CyclicProvenanceError, UnknownNodeError
from nqfin.domain.ids import ClaimId, SourceId, SourceRootKey
from nqfin.domain.independence import resolve_source_root
from nqfin.entities.catalogue import search_catalogue
from nqfin.entities.models import EntityId, EntityKind
from nqfin.queries import claims as claims_q
from nqfin.queries import history as history_q
from nqfin.queries import provenance as provenance_q
from nqfin.queries import relationships as relationships_q
from nqfin.queries import search as search_q
from nqfin.queries import sources as sources_q
from nqfin.queries.results import Clock, QueryResult
from nqfin.relationships.models import RelationshipEdge

#: How far back a relationship history reaches when the caller names no window.
#: Stated on the response rather than left implicit, because an unbounded read
#: means "whatever the projection happens to hold" and that changes over time.
DEFAULT_HISTORY_DAYS = 3650

router = APIRouter(prefix="/v1/customer-intelligence", tags=["customer-intelligence"])


def _deny(capability: IntelligenceCapability, tier: MembershipTier) -> HTTPException:
    """Refuse, and say which tier decides it.

    Named rather than generic: a member told only "forbidden" cannot tell a
    permission problem from a fault, and the one thing they can act on is
    knowing that a different tier answers this.
    """
    return HTTPException(
        status_code=403,
        detail={
            "code": "INTELLIGENCE_CAPABILITY_NOT_IN_TIER",
            "detail": (
                f"{capability.value} is not included in the {tier.value} membership. "
                "The record is unchanged; this is a limit on what is returned, not on what is true."
            ),
            "capability": capability.value,
            "membership_tier": tier.value,
        },
    )


def _require(customer: CustomerDep, capability: IntelligenceCapability) -> None:
    if not scope_for(customer.tier).allows(capability):
        raise _deny(capability, customer.tier)


EnvelopeT = TypeVar("EnvelopeT", bound=CustomerEnvelopeBase[BaseModel])


def _envelope(
    model: type[EnvelopeT],
    result: QueryResult[Any],
    rows: Sequence[BaseModel],
    *,
    customer: CustomerDep,
    capability: IntelligenceCapability,
    warnings: tuple[str, ...] = (),
    redactions: tuple[CustomerRedaction, ...] = (),
) -> EnvelopeT:
    """Wrap projected rows in the envelope a route declares.

    `rows` is required and typed `Sequence[BaseModel]`, which is the whole point
    of this signature. The previous version defaulted to passing the query rows
    straight through when a caller supplied nothing — and that default is
    exactly how two families published a protected source's identifier: the
    author of a new route had to *remember* to project. There is now no
    expression that reaches this function with an unprojected row, because a
    query row is a dataclass and mypy rejects it here.
    """
    ordered = result.page.ordered_by
    return model(
        rows=tuple(rows),
        clock_name=ordered.value if isinstance(ordered, Clock) else str(ordered),
        as_of=result.as_of,
        # Carried verbatim from the query's own declaration. Coverage is what a
        # family does *not* look at, and a facade that summarised it in its own
        # words would be the second description that drifts.
        coverage=CustomerEnvelopeCoverage(
            summary=result.coverage.scope,
            known_gaps=result.coverage.describe(),
        ),
        pagination=CustomerPagination(
            next_cursor=result.page.cursor,
            has_more=result.page.has_more,
            ordered_by=str(ordered),
            total=result.page.total,
        ),
        # Never filtered by tier. A member seeing a reduced view needs the
        # warnings more than a member seeing everything, not less.
        warnings=tuple(warnings),
        redactions=redactions,
        membership_tier=customer.tier.value,
        capability_applied=capability.value,
        redaction_policy=REDACTION_POLICY,
    )


def _withheld(
    rows: Sequence[CustomerContradiction] | Sequence[CustomerFirstAssertion],
) -> tuple[CustomerRedaction, ...]:
    """What these rows withheld, stated once on the envelope.

    So a reader can tell "nothing was hidden" from "something was" without
    inspecting every row — which is the same reason a redaction is named on the
    row rather than the field simply being absent.
    """
    if not any(row.origin.redacted for row in rows):
        return ()
    return (CustomerRedaction(field="rows[].origin.source_ref", reason=PROTECTED_SOURCE),)


def _is_protected(state: AppState, source_id: object | None) -> bool:
    """Whether an identifier belongs to a source that must not be named.

    Looked up per identifier rather than trusted from the row, because the rows
    these routes return were built for an editorial audience and carry the
    identifier unconditionally.
    """
    if source_id is None:
        return False
    source = state.graph.sources.get(SourceId(str(source_id)))
    return bool(source is not None and source.protected)


def _protected_roots(state: AppState) -> frozenset[SourceRootKey]:
    """The independence keys that stand for a protected origin.

    A root key is not a source identifier — it collapses a relay chain and then
    an organisation — so `_is_protected` cannot answer for one. Derived through
    the same resolver the independence layer uses rather than by re-deriving the
    `org:`/`src:` spelling here, because two implementations of one key format
    diverge and the divergence is silent: lineages would simply stop counting as
    redacted.
    """
    roots: set[SourceRootKey] = set()
    for source in state.graph.sources.values():
        if not source.protected:
            continue
        try:
            roots.add(resolve_source_root(source.id, state.graph.sources))
        except (UnknownNodeError, CyclicProvenanceError):
            # An unresolvable chain is a graph fault, not a licence to publish.
            # It is left out of the *set* and handled by the caller, which
            # withholds every root key regardless of what this returns.
            continue
    return frozenset(roots)


LimitQ = Annotated[int | None, Query(ge=1, le=250, description="Clamped to the tier's ceiling.")]
CursorQ = Annotated[str | None, Query(max_length=400)]


# ------------------------------------------------------------------ search


@router.get("/search", response_model=CustomerSearchOut)
def customer_search(
    customer: CustomerDep,
    state: StateDep,
    query: Annotated[str, Query(min_length=1, max_length=200)],
    kind: Annotated[EntityKind | None, Query()] = None,
    context: Annotated[str | None, Query(max_length=200)] = None,
    limit: LimitQ = None,
) -> CustomerSearchOut:
    """Candidates matching a name. Never an answer to "who is this".

    Ambiguity survives the facade unchanged. A search that refuses to identify
    somebody must keep refusing for a paying member: the reason a mononym is not
    auto-selectable is that the evidence does not distinguish two people, and no
    membership tier changes that.
    """
    _require(customer, IntelligenceCapability.SEARCH)
    scope = scope_for(customer.tier)

    result = search_q.entity_search(
        search_catalogue(state.entities),
        query,
        kind=kind,
        context=context,
        limit=effective_limit(customer.tier, limit),
    )
    rows = tuple(
        CustomerSearchEntityRow(
            entity_id=str(row.entity_id),
            display_name=row.canonical_name,
            kind=row.entity_kind.value,
            match_type=row.match_type.value,
            auto_selectable=row.auto_selectable,
            requires_context=row.requires_context,
            resolution_status=row.resolution_status.value,
            # The string actually hit. Without it a reader cannot tell whether a
            # name matched a canonical form or a decade-old alias.
            matched_on=row.matched_on,
        )
        for row in result.rows
    )
    return CustomerSearchOut(
        query=query,
        entities=rows,
        # Any candidate that is not auto-selectable makes this an ambiguous
        # answer, and the flag is stated rather than left for a client to infer.
        ambiguous=any(not row.auto_selectable for row in rows),
        warnings=tuple(search_q.search_warnings(result)),
        categories_searched=tuple(sorted(scope.search_categories)),
        membership_tier=customer.tier.value,
        capability_applied=IntelligenceCapability.SEARCH.value,
        redaction_policy=REDACTION_POLICY,
    )


# ------------------------------------------------------------------ entities


def _entity(state: AppState, entity_id: str) -> EntityId:
    """Resolve to canonical identity, so an alias and the entity it merged into
    answer the same question."""
    try:
        return state.entities.canonical_id(EntityId(entity_id))
    except (UnknownNodeError, KeyError) as error:
        raise HTTPException(
            status_code=404,
            detail={"code": "ENTITY_NOT_FOUND", "detail": "no entity with that identifier"},
        ) from error


def _relationship(row: RelationshipEdge) -> CustomerEntityRelationshipRow:
    """Project a projected edge. Carries no source identifier of any kind — an
    edge is justified by claims, and the sources behind those claims are reached
    through the claim families, where the redaction lives."""
    return CustomerEntityRelationshipRow(
        relationship=row.relationship.value,
        subject_entity_id=str(row.subject_id),
        object_entity_id=str(row.object_id),
        valid_from=row.valid_from,
        valid_to=row.valid_to,
        asserted_at=row.asserted_at,
        recorded_at=row.recorded_at,
        confirmed_at=row.confirmed_at,
        justifying_claim_ids=tuple(str(claim_id) for claim_id in row.justifying_claim_ids),
        independent_lineages=row.independent_lineages,
        confidence=row.confidence,
    )


@router.get("/entities/{entity_id}", response_model=CustomerEntityRelationshipsOut)
def entity_overview(
    entity_id: str, customer: CustomerDep, state: StateDep, limit: LimitQ = None
) -> CustomerEntityRelationshipsOut:
    """An entity's current relationships. Resolved to canonical identity first,
    so an alias and the entity it merged into answer the same."""
    _require(customer, IntelligenceCapability.ENTITY_OVERVIEW)
    canonical = _entity(state, entity_id)
    # `as_of` is required by the query and echoed on the response. "Current" is
    # meaningless without saying current *when*, and a read that silently used
    # the wall clock would give two callers different answers with nothing in
    # either explaining why.
    result = relationships_q.current_relationships(
        _projection(state),
        canonical,
        as_of=state.clock(),
        limit=effective_limit(customer.tier, limit),
    )
    return _envelope(
        CustomerEntityRelationshipsOut,
        result,
        [_relationship(row) for row in result.rows],
        customer=customer,
        capability=IntelligenceCapability.ENTITY_OVERVIEW,
    )


@router.get("/entities/{entity_id}/relationships", response_model=CustomerEntityRelationshipsOut)
def entity_relationships(
    entity_id: str,
    customer: CustomerDep,
    state: StateDep,
    history: Annotated[bool, Query(description="Include superseded intervals.")] = False,
    since: Annotated[
        datetime | None,
        Query(
            description=(
                "Start of the history window. Defaults to ten years back; the "
                "window actually used is stated on the response."
            )
        ),
    ] = None,
    limit: LimitQ = None,
) -> CustomerEntityRelationshipsOut:
    _require(customer, IntelligenceCapability.RELATIONSHIP_SUMMARY)
    if history:
        _require(customer, IntelligenceCapability.RELATIONSHIP_HISTORY)
    canonical = _entity(state, entity_id)
    size = effective_limit(customer.tier, limit)
    build = _projection(state)
    now = state.clock()
    if history:
        # The window is stated rather than implied. A history read with no
        # bounds would quietly mean "whatever the projection happens to hold",
        # which changes as the projection grows.
        window_start = since or now - timedelta(days=DEFAULT_HISTORY_DAYS)
        result = relationships_q.historical_relationships(
            build, canonical, start=window_start, end=now, limit=size
        )
    else:
        result = relationships_q.current_relationships(build, canonical, as_of=now, limit=size)
    return _envelope(
        CustomerEntityRelationshipsOut,
        result,
        [_relationship(row) for row in result.rows],
        customer=customer,
        capability=IntelligenceCapability.RELATIONSHIP_HISTORY
        if history
        else IntelligenceCapability.RELATIONSHIP_SUMMARY,
    )


@router.get("/entities/{entity_id}/claims", response_model=CustomerEntityClaimsOut)
def entity_claims(
    entity_id: str, customer: CustomerDep, state: StateDep, limit: LimitQ = None
) -> CustomerEntityClaimsOut:
    _require(customer, IntelligenceCapability.CLAIMS)
    canonical = _entity(state, entity_id)
    result = claims_q.proposition_claims_for_entity(
        state.graph,
        state.entities.resolution_summaries(),
        canonical,
        limit=effective_limit(customer.tier, limit),
    )
    rows = [
        CustomerEntityClaimRow(
            claim_id=str(row.claim_id),
            statement=row.statement,
            status=row.status.value,
            predicate=row.predicate.value,
            role=row.role,
            counterpart_entity_id=(
                None if row.counterpart_entity_id is None else str(row.counterpart_entity_id)
            ),
            valid_from=row.valid_from,
            valid_to=row.valid_to,
            recorded_at=row.recorded_at,
            superseded=row.superseded,
        )
        for row in result.rows
    ]
    return _envelope(
        CustomerEntityClaimsOut,
        result,
        rows,
        customer=customer,
        capability=IntelligenceCapability.CLAIMS,
    )


# ------------------------------------------------------------------- claims


def _claim(state: AppState, claim_id: str) -> ClaimId:
    try:
        state.graph.claim(ClaimId(claim_id))
    except UnknownNodeError as error:
        raise HTTPException(
            status_code=404,
            detail={"code": "CLAIM_NOT_FOUND", "detail": "no claim with that identifier"},
        ) from error
    return ClaimId(claim_id)


@router.get("/claims/{claim_id}", response_model=CustomerFirstAssertionOut)
def claim_detail(
    claim_id: str, customer: CustomerDep, state: StateDep, limit: LimitQ = None
) -> CustomerFirstAssertionOut:
    """Who first asserted this, and through how many lineages.

    The two lineage counts stay separate. "Reported through three lineages" and
    "independently checkable through one" are different facts, and collapsing
    them into a single confidence number is the move this whole product exists
    to refuse.
    """
    _require(customer, IntelligenceCapability.PROVENANCE)
    _claim(state, claim_id)
    result = provenance_q.first_assertions(
        state.graph, as_of=None, limit=effective_limit(customer.tier, limit)
    )
    # Projected, never passed through. The row carries `origin_source_id`
    # unconditionally; emitting it handed a member the identifier of a protected
    # source they had never seen, and a handle to match it across every other
    # claim it supports.
    rows = tuple(
        CustomerFirstAssertion(
            claim_id=str(row.claim_id),
            origin=CustomerOriginRef.of(
                row.origin_source_id, protected=_is_protected(state, row.origin_source_id)
            ),
            published_at=row.published_at,
            certainty=row.certainty.value,
            republisher_count=row.republisher_count,
            attributable=row.origin_source_id is not None,
        )
        for row in result.rows
    )
    return _envelope(
        CustomerFirstAssertionOut,
        result,
        rows,
        customer=customer,
        capability=IntelligenceCapability.PROVENANCE,
        redactions=_withheld(rows),
    )


@router.get("/claims/{claim_id}/corroboration", response_model=CustomerCorroborationOut)
def claim_corroboration(
    claim_id: str, customer: CustomerDep, state: StateDep, limit: LimitQ = None
) -> CustomerCorroborationOut:
    _require(customer, IntelligenceCapability.CORROBORATION)
    detail = provenance_q.corroboration_detail(state.graph, _claim(state, claim_id))
    lineages = tuple(
        CustomerLineage(
            # Counts, not identifiers. The count is what makes independence
            # legible; the identifiers are what make a protected source findable.
            source_count=len(lineage.source_ids),
            redacted_source_count=sum(1 for sid in lineage.source_ids if _is_protected(state, sid)),
            earliest_published_at=lineage.earliest_published_at,
            verifiable=lineage.verifiable,
        )
        for lineage in detail.lineages
    )
    withheld = sum(line.redacted_source_count for line in lineages)
    redactions = (
        (CustomerRedaction(field="rows[].lineages[].source_ids", reason=PROTECTED_SOURCE),)
        if withheld
        else ()
    )
    projected = CustomerCorroboration(
        claim_id=str(detail.claim_id),
        lineages=lineages,
        independent_count=detail.independent_count,
        verifiable_count=detail.verifiable_count,
        redactions=redactions,
    )
    # Reported and checkable are different facts and stay different fields. A
    # single confidence number here would be the collapse this product refuses.
    return CustomerCorroborationOut(
        rows=(projected,),
        clock_name=Clock.INGESTION.value,
        as_of=None,
        coverage=CustomerEnvelopeCoverage(
            summary=(
                "Corroboration is computed from evidence ancestry, not from a count of reports."
            ),
            known_gaps=(
                "Lineages resting on sources NQ-FIN cannot retrieve are counted as reported "
                "and not as independently checkable.",
            ),
        ),
        pagination=CustomerPagination(next_cursor=None, has_more=False, ordered_by="none", total=1),
        warnings=(),
        redactions=redactions,
        membership_tier=customer.tier.value,
        capability_applied=IntelligenceCapability.CORROBORATION.value,
        redaction_policy=REDACTION_POLICY,
    )


@router.get("/claims/{claim_id}/contradictions", response_model=CustomerContradictionsOut)
def claim_contradictions(
    claim_id: str, customer: CustomerDep, state: StateDep, limit: LimitQ = None
) -> CustomerContradictionsOut:
    """What contradicts this claim.

    Never filtered for comfort. A contested claim shown as settled because the
    audience is consumer-facing would be the product asserting more than it
    knows, in the surface least able to check it.
    """
    _require(customer, IntelligenceCapability.CONTRADICTIONS)
    result = history_q.contradictions_for_claim(
        state.graph,
        _claim(state, claim_id),
        as_of=None,
        limit=effective_limit(customer.tier, limit),
    )
    protected_roots = _protected_roots(state)
    rows = tuple(_contradiction(state, row, protected_roots) for row in result.rows)
    return _envelope(
        CustomerContradictionsOut,
        result,
        rows,
        customer=customer,
        capability=IntelligenceCapability.CONTRADICTIONS,
        redactions=_withheld(rows),
    )


def _contradiction(
    state: AppState, row: history_q.Contradiction, protected_roots: frozenset[SourceRootKey]
) -> CustomerContradiction:
    """Project a contradiction, withholding the identity that made it.

    Root keys are withheld for every contradiction rather than only protected
    ones. A key is an internal address for an origin, and publishing them for
    ordinary sources would let a reader subtract: the one claim whose lineage
    list is shorter than its count is the one with something hidden behind it.
    """
    protected = _is_protected(state, row.source_id)
    withheld = sum(1 for root in row.origin_lineage if root in protected_roots)
    return CustomerContradiction(
        subject_claim_id=str(row.subject_claim_id),
        origin=CustomerOriginRef.of(row.source_id, protected=protected),
        evidence_ref=None if protected else str(row.contradicting_evidence_id),
        stance=row.stance.value,
        published_at=row.published_at,
        subject_status=row.subject_status.value,
        subject_confidence=row.subject_confidence,
        active=row.active,
        against_superseded_revision=row.against_superseded_revision,
        origin_lineage_count=len(row.origin_lineage),
        redacted_lineage_count=withheld,
        verifiable_origin=row.verifiable_origin,
        reason=row.reason,
        redactions=(
            (
                CustomerRedaction(field="origin.source_ref", reason=PROTECTED_SOURCE),
                CustomerRedaction(field="evidence_ref", reason=PROTECTED_SOURCE),
            )
            if protected
            else ()
        ),
    )


@router.get("/claims/{claim_id}/supersession", response_model=CustomerRevisionChain)
def claim_supersession(
    claim_id: str, customer: CustomerDep, state: StateDep
) -> CustomerRevisionChain:
    _require(customer, IntelligenceCapability.SUPERSESSION)
    chain = history_q.claim_revision_chain(state.graph, _claim(state, claim_id))
    return CustomerRevisionChain.from_chain(
        chain,
        claim_id=claim_id,
        clock_name=Clock.INGESTION.value,
        coverage=CustomerCoverage(
            scope="every revision of this claim, oldest first",
            known_gaps=(
                "A correction recorded outside NQ-FIN does not appear here.",
                "Who adjudicated a revision is editorial information and is not returned.",
            ),
        ),
    )


# ------------------------------------------------------------------ sources


@router.get("/sources/{source_id}", response_model=CustomerSourceOut)
def source_detail(source_id: str, customer: CustomerDep, state: StateDep) -> CustomerSourceOut:
    """A source's publication and correction history.

    No reputation score, for members or anybody else. Ranking sources is an
    editorial judgement this system does not make, and a number here would be
    read as one.
    """
    _require(customer, IntelligenceCapability.SOURCE_HISTORY)
    identifier = SourceId(source_id)
    if identifier not in state.graph.sources:
        raise HTTPException(
            status_code=404,
            detail={"code": "SOURCE_NOT_FOUND", "detail": "no source with that identifier"},
        )
    profile = sources_q.source_profile(state.graph, identifier)
    return CustomerSourceOut(
        profile=CustomerSourceProfile.from_profile(
            profile,
            coverage=CustomerCoverage(
                scope="publication and correction history recorded in NQ-FIN",
                known_gaps=(
                    "Anything this source published that NQ-FIN never ingested is absent.",
                ),
            ),
            warnings=tuple(sources_q.profile_warnings(profile)),
        ),
        membership_tier=customer.tier.value,
        capability_applied=IntelligenceCapability.SOURCE_HISTORY.value,
        redaction_policy=REDACTION_POLICY,
        reputation_note=(
            "Publication and correction history only. NQ-FIN does not score or rank sources."
        ),
    )


__all__ = ["router"]

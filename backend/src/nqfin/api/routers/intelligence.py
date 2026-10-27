"""The Football Intelligence Read API.

Every completed M5.2 query family, published under ``/v1/intelligence``. All
routes are ``GET``, all require an authenticated principal, and none writes.

**The route layer assembles; the query layer stays pure.** Query functions
receive plain data — a materialised :class:`ProjectionBuild`, mappings, sequences
— and never a registry or a store. That is not tidiness: a resolver reachable
from a query is a resolver reachable from everything downstream of it, and the
boundary invariant from M5.1.1 fails if a query module can hold one. Assembly
happens here, where holding a registry is already permitted.

**Nothing rebuilds a projection during a request.** The build is read from
application state. Rebuilding would make an answer depend on resolution state
and wall-clock decay at read time, so two readers a second apart would get
different edges and different confidence with nothing in either response
explaining why. A missing snapshot is an error, not a reason to build one.

**No clock is defaulted.** ``as_of`` is required wherever the answer depends on
time. "Current" is meaningless without saying current *when*, and a silent wall
clock would give two callers different answers with nothing in either response
accounting for the difference.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Annotated, Any, TypedDict, TypeVar

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from nqfin.api.deps import AppState, get_state
from nqfin.api.internal_schemas import (
    InternalBlockedProjectionsOut,
    InternalClaimCategoryOut,
    InternalContradictionsOut,
    InternalCorroborationOut,
    InternalCoverage,
    InternalEntityCategoryOut,
    InternalEntitySearchOut,
    InternalEnvelopeBase,
    InternalFirstAssertionsOut,
    InternalGlobalSearchOut,
    InternalPagination,
    InternalPendingMentionsOut,
    InternalPropositionClaimsOut,
    InternalRankedPagination,
    InternalRelationshipCategoryOut,
    InternalRelationshipExplanationOut,
    InternalRelationshipsOut,
    InternalSourceCategoryOut,
    InternalSourceClaimsOut,
    InternalSourceDetailOut,
    InternalSupersessionOut,
    blocked_projection_row,
    claim_row,
    contradiction_row,
    corroboration_row,
    first_assertion_row,
    pending_mention_row,
    relationship_explanation_row,
    relationship_row,
    revision_chain_row,
    search_claim_row,
    search_entity_row,
    search_relationship_row,
    search_source_row,
    source_claim_row,
    source_history,
)
from nqfin.api.schemas import SourceOut
from nqfin.auth.dependencies import requires
from nqfin.auth.policy import Operation
from nqfin.auth.principal import Principal
from nqfin.domain.enums import Stance, TruthStatus
from nqfin.domain.errors import UnknownNodeError
from nqfin.domain.ids import ClaimId, MentionId, SourceId
from nqfin.entities.catalogue import search_catalogue
from nqfin.entities.models import EntityId, EntityKind, Resolution
from nqfin.queries import claims as claims_q
from nqfin.queries import discovery as discovery_q
from nqfin.queries import editorial as editorial_q
from nqfin.queries import history as history_q
from nqfin.queries import provenance as provenance_q
from nqfin.queries import relationships as relationships_q
from nqfin.queries import search as search_q
from nqfin.queries import sources as sources_q
from nqfin.queries.discovery import SearchCategory
from nqfin.queries.results import Clock, Coverage, Ordering, QueryResult

router = APIRouter(prefix="/v1/intelligence", tags=["Football Intelligence Read API"])

StateDep = Annotated[AppState, Depends(get_state)]
ReadDep = Annotated[Principal, Depends(requires(Operation.READ))]

#: Largest page a caller may ask for. Bounded so a single request cannot walk
#: the whole graph and call it pagination.
MAX_PAGE_SIZE = 200

LimitDep = Annotated[int, Query(ge=1, le=MAX_PAGE_SIZE, description="Rows per page.")]
CursorDep = Annotated[
    str | None,
    Query(description="Opaque keyset cursor from a previous response's next_cursor."),
]


class ErrorCode:
    """Stable machine-readable failures.

    Codes rather than prose because a client has to branch on them, and raw
    exception text would leak storage detail into a contract callers depend on.
    """

    ENTITY_NOT_FOUND = "ENTITY_NOT_FOUND"
    CLAIM_NOT_FOUND = "CLAIM_NOT_FOUND"
    RELATIONSHIP_NOT_FOUND = "RELATIONSHIP_NOT_FOUND"
    INVALID_CURSOR = "INVALID_CURSOR"
    INVALID_INTERVAL = "INVALID_INTERVAL"
    AS_OF_REQUIRED = "AS_OF_REQUIRED"
    PROJECTION_SNAPSHOT_UNAVAILABLE = "PROJECTION_SNAPSHOT_UNAVAILABLE"
    RESOLUTION_DATA_UNAVAILABLE = "RESOLUTION_DATA_UNAVAILABLE"
    ORDERING_MISMATCH = "ORDERING_MISMATCH"
    SOURCE_NOT_FOUND = "SOURCE_NOT_FOUND"


def _fail(code: str, http_status: int, detail: str) -> HTTPException:
    return HTTPException(status_code=http_status, detail={"code": code, "detail": detail})


EnvelopeT = TypeVar("EnvelopeT", bound=InternalEnvelopeBase[BaseModel])


def _envelope(
    model: type[EnvelopeT],
    result: QueryResult[Any],
    rows: Sequence[BaseModel],
    *,
    warnings: tuple[str, ...] = (),
) -> EnvelopeT:
    """Wrap projected rows in the envelope a route declares.

    `rows` is required and typed `Sequence[BaseModel]`. The version this
    replaces read `result.rows` itself, so every route published whatever the
    query layer happened to hold and the contract said `items: {}` — an array
    of anything. There is now no expression that reaches this function with an
    unprojected row, because a query row is a dataclass and mypy rejects it.
    """
    ordered_by = result.page.ordered_by
    if not isinstance(ordered_by, Clock):
        # This envelope's field is named `clock_name` and callers read it as one.
        # A relevance-ranked result routed through here would publish
        # "relevance" where a client expects a clock, or — worse, once someone
        # coerces it — a clock name that was never the ordering. Discovery has
        # its own envelope for exactly this reason.
        raise _fail(
            ErrorCode.ORDERING_MISMATCH,
            500,
            f"a result ordered by {ordered_by.value} cannot be served on the clock envelope",
        )
    return model(
        rows=tuple(rows),
        clock_name=ordered_by,
        as_of=result.as_of,
        filters=result.filters.describe(),
        coverage=_coverage_out(result.coverage),
        pagination=InternalPagination(
            ordered_by=ordered_by,
            next_cursor=result.page.cursor if result.page.has_more else None,
            has_more=result.page.has_more,
            total_matched=result.page.total,
        ),
        warnings=warnings,
    )


def _coverage_out(coverage: Coverage) -> InternalCoverage:
    return InternalCoverage(
        scope=coverage.scope,
        includes_unstructured_claims=coverage.includes_unstructured_claims,
        legacy_subjects_included=coverage.legacy_subjects_included,
        reason=coverage.reason,
        notes=coverage.describe(),
    )


def _entity_search_envelope(
    result: QueryResult[Any], *, query: str, warnings: tuple[str, ...] = ()
) -> InternalEntitySearchOut:
    ordered_by = result.page.ordered_by
    if not isinstance(ordered_by, Ordering):  # pragma: no cover - defensive
        raise _fail(
            ErrorCode.ORDERING_MISMATCH,
            500,
            f"a result ordered by {ordered_by.value} is not a ranked result",
        )
    return InternalEntitySearchOut(
        rows=tuple(search_entity_row(row) for row in result.rows),
        query=query,
        ordered_by=ordered_by,
        filters=result.filters.describe(),
        coverage=_coverage_out(result.coverage),
        pagination=InternalRankedPagination(
            ordered_by=ordered_by,
            next_cursor=result.page.cursor if result.page.has_more else None,
            has_more=result.page.has_more,
            total_matched=result.page.total,
        ),
        warnings=warnings,
    )


def _check_rank_cursor(cursor: str | None) -> str | None:
    """Reject a cursor that cannot have come from a ranked page.

    The clock validator would pass a rank cursor's head to
    ``datetime.fromisoformat`` and reject it, and a shared validator would then
    have to accept both — which means accepting anything shaped like a pair.
    Each ordering validates its own cursor.
    """
    if cursor is None:
        return None
    head, separator, tail = cursor.partition("|")
    if not separator or not tail:
        raise _fail(ErrorCode.INVALID_CURSOR, 400, "cursor is not a ranked cursor from this API")
    try:
        float(head)
    except ValueError as error:
        raise _fail(
            ErrorCode.INVALID_CURSOR, 400, "cursor does not carry a valid ranking key"
        ) from error
    return cursor


def _check_cursor(cursor: str | None) -> str | None:
    """Reject a cursor that cannot have come from us.

    The format is ``<iso timestamp>|<id>``. A tampered value would otherwise be
    silently treated as "start from the beginning", which is how a paginated
    read quietly returns duplicates.
    """
    if cursor is None:
        return None
    head, separator, tail = cursor.partition("|")
    if not separator or not tail:
        raise _fail(ErrorCode.INVALID_CURSOR, 400, "cursor is not a keyset cursor from this API")
    try:
        datetime.fromisoformat(head)
    except ValueError as error:
        raise _fail(
            ErrorCode.INVALID_CURSOR, 400, "cursor does not carry a valid ordering timestamp"
        ) from error
    return cursor


def _projection(state: AppState) -> Any:
    if state.projection is None:
        raise _fail(
            ErrorCode.PROJECTION_SNAPSHOT_UNAVAILABLE,
            503,
            "no materialised relationship projection is available; a build must be supplied "
            "before relationship reads can be served. Requests never build one, because "
            "rebuilding inside a read makes the answer depend on read-time state.",
        )
    return state.projection


def _resolutions(state: AppState) -> dict[MentionId, Resolution]:
    """Assemble mention resolutions here, where holding a registry is allowed."""
    return state.entities.resolution_summaries()


def _claim_or_404(state: AppState, claim_id: str) -> ClaimId:
    try:
        state.graph.claim(ClaimId(claim_id))
    except UnknownNodeError as error:
        raise _fail(ErrorCode.CLAIM_NOT_FOUND, 404, f"no claim {claim_id}") from error
    return ClaimId(claim_id)


# --------------------------------------------------------------- provenance


@router.get("/provenance/first-assertions", response_model=InternalFirstAssertionsOut)
def first_assertions(
    state: StateDep,
    _principal: ReadDep,
    as_of: Annotated[datetime | None, Query(description="Publication-time cutoff.")] = None,
    cursor: CursorDep = None,
    limit: LimitDep = 50,
) -> InternalFirstAssertionsOut:
    """Who originated each claim, resolved through the derivation closure.

    Ordered on the **publication** clock. Ranking this by ingestion time would
    answer when our pipeline noticed, which is a property of our infrastructure
    rather than of journalism, and publishing it as a scoop attribution would be
    wrong about a real person's work.
    """
    result = provenance_q.first_assertions(
        state.graph, after=_check_cursor(cursor), limit=limit, as_of=as_of
    )
    unattributable = sum(1 for row in result.rows if not row.is_attributable)
    warnings = (
        (f"{unattributable} row(s) have a stub origin and are not attributable to a source",)
        if unattributable
        else ()
    )
    return _envelope(
        InternalFirstAssertionsOut,
        result,
        [first_assertion_row(row) for row in result.rows],
        warnings=warnings,
    )


@router.get("/claims/{claim_id}/corroboration", response_model=InternalCorroborationOut)
def corroboration(state: StateDep, _principal: ReadDep, claim_id: str) -> InternalCorroborationOut:
    """Independent lines of support, and how many are actually checkable."""
    resolved = _claim_or_404(state, claim_id)
    detail = provenance_q.corroboration_detail(state.graph, resolved)
    warnings: tuple[str, ...] = ()
    if detail.independent_count > detail.verifiable_count:
        warnings = (
            f"{detail.independent_count - detail.verifiable_count} lineage(s) rest only on "
            "sources we cannot reach and do not corroborate",
        )
    return InternalCorroborationOut(
        rows=(corroboration_row(detail),),
        clock_name=Clock.PUBLICATION,
        as_of=None,
        filters=("status: no filter applied; contested claims are included",),
        coverage=InternalCoverage(
            scope="all_claims_in_force",
            includes_unstructured_claims=True,
            legacy_subjects_included=False,
            reason=None,
            notes=("corroboration is computed from evidence lineage, not from entity edges",),
        ),
        pagination=InternalPagination(
            ordered_by=Clock.PUBLICATION, next_cursor=None, has_more=False
        ),
        warnings=warnings,
    )


# ------------------------------------------------------------ relationships


@router.get("/entities/{entity_id}/relationships/current", response_model=InternalRelationshipsOut)
def current_relationships(
    state: StateDep,
    _principal: ReadDep,
    entity_id: str,
    as_of: Annotated[datetime, Query(description="Required. Current *when*.")],
    cursor: CursorDep = None,
    limit: LimitDep = 50,
) -> InternalRelationshipsOut:
    """Relationships holding at ``as_of``, on the world clock.

    ``as_of`` has no default. A silent wall clock would give two callers
    different answers with nothing in either response accounting for it.
    """
    build = _projection(state)
    result = relationships_q.current_relationships(
        build, EntityId(entity_id), as_of=as_of, after=_check_cursor(cursor), limit=limit
    )
    return _envelope(
        InternalRelationshipsOut,
        result,
        [relationship_row(row) for row in result.rows],
        warnings=_absence_warning(result.rows),
    )


@router.get("/entities/{entity_id}/relationships/history", response_model=InternalRelationshipsOut)
def relationship_history(
    state: StateDep,
    _principal: ReadDep,
    entity_id: str,
    start: Annotated[datetime, Query(description="Window start, inclusive.")],
    end: Annotated[datetime, Query(description="Window end, exclusive.")],
    cursor: CursorDep = None,
    limit: LimitDep = 50,
) -> InternalRelationshipsOut:
    """Relationships whose validity overlaps ``[start, end)``.

    Overlap rather than containment: a loan that began before the window and
    ended inside it is part of that window's story.
    """
    build = _projection(state)
    if end <= start:
        raise _fail(ErrorCode.INVALID_INTERVAL, 422, "end must be after start")
    result = relationships_q.historical_relationships(
        build,
        EntityId(entity_id),
        start=start,
        end=end,
        after=_check_cursor(cursor),
        limit=limit,
    )
    return _envelope(
        InternalRelationshipsOut,
        result,
        [relationship_row(row) for row in result.rows],
        warnings=_absence_warning(result.rows),
    )


def _absence_warning(rows: tuple[Any, ...]) -> tuple[str, ...]:
    """An empty relationship result is a record gap, never a negative finding."""
    if rows:
        return ()
    return (
        "no confirmed relationship recorded for this entity in this window; "
        "absence of an edge is not evidence that no relationship exists",
    )


@router.get("/relationships/{edge_id}", response_model=InternalRelationshipExplanationOut)
def relationship_explanation(
    state: StateDep,
    _principal: ReadDep,
    edge_id: str,
    as_of: Annotated[datetime | None, Query(description="Echoed on the explanation.")] = None,
) -> InternalRelationshipExplanationOut:
    """Everything behind one edge: proposition, claim, lineages, resolutions."""
    build = _projection(state)
    found = relationships_q.relationship_explanation(
        build, state.graph, _resolutions(state), edge_id, as_of=as_of
    )
    if found is None:
        raise _fail(ErrorCode.RELATIONSHIP_NOT_FOUND, 404, f"no projected edge {edge_id}")
    warnings: tuple[str, ...] = ()
    if not found.has_verifiable_support:
        warnings = (
            "no independently checkable origin; every support traces to a source we cannot reach",
        )
    return InternalRelationshipExplanationOut(
        rows=(relationship_explanation_row(found),),
        clock_name=Clock.EVENT,
        as_of=as_of,
        filters=(),
        coverage=InternalCoverage(
            scope="structured_proposition_endpoints",
            includes_unstructured_claims=False,
            legacy_subjects_included=False,
            reason="legacy subject migration blocked pending production census",
            notes=("relationship content derives from the claim proposition in force",),
        ),
        pagination=InternalPagination(ordered_by=Clock.EVENT, next_cursor=None, has_more=False),
        warnings=warnings,
    )


# ----------------------------------------------------------------- history


@router.get("/claims/{claim_id}/contradictions", response_model=InternalContradictionsOut)
def contradictions(
    state: StateDep,
    _principal: ReadDep,
    claim_id: str,
    as_of: Annotated[datetime | None, Query(description="Publication-time cutoff.")] = None,
    cursor: CursorDep = None,
    limit: LimitDep = 50,
) -> InternalContradictionsOut:
    """Evidence pointing against a claim, active and withdrawn alike.

    On the **publication** clock: a contradiction is not active before it was
    asserted. Withdrawn ones stay on the record, because a denial that was
    retracted is part of the story of a claim.
    """
    resolved = _claim_or_404(state, claim_id)
    result = history_q.contradictions_for_claim(
        state.graph, resolved, as_of=as_of, after=_check_cursor(cursor), limit=limit
    )
    unverifiable = sum(1 for row in result.rows if not row.verifiable_origin)
    warnings = (
        (f"{unverifiable} contradiction(s) rest only on sources we cannot reach",)
        if unverifiable
        else ()
    )
    return _envelope(
        InternalContradictionsOut,
        result,
        [contradiction_row(row) for row in result.rows],
        warnings=warnings,
    )


@router.get("/claims/{claim_id}/supersession", response_model=InternalSupersessionOut)
def supersession(state: StateDep, _principal: ReadDep, claim_id: str) -> InternalSupersessionOut:
    """The full correction chain, never flattened to its final state.

    On the **ingestion** clock: when we changed our mind is a question about us.
    """
    resolved = _claim_or_404(state, claim_id)
    chain = history_q.claim_revision_chain(state.graph, resolved)
    return InternalSupersessionOut(
        rows=(revision_chain_row(chain),),
        clock_name=Clock.INGESTION,
        as_of=None,
        filters=(),
        coverage=InternalCoverage(
            scope="all_claims_in_force",
            includes_unstructured_claims=True,
            legacy_subjects_included=False,
            reason=None,
            notes=("every revision is returned; corrections are never stripped",),
        ),
        pagination=InternalPagination(ordered_by=Clock.INGESTION, next_cursor=None, has_more=False),
        warnings=(),
    )


# --------------------------------------------------------------- editorial


@router.get("/mentions/pending", response_model=InternalPendingMentionsOut)
def pending_mentions(
    state: StateDep, _principal: ReadDep, cursor: CursorDep = None, limit: LimitDep = 50
) -> InternalPendingMentionsOut:
    """Mentions awaiting a human identity decision, oldest first.

    Reading the queue never works an item. A query that marked something
    reviewed would make looking at it an editorial act.
    """
    result = editorial_q.pending_mentions(
        state.entities.review_queue(), after=_check_cursor(cursor), limit=limit
    )
    return _envelope(
        InternalPendingMentionsOut, result, [pending_mention_row(row) for row in result.rows]
    )


@router.get("/projections/blocked", response_model=InternalBlockedProjectionsOut)
def blocked_projections(
    state: StateDep, _principal: ReadDep, cursor: CursorDep = None, limit: LimitDep = 50
) -> InternalBlockedProjectionsOut:
    """Proposition-bearing claims that produced no edge, with machine-readable reasons.

    Separates the queues by owner: an unresolved endpoint awaits a person, a
    contested claim awaits evidence.
    """
    result = editorial_q.blocked_projections(
        state.graph, _resolutions(state), after=_check_cursor(cursor), limit=limit
    )
    awaiting = sum(1 for row in result.rows if row.awaits_a_person)
    warnings = (
        (f"{awaiting} claim(s) are blocked on a human identity decision",) if awaiting else ()
    )
    return _envelope(
        InternalBlockedProjectionsOut,
        result,
        [blocked_projection_row(row) for row in result.rows],
        warnings=warnings,
    )


# ------------------------------------------------------------------ claims


@router.get("/entities/{entity_id}/proposition-claims", response_model=InternalPropositionClaimsOut)
def proposition_claims(
    state: StateDep,
    _principal: ReadDep,
    entity_id: str,
    include_superseded: Annotated[
        bool, Query(description="Include corrected revisions as well as the one in force.")
    ] = False,
    as_of: Annotated[datetime | None, Query(description="Ingestion-time cutoff.")] = None,
    cursor: CursorDep = None,
    limit: LimitDep = 50,
) -> InternalPropositionClaimsOut:
    """Claims reaching this entity through a proposition endpoint.

    **Named for what it covers.** A route called "claims about an entity" that
    returned relationship-bearing claims only would be worse than none: the gap
    is large, because most claims carry no proposition, and the response says so
    rather than leaving a caller to discover it.
    """
    result = claims_q.proposition_claims_for_entity(
        state.graph,
        _resolutions(state),
        EntityId(entity_id),
        include_superseded=include_superseded,
        after=_check_cursor(cursor),
        limit=limit,
        as_of=as_of,
    )
    return _envelope(InternalPropositionClaimsOut, result, [claim_row(row) for row in result.rows])


# --------------------------------------------------------------- discovery


@router.get("/entities/search", response_model=InternalEntitySearchOut)
def search_entities(
    state: StateDep,
    _principal: ReadDep,
    query: Annotated[str, Query(min_length=1, max_length=200, description="A name to look for.")],
    kind: Annotated[EntityKind | None, Query(description="Narrow to one kind of entity.")] = None,
    context: Annotated[
        str | None,
        Query(
            max_length=200,
            description=(
                "A club or competition recorded against the entity. The only thing that "
                "makes a mononym answerable."
            ),
        ),
    ] = None,
    cursor: CursorDep = None,
    limit: LimitDep = 20,
) -> InternalEntitySearchOut:
    """Entities matching a name, alias, provider reference or recorded context.

    **Returns candidates, not an identification.** Rows carry how they matched
    and whether anything else matched as well; ``auto_selectable`` is the only
    field a client may use to open a row unprompted. A mononym is never
    auto-selectable, and neither is an entity whose identity is queued for
    review.
    """
    result = search_q.entity_search(
        search_catalogue(state.entities),
        query,
        kind=kind,
        context=context,
        after=_check_rank_cursor(cursor),
        limit=limit,
    )
    return _entity_search_envelope(result, query=query, warnings=search_q.search_warnings(result))


@router.get("/search", response_model=InternalGlobalSearchOut)
def search_everything(
    state: StateDep,
    _principal: ReadDep,
    query: Annotated[str, Query(min_length=1, max_length=200)],
    limit: Annotated[int, Query(ge=1, le=50, description="Rows per category.")] = 10,
) -> InternalGlobalSearchOut:
    """One query, four answers, kept apart.

    Categories are never merged into a single ranking: the scores measure
    different things, so a well-named club would outrank a directly relevant
    claim for no reason a reader could inspect. Each category reports how many
    it matched against how many it returned, so a bounded answer never reads as
    an exhaustive one.
    """
    build = state.projection
    found = discovery_q.global_search(
        state.graph,
        search_catalogue(state.entities),
        build.edges if build is not None else (),
        query,
        limit=limit,
        projection_available=build is not None,
    )
    return InternalGlobalSearchOut(
        query=found.query,
        # One category model per category, because they are not four instances
        # of one thing: the rows differ, and a shared `CategoryOut` carrying
        # `tuple[Any, ...]` is what erased all four row shapes from the contract.
        entities=InternalEntityCategoryOut(
            **_category(found.entities),
            rows=tuple(search_entity_row(r) for r in found.entities.rows),
        ),
        claims=InternalClaimCategoryOut(
            **_category(found.claims), rows=tuple(search_claim_row(r) for r in found.claims.rows)
        ),
        sources=InternalSourceCategoryOut(
            **_category(found.sources), rows=tuple(search_source_row(r) for r in found.sources.rows)
        ),
        relationships=InternalRelationshipCategoryOut(
            **_category(found.relationships),
            rows=tuple(search_relationship_row(r) for r in found.relationships.rows),
        ),
        coverage=_coverage_out(found.coverage),
        warnings=found.warnings,
    )


class _CategoryMeta(TypedDict):
    category: SearchCategory
    matched: int
    limit: int
    truncated: bool


def _category(result: discovery_q.CategoryResult[Any]) -> _CategoryMeta:
    """Everything a category carries except its rows.

    The rows are projected at the call site with the row function for that
    category, so the one field whose type differs per category is the one field
    this helper does not supply.
    """
    return {
        "category": result.category,
        "matched": result.matched,
        "limit": result.limit,
        "truncated": result.truncated,
    }


# ----------------------------------------------------------------- sources


@router.get("/sources/{source_id}", response_model=InternalSourceDetailOut)
def source_detail(state: StateDep, _principal: ReadDep, source_id: str) -> InternalSourceDetailOut:
    """A source's recorded publication and provenance history.

    **Not a rating, and it says so on the record.** Reputation scoring is
    Article VIII work and is not implemented; every field here is a count of
    something that happened. ``reliability_prior`` is deliberately absent — it
    is a prior rather than an earned score, and on a page headed with a source's
    history a reader has no way to tell those apart.

    Identity is serialised through ``SourceOut``, the one place redaction of a
    protected source happens.
    """
    source = state.graph.sources.get(SourceId(source_id))
    if source is None:
        raise _fail(ErrorCode.SOURCE_NOT_FOUND, 404, f"no source {source_id}")
    profile = sources_q.source_profile(state.graph, SourceId(source_id))
    return InternalSourceDetailOut(
        identity=SourceOut.from_domain(source),
        history=source_history(profile),
        reputation_note=sources_q.REPUTATION_NOT_IMPLEMENTED,
        warnings=sources_q.profile_warnings(profile),
    )


@router.get("/sources/{source_id}/claims", response_model=InternalSourceClaimsOut)
def source_claims(
    state: StateDep,
    _principal: ReadDep,
    source_id: str,
    published_from: Annotated[
        datetime | None, Query(description="Publication-clock window start, inclusive.")
    ] = None,
    published_to: Annotated[
        datetime | None, Query(description="Publication-clock window end, exclusive.")
    ] = None,
    status: Annotated[
        list[TruthStatus] | None, Query(description="Repeatable. Omit to include contested claims.")
    ] = None,
    stance: Annotated[
        Stance | None, Query(description="This source's stance on the claim.")
    ] = None,
    cursor: CursorDep = None,
    limit: LimitDep = 50,
) -> InternalSourceClaimsOut:
    """Claim lineages this source asserted, oldest publication first.

    One row per lineage, never per revision: a claim corrected three times is
    four nodes and one piece of journalism. Contested and corrected rows are
    included unless a status filter is given, and the filter is echoed — a
    source page that hid the disputed rows by default would be a reputation
    score with the arithmetic left out.
    """
    if state.graph.sources.get(SourceId(source_id)) is None:
        raise _fail(ErrorCode.SOURCE_NOT_FOUND, 404, f"no source {source_id}")
    if published_to is not None and published_from is not None and published_to <= published_from:
        raise _fail(ErrorCode.INVALID_INTERVAL, 422, "published_to must be after published_from")
    result = sources_q.claims_by_source(
        state.graph,
        SourceId(source_id),
        published_from=published_from,
        published_to=published_to,
        statuses=tuple(status) if status else None,
        stance=stance,
        after=_check_cursor(cursor),
        limit=limit,
    )
    unverifiable = sum(1 for row in result.rows if row.rests_on_unverifiable_support_only)
    warnings = [sources_q.REPUTATION_NOT_IMPLEMENTED]
    if unverifiable:
        warnings.append(
            f"{unverifiable} row(s) rest on no independently checkable origin",
        )
    return _envelope(
        InternalSourceClaimsOut,
        result,
        [source_claim_row(row) for row in result.rows],
        warnings=tuple(warnings),
    )


#: Every path this router publishes, for the read-only and redaction sweeps to
#: assert against. A new route absent from here fails the anti-vacuity check.
PUBLISHED_PATHS: tuple[str, ...] = (
    "/v1/intelligence/entities/search",
    "/v1/intelligence/search",
    "/v1/intelligence/sources/{source_id}",
    "/v1/intelligence/sources/{source_id}/claims",
    "/v1/intelligence/provenance/first-assertions",
    "/v1/intelligence/claims/{claim_id}/corroboration",
    "/v1/intelligence/entities/{entity_id}/relationships/current",
    "/v1/intelligence/entities/{entity_id}/relationships/history",
    "/v1/intelligence/relationships/{edge_id}",
    "/v1/intelligence/claims/{claim_id}/contradictions",
    "/v1/intelligence/claims/{claim_id}/supersession",
    "/v1/intelligence/mentions/pending",
    "/v1/intelligence/projections/blocked",
    "/v1/intelligence/entities/{entity_id}/proposition-claims",
)

__all__ = ["MAX_PAGE_SIZE", "PUBLISHED_PATHS", "ErrorCode", "router"]

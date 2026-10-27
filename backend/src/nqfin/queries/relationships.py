"""What relationships an entity has, and everything needed to check them.

Reads an **already materialised** projection. Nothing here rebuilds one, and
that is a correctness property rather than a performance choice: a query that
rebuilt would make its answer depend on the resolution state and the wall clock
at read time, so two readers asking the same question a second apart could get
different confidence and different edges with nothing in the response saying
why. The build is passed in, and the build says when it ran.

Intervals are half-open — ``valid_from <= t < valid_to`` — matching
:meth:`RelationshipEdge.held_at`. A contract expiring on the 30th means the
player was not under it on the 30th, which is the question asked when a
registration deadline falls that day.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum, unique

from nqfin.domain.confidence import score_claim
from nqfin.domain.enums import NO_INGESTION_PATH, RelationshipType, TruthStatus
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import ClaimId, MentionId, SourceRootKey
from nqfin.domain.independence import is_verifiable, origin_keys
from nqfin.domain.models import Proposition
from nqfin.entities.models import EntityId, Resolution
from nqfin.queries.results import (
    PROPOSITION_SCOPED,
    AppliedFilters,
    Clock,
    Explanation,
    ExplanationStep,
    QueryResult,
    paginate,
)
from nqfin.relationships.models import RelationshipEdge
from nqfin.relationships.projection import ProjectionBuild

#: Relationship validity is a fact about football, so it sorts on the world
#: clock. Sorting these by ingestion time would order a career by when we
#: happened to read about it.
CLOCK = Clock.EVENT


@unique
class ExclusionCode(StrEnum):
    """Why a relationship an entity might have does not appear as an edge.

    Machine-readable rather than prose, because a terminal has to be able to
    distinguish "we have not adjudicated the identity yet" from "the claim was
    contested" without parsing a sentence. Absence of an edge is never a
    negative finding, and these are the reasons it might be absent.
    """

    # WITHDRAWN_RESOLUTION was declared here and removed in M5.2: nothing in
    # the registry withdraws a resolution - re_resolve supersedes, so there is
    # always one in force once a mention is resolved. A code no path can emit
    # is worse than an absent one, because a terminal that never sees it
    # concludes the condition never happens rather than that it cannot be
    # represented. If withdrawal is modelled later the code comes back with the
    # operation.
    UNRESOLVED_SUBJECT_MENTION = "unresolved_subject_mention"
    UNRESOLVED_OBJECT_MENTION = "unresolved_object_mention"
    CLAIM_NOT_CONFIRMED = "claim_not_confirmed"
    CLAIM_DISPUTED = "claim_disputed"
    CLAIM_SUPERSEDED = "claim_superseded"
    NO_PROPOSITION = "no_proposition"
    BLOCKED_RELATIONSHIP_TYPE = "blocked_relationship_type"
    OUTSIDE_VALIDITY_INTERVAL = "outside_validity_interval"
    UNVERIFIABLE_ONLY_SUPPORT = "unverifiable_only_support"


@dataclass(frozen=True, slots=True)
class Exclusion:
    """One reason a relationship is not showing, with the claim behind it."""

    code: ExclusionCode
    claim_id: ClaimId | None
    detail: str


@dataclass(frozen=True, slots=True)
class MentionResolution:
    """How an endpoint mention became an entity, and on whose authority."""

    mention_id: MentionId
    entity_id: EntityId | None
    resolution_id: str | None
    decision: str | None
    resolved_by: str | None
    """Whoever was passed to the call that produced this. Not necessarily who
    judged: an automatic resolution stamps the service that ran the matcher."""

    decided_by_principal: str | None
    """Who judged, when a person judged. `None` when the matcher decided, and
    `None` on rows recorded before the two were distinguishable — so a reader
    must treat it as *known to be editorial* rather than as *known not to be*."""

    recorded_at: datetime | None

    @classmethod
    def unresolved(cls, mention_id: MentionId) -> MentionResolution:
        return cls(mention_id, None, None, None, None, None, None)

    @classmethod
    def of(cls, mention_id: MentionId, resolution: Resolution) -> MentionResolution:
        return cls(
            mention_id=mention_id,
            entity_id=resolution.entity_id,
            resolution_id=resolution.id,
            decision=resolution.decision.value,
            resolved_by=resolution.resolved_by,
            decided_by_principal=resolution.decided_by_principal,
            recorded_at=resolution.recorded_at,
        )


@dataclass(frozen=True, slots=True)
class RelationshipExplanation:
    """Everything a journalist needs to decide whether to publish an edge.

    The two lineage counts are both present and both named. An edge with two
    reported origins and zero independently checkable ones is a real and common
    state, and a single "independent origins" number would present it as
    corroboration (ADR-0021).
    """

    edge_id: str
    subject_entity_id: EntityId
    predicate: RelationshipType
    object_entity_id: EntityId
    valid_from: datetime | None
    valid_to: datetime | None

    claim_revision_in_force: ClaimId
    proposition: Proposition | None
    justifying_claim_ids: tuple[ClaimId, ...]

    independent_lineages: int
    verifiable_independent_lineages: int
    origin_keys: tuple[SourceRootKey, ...]

    subject_resolution: MentionResolution | None
    object_resolution: MentionResolution | None

    asserted_at: datetime
    published_at: datetime
    confirmed_at: datetime
    projected_at: datetime
    query_as_of: datetime | None

    confidence: float
    confidence_components: tuple[str, ...]

    exclusions: tuple[Exclusion, ...]
    explanation: Explanation

    @property
    def has_verifiable_support(self) -> bool:
        return self.verifiable_independent_lineages > 0


def _held_at(edge: RelationshipEdge, moment: datetime) -> bool:
    return edge.held_at(moment)


def _overlaps(edge: RelationshipEdge, start: datetime, end: datetime) -> bool:
    """Half-open overlap: ``valid_from < end and (valid_to is None or valid_to > start)``."""
    if edge.valid_from is not None and edge.valid_from >= end:
        return False
    return not (edge.valid_to is not None and edge.valid_to <= start)


def _sort_key(edge: RelationshipEdge) -> datetime:
    """The world clock this family orders by, with a floor for open starts.

    An edge with no ``valid_from`` began before anything we recorded, so it
    sorts first rather than being dropped from an ordering that needs a value.
    """
    return edge.valid_from or datetime.min.replace(tzinfo=edge.confirmed_at.tzinfo)


def _page(
    edges: list[RelationshipEdge], *, after: str | None, limit: int
) -> list[tuple[datetime, str, RelationshipEdge]]:
    return [(_sort_key(edge), edge.edge_id, edge) for edge in edges]


def current_relationships(
    build: ProjectionBuild,
    entity_id: EntityId,
    *,
    as_of: datetime,
    after: str | None = None,
    limit: int = 50,
) -> QueryResult[RelationshipEdge]:
    """Relationships holding at ``as_of``.

    ``as_of`` is required rather than defaulted to the wall clock, and it is
    echoed on the result. "Current" is meaningless without saying current *when*,
    and a query that silently used now would give two callers different answers
    with nothing in either response explaining the difference.
    """
    rows = _page(
        [e for e in build.edges if e.subject_id == entity_id and _held_at(e, as_of)],
        after=after,
        limit=limit,
    )
    return QueryResult(
        page=paginate(rows, clock=CLOCK, after=after, limit=limit),
        filters=AppliedFilters(subject_entity_id=entity_id),
        coverage=PROPOSITION_SCOPED,
        as_of=as_of,
    )


def relationships_valid_at(
    build: ProjectionBuild,
    entity_id: EntityId,
    *,
    valid_at: datetime,
    after: str | None = None,
    limit: int = 50,
) -> QueryResult[RelationshipEdge]:
    """Relationships holding at a named moment in the world.

    Distinct from :func:`current_relationships` only in intent: this one asks
    about the past deliberately, and the past is not a degraded present. A spell
    that ended is still true of the interval it covered.
    """
    return current_relationships(build, entity_id, as_of=valid_at, after=after, limit=limit)


def historical_relationships(
    build: ProjectionBuild,
    entity_id: EntityId,
    *,
    start: datetime,
    end: datetime,
    after: str | None = None,
    limit: int = 50,
) -> QueryResult[RelationshipEdge]:
    """Every relationship whose validity overlaps ``[start, end)``.

    Overlap rather than containment: a loan that began before the window and
    ended inside it is part of that window's story, and a query that returned
    only intervals fully inside would silently drop the longest relationships.
    """
    if end <= start:
        raise ValueError("end must be after start")
    rows = _page(
        [e for e in build.edges if e.subject_id == entity_id and _overlaps(e, start, end)],
        after=after,
        limit=limit,
    )
    return QueryResult(
        page=paginate(rows, clock=CLOCK, after=after, limit=limit),
        filters=AppliedFilters(subject_entity_id=entity_id),
        coverage=PROPOSITION_SCOPED,
        as_of=end,
    )


def _lineage_projects(
    graph: ProvenanceGraph, resolutions: Mapping[MentionId, Resolution], claim_id: ClaimId
) -> bool:
    """Whether the revision in force for this lineage produces an edge."""
    current = graph.current_revision(claim_id)
    if current.status is not TruthStatus.CONFIRMED_FACT or current.proposition is None:
        return False
    return (
        current.proposition.subject_mention_id in resolutions
        and current.proposition.object_mention_id in resolutions
    )


def projection_exclusions(
    graph: ProvenanceGraph,
    resolutions: Mapping[MentionId, Resolution],
    projected: set[str],
) -> tuple[Exclusion, ...]:
    """Why proposition-bearing claims did not become edges.

    Public because the editorial family reads it too - a private name crossing a
    module boundary is a shared interface with a misleading label.

    Absence of an edge is never a negative finding, and this is the machinery
    that says which kind of absence it is.
    """
    out: list[Exclusion] = []
    for claim in graph.claims():
        proposition = claim.proposition
        if graph.is_superseded(claim.id):
            # One row per lineage, and it is the revision in force. Confirmation
            # is itself a supersession, so reporting every superseded revision
            # would mark a spurious row against every relationship that
            # projected - the predecessor of its own confirmation - and a
            # duplicate row wherever the successor already reports its own
            # reason. CLAIM_SUPERSEDED is the useful answer only when the
            # correction dropped the proposition, so nothing else will speak for
            # the lineage at all.
            successor = graph.current_revision(claim.id)
            if (
                proposition is not None
                and successor.proposition is None
                and not _lineage_projects(graph, resolutions, claim.id)
            ):
                out.append(
                    Exclusion(
                        ExclusionCode.CLAIM_SUPERSEDED,
                        claim.id,
                        "corrected, and the revision in force projects no relationship",
                    )
                )
            continue
        if proposition is None:
            continue
        if proposition.predicate in NO_INGESTION_PATH:  # pragma: no cover - unconstructable
            out.append(
                Exclusion(
                    ExclusionCode.BLOCKED_RELATIONSHIP_TYPE,
                    claim.id,
                    f"{proposition.predicate.value} has no ingestion path (ADR-0018)",
                )
            )
            continue
        if claim.status is TruthStatus.DISPUTED:
            out.append(
                Exclusion(ExclusionCode.CLAIM_DISPUTED, claim.id, "contested; no edge projected")
            )
            continue
        if claim.status is not TruthStatus.CONFIRMED_FACT:
            out.append(
                Exclusion(
                    ExclusionCode.CLAIM_NOT_CONFIRMED,
                    claim.id,
                    f"status is {claim.status.value}; confirmation requires documentary evidence",
                )
            )
            continue
        if proposition.subject_mention_id not in resolutions:
            out.append(
                Exclusion(
                    ExclusionCode.UNRESOLVED_SUBJECT_MENTION,
                    claim.id,
                    f"mention {proposition.subject_mention_id} has no resolution in force",
                )
            )
            continue
        if proposition.object_mention_id not in resolutions:
            out.append(
                Exclusion(
                    ExclusionCode.UNRESOLVED_OBJECT_MENTION,
                    claim.id,
                    f"mention {proposition.object_mention_id} has no resolution in force",
                )
            )
    return tuple(out)


def excluded_by_interval(
    build: ProjectionBuild, entity_id: EntityId, *, as_of: datetime
) -> tuple[Exclusion, ...]:
    """Edges this entity has that do not hold at ``as_of``.

    A relationship absent from a point-in-time answer because it had ended is a
    different finding from one absent because nothing was ever confirmed, and a
    terminal that could not tell them apart would render both as "no
    relationship recorded".
    """
    return tuple(
        Exclusion(
            ExclusionCode.OUTSIDE_VALIDITY_INTERVAL,
            edge.justifying_claim_ids[0],
            f"{edge.relationship.value} held over a different interval",
        )
        for edge in build.edges
        if edge.subject_id == entity_id and not edge.held_at(as_of)
    )


def claim_projection_exclusion(
    graph: ProvenanceGraph, resolutions: Mapping[MentionId, Resolution], claim_id: ClaimId
) -> Exclusion | None:
    """Why one specific claim did not become an edge, or ``None`` if it did.

    Per-claim rather than per-entity, because "why is this not showing" is asked
    about a claim someone is looking at.
    """
    claim = graph.claim(claim_id)
    if claim.proposition is None:
        return Exclusion(
            ExclusionCode.NO_PROPOSITION,
            claim_id,
            "carries no structured proposition; nothing to project, which is normal",
        )
    if graph.is_superseded(claim_id):
        return Exclusion(
            ExclusionCode.CLAIM_SUPERSEDED,
            claim_id,
            "corrected; its successor's proposition applies instead",
        )
    matching = [
        e for e in projection_exclusions(graph, resolutions, set()) if e.claim_id == claim_id
    ]
    return matching[0] if matching else None


def relationship_explanation(
    build: ProjectionBuild,
    graph: ProvenanceGraph,
    resolutions: Mapping[MentionId, Resolution],
    edge_id: str,
    *,
    as_of: datetime | None = None,
) -> RelationshipExplanation | None:
    """Everything behind one edge. ``None`` when no edge has that id."""
    edge = next((e for e in build.edges if e.edge_id == edge_id), None)
    if edge is None:
        return None

    in_force = edge.justifying_claim_ids[0]
    claim = graph.claim(in_force)
    proposition = claim.proposition

    roots: set[SourceRootKey] = set()
    for claim_id in edge.justifying_claim_ids:
        view = graph.evidence_view(claim_id)
        for evidence in view.active_supporting:
            roots |= origin_keys(evidence, graph.evidence_index, graph.sources)
    verifiable = sum(1 for root in roots if is_verifiable(root))

    breakdown = score_claim(
        claim.status, graph.evidence_view(in_force), graph.sources, build.built_at
    )

    subject_resolution = object_resolution = None
    if proposition is not None:
        subject_resolution = (
            MentionResolution.of(
                proposition.subject_mention_id, resolutions[proposition.subject_mention_id]
            )
            if proposition.subject_mention_id in resolutions
            else MentionResolution.unresolved(proposition.subject_mention_id)
        )
        object_resolution = (
            MentionResolution.of(
                proposition.object_mention_id, resolutions[proposition.object_mention_id]
            )
            if proposition.object_mention_id in resolutions
            else MentionResolution.unresolved(proposition.object_mention_id)
        )

    steps = [
        ExplanationStep("edge", edge.edge_id, f"{edge.relationship.value} projected from a claim"),
        ExplanationStep("claim", in_force, "the revision in force whose proposition was projected"),
        ExplanationStep(
            "lineages",
            f"{edge.independent_lineages}/{verifiable}",
            "reported origins over independently checkable ones",
        ),
    ]
    if verifiable == 0:
        steps.append(
            ExplanationStep(
                "warning",
                edge.edge_id,
                "no independently checkable origin; every support traces to something "
                "we cannot reach",
            )
        )

    projected = {e.edge_id for e in build.edges}
    exclusions = list(projection_exclusions(graph, resolutions, projected))
    if verifiable == 0:
        exclusions.append(
            Exclusion(
                ExclusionCode.UNVERIFIABLE_ONLY_SUPPORT,
                in_force,
                "support exists but none of it is independently checkable",
            )
        )

    return RelationshipExplanation(
        edge_id=edge.edge_id,
        subject_entity_id=edge.subject_id,
        predicate=edge.relationship,
        object_entity_id=edge.object_id,
        valid_from=edge.valid_from,
        valid_to=edge.valid_to,
        claim_revision_in_force=in_force,
        proposition=proposition,
        justifying_claim_ids=edge.justifying_claim_ids,
        independent_lineages=edge.independent_lineages,
        verifiable_independent_lineages=verifiable,
        origin_keys=tuple(sorted(roots)),
        subject_resolution=subject_resolution,
        object_resolution=object_resolution,
        asserted_at=edge.asserted_at,
        published_at=edge.asserted_at,
        confirmed_at=edge.confirmed_at,
        projected_at=build.built_at,
        query_as_of=as_of,
        confidence=edge.confidence,
        confidence_components=breakdown.explain(),
        exclusions=tuple(exclusions),
        explanation=Explanation(tuple(steps)),
    )

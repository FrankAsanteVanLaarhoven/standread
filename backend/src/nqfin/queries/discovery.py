"""One query, four answers, kept apart.

A journalist types *Arsenal* and means one of several things: the club, a claim
about the club, an outlet, or a relationship the club is an end of. A single
ranked list would have to decide which — and the deciding is done by comparing
scores that measure different things, so a well-named club would outrank a
directly relevant claim for no reason a reader could inspect.

So the categories never merge. Each is matched, ranked and bounded on its own,
and each reports how many it matched against how many it returned. A category
that quietly returned its best five out of two hundred would be a silent cap,
and a silent cap reads as *that is all there is* — which is the same failure as
rendering an empty result as a negative finding, one level up.

**Nothing here is a summary.** Every row is an evidence-backed object with an
identifier a caller can open. Search surfaces what is recorded; it does not
describe it.

**Protected sources are absent by construction.** A name search is an
enumeration channel: a caller who can match on a prefix can walk the alphabet.
Redaction at serialisation is the wrong tool for that, because the leak is the
*match*, not the rendering — so protected sources never enter the candidate set,
and :func:`searchable_sources` is where that happens.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum, unique
from typing import Generic, TypeVar

from nqfin.domain.enums import RelationshipType, SourceDirectness, TruthStatus
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import ClaimId, SourceId
from nqfin.domain.models import Source
from nqfin.entities import names
from nqfin.entities.catalogue import CatalogueEntry
from nqfin.entities.models import EntityId
from nqfin.queries.results import Coverage
from nqfin.queries.search import EntityMatch, MatchType, entity_search
from nqfin.relationships.models import RelationshipEdge

#: Covariant: a `CategoryResult[EntityMatch]` is readable as a
#: `CategoryResult[object]`, which is what lets `by_category` return every
#: category in one mapping. Sound because the type is frozen and the rows are
#: only ever read out.
RowT = TypeVar("RowT", covariant=True)

#: Default rows per category. Small on purpose: this is a disambiguation
#: surface, and a caller who wants the whole answer opens the family that
#: paginates.
DEFAULT_CATEGORY_LIMIT = 10

#: Score for a query appearing as a whole phrase in a claim statement, against
#: one whose tokens merely all appear somewhere. Two grades and no more — a
#: finer scale would imply a precision that substring matching does not have.
PHRASE_SCORE = 0.8
TOKENS_SCORE = 0.5

DISCOVERY_SCOPE = Coverage(
    scope="recorded_names_statements_and_projected_edges",
    includes_unstructured_claims=True,
    legacy_subjects_included=False,
    reason=(
        "each category is matched and bounded separately; relationships are read from the "
        "materialised projection and are absent when none has been built"
    ),
)


@unique
class SearchCategory(StrEnum):
    """The kinds of thing a global search can return.

    Declared rather than implied, so a category that no path can populate fails
    a test instead of teaching a reader that the condition never occurs.
    """

    ENTITIES = "entities"
    CLAIMS = "claims"
    SOURCES = "sources"
    RELATIONSHIPS = "relationships"


@dataclass(frozen=True, slots=True)
class CategoryResult(Generic[RowT]):
    """One category's answer, with what it left out."""

    category: SearchCategory
    rows: tuple[RowT, ...]
    matched: int
    """How many matched in total, not how many came back. A real count, because
    this family scans the whole candidate set — unlike the paginated families,
    which cannot produce one without lying."""

    limit: int

    @property
    def truncated(self) -> bool:
        return self.matched > len(self.rows)


@dataclass(frozen=True, slots=True)
class SearchableSource:
    """A source a name search may match.

    Carries no ``protected`` flag, because a protected source never reaches this
    type. A field would imply the filtering happens later, which is exactly the
    arrangement that lets it be forgotten.
    """

    source_id: SourceId
    display_name: str
    directness: SourceDirectness


@dataclass(frozen=True, slots=True)
class ClaimMatch:
    """A claim whose statement matched, resolved to the revision in force."""

    claim_lineage_id: ClaimId
    revision_in_force: ClaimId
    statement: str
    status: TruthStatus
    recorded_at: datetime
    match_score: float
    superseded: bool
    """Whether the matched text is from a revision that has since been
    corrected. The row shows the correction; this says the search hit the
    version that was wrong, which is a thing a journalist needs to know."""


@dataclass(frozen=True, slots=True)
class SourceMatch:
    source_id: SourceId
    display_name: str
    directness: SourceDirectness
    match_type: MatchType
    match_score: float


@dataclass(frozen=True, slots=True)
class RelationshipMatch:
    """A projected edge reached through one of its ends.

    Relationships have no names of their own. They are found because an entity
    matched, which is why this carries the entity that did the matching: a row
    that did not would look like a direct hit on something that has no text.
    """

    edge_id: str
    subject_entity_id: EntityId
    predicate: RelationshipType
    object_entity_id: EntityId
    valid_from: datetime | None
    valid_to: datetime | None
    confidence: float
    matched_entity_id: EntityId
    matched_as: str
    """``subject`` or ``object``. A club employing a player and a player employed
    by a club are the same edge read from opposite ends, and a list that did not
    say which would invert half its rows."""


@dataclass(frozen=True, slots=True)
class GlobalSearch:
    """Four independently bounded answers to one query."""

    query: str
    entities: CategoryResult[EntityMatch]
    claims: CategoryResult[ClaimMatch]
    sources: CategoryResult[SourceMatch]
    relationships: CategoryResult[RelationshipMatch]
    coverage: Coverage
    warnings: tuple[str, ...]

    def by_category(self) -> Mapping[SearchCategory, CategoryResult[object]]:
        """Every declared category, present whether or not it matched anything.

        Absent keys would make "no sources matched" indistinguishable from
        "sources are not searched", and a caller cannot tell those apart from
        the outside.
        """
        return {
            SearchCategory.ENTITIES: self.entities,
            SearchCategory.CLAIMS: self.claims,
            SearchCategory.SOURCES: self.sources,
            SearchCategory.RELATIONSHIPS: self.relationships,
        }

    @property
    def total_matched(self) -> int:
        return sum(result.matched for result in self.by_category().values())


def searchable_sources(sources: Mapping[SourceId, Source]) -> tuple[SearchableSource, ...]:
    """The sources a name search may match. Protected sources are excluded here.

    The single place the exclusion happens, and it happens by dropping the
    record rather than by blanking a field. A search that matched a protected
    source and then redacted the name would still confirm, to anyone willing to
    try enough prefixes, that a source by that name exists.
    """
    return tuple(
        SearchableSource(
            source_id=source.id,
            display_name=source.display_name,
            directness=source.directness,
        )
        for source in sources.values()
        if not source.protected
    )


def _bounded(
    category: SearchCategory, scored: list[tuple[float, str, RowT]], *, limit: int
) -> CategoryResult[RowT]:
    ordered = sorted(scored, key=lambda row: (-row[0], row[1]))
    return CategoryResult(
        category=category,
        rows=tuple(row[2] for row in ordered[:limit]),
        matched=len(ordered),
        limit=limit,
    )


def claim_search(
    graph: ProvenanceGraph, query: str, *, limit: int = DEFAULT_CATEGORY_LIMIT
) -> CategoryResult[ClaimMatch]:
    """Claims whose statement contains the query.

    Substring matching over normalised text, with two grades and no more. A
    finer scale would imply a relevance model this does not have, and a claim
    search that looked precise would invite a journalist to trust the ordering.

    Every hit resolves to the revision in force, and says whether the text that
    matched belonged to a revision since corrected.
    """
    normal = names.normalised(query)
    if not normal:
        return CategoryResult(SearchCategory.CLAIMS, (), 0, limit)
    # Tokenised through `names`, the module that owns comparable forms, rather
    # than by splitting here. Two tokenisers over football text will disagree,
    # and the disagreement shows up as a name that matches in one family and
    # not another.
    tokens = set(names.tokens(query))

    best: dict[ClaimId, tuple[float, ClaimMatch]] = {}
    for claim in graph.claims():
        statement = names.normalised(claim.statement)
        if normal in statement:
            score = PHRASE_SCORE
        elif tokens and tokens <= set(names.tokens(claim.statement)):
            score = TOKENS_SCORE
        else:
            continue

        superseded = graph.is_superseded(claim.id)
        in_force = graph.current_revision(claim.id)
        row = ClaimMatch(
            claim_lineage_id=claim.id,
            revision_in_force=in_force.id,
            statement=in_force.statement,
            status=in_force.status,
            recorded_at=in_force.created_at,
            match_score=score,
            superseded=superseded,
        )
        # One row per lineage. A phrase surviving three corrections would
        # otherwise fill the category with one story told four times.
        existing = best.get(in_force.id)
        if existing is None or score > existing[0]:
            best[in_force.id] = (score, row)

    return _bounded(
        SearchCategory.CLAIMS,
        [(score, row.claim_lineage_id, row) for score, row in best.values()],
        limit=limit,
    )


def source_search(
    catalogue: Sequence[SearchableSource], query: str, *, limit: int = DEFAULT_CATEGORY_LIMIT
) -> CategoryResult[SourceMatch]:
    """Sources whose recorded name matches. Protected sources cannot appear."""
    stripped = query.strip()
    normal = names.normalised(stripped)
    if not normal:
        return CategoryResult(SearchCategory.SOURCES, (), 0, limit)

    scored: list[tuple[float, str, SourceMatch]] = []
    for entry in catalogue:
        recorded = names.normalised(entry.display_name)
        if stripped.casefold() == entry.display_name.casefold():
            grade, score = MatchType.EXACT_CANONICAL, 1.0
        elif recorded == normal:
            grade, score = MatchType.NORMALISED_NAME, 0.75
        elif recorded.startswith(normal):
            grade, score = MatchType.PREFIX, 0.5
        else:
            continue
        scored.append(
            (
                score,
                entry.source_id,
                SourceMatch(
                    source_id=entry.source_id,
                    display_name=entry.display_name,
                    directness=entry.directness,
                    match_type=grade,
                    match_score=score,
                ),
            )
        )
    return _bounded(SearchCategory.SOURCES, scored, limit=limit)


def relationship_search(
    edges: Sequence[RelationshipEdge],
    matched_entity_ids: Sequence[EntityId],
    *,
    limit: int = DEFAULT_CATEGORY_LIMIT,
) -> CategoryResult[RelationshipMatch]:
    """Projected edges with a matched entity at either end.

    Reads an already materialised projection. Nothing here builds one: a search
    that rebuilt would make its answer depend on resolution state and wall-clock
    decay, so two callers typing the same name a second apart would see
    different edges with nothing explaining why.
    """
    wanted = set(matched_entity_ids)
    if not wanted:
        return CategoryResult(SearchCategory.RELATIONSHIPS, (), 0, limit)

    scored: list[tuple[float, str, RelationshipMatch]] = []
    for edge in edges:
        for entity_id, role in ((edge.subject_id, "subject"), (edge.object_id, "object")):
            if entity_id not in wanted:
                continue
            scored.append(
                (
                    edge.confidence,
                    f"{edge.edge_id}:{role}",
                    RelationshipMatch(
                        edge_id=edge.edge_id,
                        subject_entity_id=edge.subject_id,
                        predicate=edge.relationship,
                        object_entity_id=edge.object_id,
                        valid_from=edge.valid_from,
                        valid_to=edge.valid_to,
                        confidence=edge.confidence,
                        matched_entity_id=entity_id,
                        matched_as=role,
                    ),
                )
            )
    return _bounded(SearchCategory.RELATIONSHIPS, scored, limit=limit)


def global_search(
    graph: ProvenanceGraph,
    catalogue: Sequence[CatalogueEntry],
    edges: Sequence[RelationshipEdge],
    query: str,
    *,
    limit: int = DEFAULT_CATEGORY_LIMIT,
    projection_available: bool = True,
) -> GlobalSearch:
    """Match ``query`` in every category, separately.

    ``projection_available`` distinguishes *no relationships matched* from *no
    projection has been built*. Rendering both as an empty list would tell a
    reader the entity has no recorded relationships when in fact nothing has
    been asked.
    """
    entities = entity_search(catalogue, query, limit=limit)
    entity_rows = entities.rows
    entity_category = CategoryResult(
        category=SearchCategory.ENTITIES,
        rows=entity_rows,
        # The paginator counted before it cut the page, so this is the real
        # number rather than a floor derived from `has_more`.
        matched=entities.page.total if entities.page.total is not None else len(entity_rows),
        limit=limit,
    )
    claims = claim_search(graph, query, limit=limit)
    sources = source_search(searchable_sources(graph.sources), query, limit=limit)
    relationships = (
        relationship_search(edges, [row.entity_id for row in entity_rows], limit=limit)
        if projection_available
        else CategoryResult(SearchCategory.RELATIONSHIPS, (), 0, limit)
    )

    warnings: list[str] = []
    if not projection_available:
        warnings.append(
            "no relationship projection has been built for this deployment; the relationships "
            "category was not searched and its emptiness says nothing about the graph"
        )
    for result in (entity_category, claims, sources, relationships):
        if result.truncated:
            warnings.append(
                f"{result.category.value}: showing {len(result.rows)} of {result.matched} "
                "matches; open the category to page through the rest"
            )
    if any(row.match_type is MatchType.AMBIGUOUS for row in entity_rows):
        warnings.append(
            "some entity results match the query equally well; nothing here chooses between them"
        )
    if not any(result.rows for result in (entity_category, claims, sources, relationships)):
        warnings.append(
            "nothing recorded matches that query; absence of a record is not evidence that "
            "no such thing exists"
        )

    return GlobalSearch(
        query=query,
        entities=entity_category,
        claims=claims,
        sources=sources,
        relationships=relationships,
        coverage=DISCOVERY_SCOPE,
        warnings=tuple(warnings),
    )


__all__ = [
    "DEFAULT_CATEGORY_LIMIT",
    "DISCOVERY_SCOPE",
    "CategoryResult",
    "ClaimMatch",
    "GlobalSearch",
    "RelationshipMatch",
    "SearchCategory",
    "SearchableSource",
    "SourceMatch",
    "claim_search",
    "global_search",
    "relationship_search",
    "searchable_sources",
    "source_search",
]

"""Finding an entity by the name a journalist actually knows.

Every other read family in this package starts from an identifier. This is the
one that produces identifiers, and it is therefore the one place where a wrong
answer is invisible: a caller who searched *Rodrigo* and opened the wrong Rodrigo
sees a complete, well-provenanced, correctly-explained page about somebody else.
Nothing downstream can detect that, because nothing downstream knows who was
being looked for.

So this family refuses to choose. It scores, it labels how it matched, and where
the match does not distinguish one entity from another it says so and returns
both. The three specific refusals:

* **No fuzzy auto-selection.** A prefix or context match is a candidate, never an
  answer. :attr:`EntityMatch.auto_selectable` is what a terminal may follow.
* **Mononyms do not collapse.** *Fred*, *Casemiro*, *Rodri* — single-token names
  collide constantly, with each other and with forenames (see
  :func:`nqfin.entities.names.is_mononym`). One is never sufficient evidence of
  identity on its own, so a bare mononym query yields candidates and no answer
  however few come back.
* **Ambiguity is reported, not broken.** When two entities match at the same
  strength by the same form, both rows carry ``AMBIGUOUS`` and the caller picks.

Reads a catalogue assembled from the registry (:mod:`nqfin.entities.catalogue`),
never the registry itself. A resolver reachable from a query is a resolver
reachable from everything downstream of it.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from enum import StrEnum, unique

from nqfin.entities import names
from nqfin.entities.catalogue import CatalogueEntry
from nqfin.entities.models import PERSONAL_KINDS, EntityId, EntityKind
from nqfin.queries.results import (
    AppliedFilters,
    Coverage,
    Explanation,
    ExplanationStep,
    Ordering,
    QueryResult,
    paginate_ranked,
)

#: The shortest query that may match by prefix. Two characters match most of a
#: league; a prefix result is a candidate a human still has to choose between,
#: and a list of four hundred is not one a human can choose from.
MIN_PREFIX_LENGTH = 3

#: Discovery reads the registry's own record of identity, and says so. It does
#: not read claims, so an entity we hold no claims about is still findable —
#: which is the point: the absence is what a journalist wants to see.
NAME_SCOPED = Coverage(
    scope="recorded_entity_names_and_context",
    includes_unstructured_claims=False,
    legacy_subjects_included=False,
    reason="search matches recorded names, aliases, provider references and context only",
)


@unique
class MatchType(StrEnum):
    """How a query reached an entity.

    Ordered strongest to weakest. The distinction is the product: an exact
    canonical hit and a three-letter prefix hit are both "a result", and a
    terminal that rendered them identically would invite a journalist to treat
    the second as the first.
    """

    EXACT_CANONICAL = "exact_canonical"
    """The query is the entity's canonical name, or a provider's own identifier
    for it. A provider reference is the only identifier strong enough to merge
    on unaided, so it is graded with the canonical name rather than below it."""

    EXACT_ALIAS = "exact_alias"
    """The query is a name that has pointed at this entity — including one it no
    longer displays. History stays findable."""

    NORMALISED_NAME = "normalised_name"
    """The query and a recorded name share a comparable form: accents stripped,
    ``Surname, Forename`` reordered, a generational suffix dropped."""

    PREFIX = "prefix"
    """The query begins a recorded name. A candidate, never an answer."""

    CONTEXTUAL_MATCH = "contextual_match"
    """The query matched no name here, but matched recorded club or competition
    context. This is how *Arsenal* surfaces Arsenal's players as well as the
    club, and it is the weakest signal in the family."""

    AMBIGUOUS = "ambiguous"
    """The form that matched this entity matched another one just as well.

    A property of the match rather than of the entity: the same entity is
    unambiguous under a fuller query. Reported per row so that a caller reading
    one row in isolation still learns the match does not distinguish it."""


@unique
class ResolutionStatus(StrEnum):
    """What the registry currently records about this entity's identity."""

    CANONICAL = "canonical"
    """Identity settled. No merge produced it and nothing about it is queued."""

    CANONICAL_AFTER_MERGE = "canonical_after_merge"
    """This entity absorbed at least one other. The names of the absorbed
    entities are searchable and every one of them resolves here."""

    AWAITING_REVIEW = "awaiting_review"
    """A mention touching this entity is queued for a human decision. By our own
    record its identity is an open question, so nothing may auto-select it."""


@dataclass(frozen=True, slots=True)
class EntityMatch:
    """One candidate, with everything needed to decline to choose it."""

    entity_id: EntityId
    canonical_name: str
    entity_kind: EntityKind
    aliases: tuple[str, ...]
    context: tuple[str, ...]
    match_type: MatchType
    match_score: float
    resolution_status: ResolutionStatus
    matched_on: str
    """The recorded string this query actually hit. Without it a reader cannot
    tell whether *Ronaldo* matched a canonical name or a decade-old alias."""

    requires_context: bool
    """True when the query was a mononym and nothing narrowed it.

    Distinct from ambiguity. A mononym matching exactly one entity is still not
    an identification: it means we hold one *Fred*, not that this is the Fred
    being asked about."""

    merged_from: tuple[EntityId, ...]
    auto_selectable: bool
    """Whether a terminal may open this row without a human choosing it.

    The single predicate a UI is allowed to branch on, and everything this
    family refuses to do collapses to it being ``False``.

    A stored field rather than a computed property, because a property does not
    serialise: the client would have to recombine ``match_type``,
    ``requires_context`` and ``resolution_status`` itself, which is a second
    implementation of the refusal rules written in another language and revised
    on another schedule. See :func:`_auto_selectable` for the one that exists.
    """

    explanation: Explanation


@dataclass(frozen=True, slots=True)
class _Hit:
    """An intermediate match, before ambiguity across the result set is known."""

    entry: CatalogueEntry
    match_type: MatchType
    score: float
    matched_on: str


#: Score per match type. Fixed and named rather than tuned, because the ordering
#: between grades is the contract; the absolute numbers are not evidence of
#: anything and must never be read as a probability that the entity is correct.
_SCORES: dict[MatchType, float] = {
    MatchType.EXACT_CANONICAL: 1.0,
    MatchType.EXACT_ALIAS: 0.9,
    MatchType.NORMALISED_NAME: 0.75,
    MatchType.PREFIX: 0.5,
    MatchType.CONTEXTUAL_MATCH: 0.3,
    MatchType.AMBIGUOUS: 0.0,
}


def _auto_selectable(
    match_type: MatchType, *, requires_context: bool, status: ResolutionStatus
) -> bool:
    """The one place the refusal rules combine.

    A row may be opened unprompted only when the query hit a recorded name
    exactly, nothing else hit it as well, the name was not a bare mononym, and
    the registry is not holding this entity's identity open for review.
    """
    return (
        match_type in {MatchType.EXACT_CANONICAL, MatchType.EXACT_ALIAS}
        and not requires_context
        and status is not ResolutionStatus.AWAITING_REVIEW
    )


def _status(entry: CatalogueEntry) -> ResolutionStatus:
    if entry.awaiting_review:
        return ResolutionStatus.AWAITING_REVIEW
    if entry.merged_from:
        return ResolutionStatus.CANONICAL_AFTER_MERGE
    return ResolutionStatus.CANONICAL


def _classify(entry: CatalogueEntry, query: str, normal: str) -> _Hit | None:
    """The strongest way this query reaches this entry, or ``None``.

    Strongest-wins rather than every-match: an entity whose canonical name is an
    exact hit should not also be reported as a prefix candidate, and a result
    list that said both would be reporting one fact twice.
    """
    folded = query.casefold()

    exact, alias_score = _SCORES[MatchType.EXACT_CANONICAL], _SCORES[MatchType.EXACT_ALIAS]
    if folded == entry.canonical_name.casefold():
        return _Hit(entry, MatchType.EXACT_CANONICAL, exact, entry.canonical_name)
    for ref in entry.external_refs:
        if folded == ref.casefold():
            return _Hit(entry, MatchType.EXACT_CANONICAL, exact, ref)
    for alias in entry.aliases:
        if folded == alias.casefold():
            return _Hit(entry, MatchType.EXACT_ALIAS, alias_score, alias)

    if normal:
        query_forms = names.variants(query)
        for recorded in (entry.canonical_name, *entry.aliases):
            if query_forms & names.variants(recorded):
                return _Hit(
                    entry, MatchType.NORMALISED_NAME, _SCORES[MatchType.NORMALISED_NAME], recorded
                )

    if normal and len(normal) >= MIN_PREFIX_LENGTH:
        for recorded in (entry.canonical_name, *entry.aliases):
            if names.normalised(recorded).startswith(normal):
                return _Hit(entry, MatchType.PREFIX, _SCORES[MatchType.PREFIX], recorded)

    for hint in entry.context:
        if normal and names.normalised(hint).startswith(normal):
            return _Hit(
                entry, MatchType.CONTEXTUAL_MATCH, _SCORES[MatchType.CONTEXTUAL_MATCH], hint
            )
    return None


#: The grades that compete with one another for the same query. Context is
#: excluded: a club found by its name and a player found by that club's hint are
#: reached by different routes and are not rival readings of the query.
NAME_MATCH_TYPES: frozenset[MatchType] = frozenset(
    {
        MatchType.EXACT_CANONICAL,
        MatchType.EXACT_ALIAS,
        MatchType.NORMALISED_NAME,
        MatchType.PREFIX,
    }
)


def _ambiguous_forms(hits: Sequence[_Hit]) -> frozenset[str]:
    """Name forms that reached more than one entity.

    Keyed on the *normalised* string that matched, and deliberately **not** on
    the grade. ``Rodrigo`` typed against an entity recorded as ``Rodrigo`` and
    another recorded as ``Rodrígo`` grades as exact for the first and normalised
    for the second — and grading the collision would let the higher grade be
    auto-selected, which is the diacritic form of collapsing a mononym. Two
    entities whose names are the same name written two ways are two candidates.
    """
    seen: dict[str, set[EntityId]] = defaultdict(set)
    for hit in hits:
        if hit.match_type not in NAME_MATCH_TYPES:
            continue
        seen[names.normalised(hit.matched_on)].add(hit.entry.entity_id)
    return frozenset(form for form, ids in seen.items() if len(ids) > 1)


def entity_search(
    catalogue: Sequence[CatalogueEntry],
    query: str,
    *,
    kind: EntityKind | None = None,
    context: str | None = None,
    after: str | None = None,
    limit: int = 20,
) -> QueryResult[EntityMatch]:
    """Entities whose recorded names, references or context match ``query``.

    ``kind`` and ``context`` narrow the candidate set and are what lets a mononym
    become answerable: *Fred* is a question, *Fred, player, at Fenerbahçe* is a
    different question with an answer. Both are echoed on the result, so a caller
    can never read a narrowed answer as the whole picture.
    """
    stripped = query.strip()
    normal = names.normalised(stripped)
    narrowed_by_context = context is not None and bool(context.strip())

    hits: list[_Hit] = []
    if stripped:
        for entry in catalogue:
            if kind is not None and entry.kind is not kind:
                continue
            if narrowed_by_context and not _matches_context(entry, context or ""):
                continue
            hit = _classify(entry, stripped, normal)
            if hit is not None:
                hits.append(hit)

    ambiguous = _ambiguous_forms(hits)
    # A mononym narrowed by nothing is a candidate list however short it is.
    # `kind` alone does not narrow it: every Fred in the catalogue is a player.
    # Judged per row, because whether a single token is a collision hazard
    # depends on what kind of thing it names (see PERSONAL_KINDS).
    bare_mononym = names.is_mononym(stripped) and not narrowed_by_context

    rows: list[tuple[float, str, EntityMatch]] = []
    for hit in hits:
        is_ambiguous = (
            hit.match_type in NAME_MATCH_TYPES and names.normalised(hit.matched_on) in ambiguous
        )
        match_type = MatchType.AMBIGUOUS if is_ambiguous else hit.match_type
        score = _SCORES[MatchType.AMBIGUOUS] if is_ambiguous else hit.score
        status = _status(hit.entry)
        requires_context = bare_mononym and hit.entry.kind in PERSONAL_KINDS
        rows.append(
            (
                score,
                hit.entry.entity_id,
                EntityMatch(
                    entity_id=hit.entry.entity_id,
                    canonical_name=hit.entry.canonical_name,
                    entity_kind=hit.entry.kind,
                    aliases=hit.entry.aliases,
                    context=hit.entry.context,
                    match_type=match_type,
                    match_score=score,
                    resolution_status=status,
                    matched_on=hit.matched_on,
                    requires_context=requires_context,
                    merged_from=hit.entry.merged_from,
                    auto_selectable=_auto_selectable(
                        match_type, requires_context=requires_context, status=status
                    ),
                    explanation=_explain(hit, match_type, requires_context),
                ),
            )
        )

    return QueryResult(
        page=paginate_ranked(rows, ordering=Ordering.RELEVANCE, after=after, limit=limit),
        filters=AppliedFilters(),
        coverage=NAME_SCOPED,
    )


def _matches_context(entry: CatalogueEntry, context: str) -> bool:
    """Whether a recorded club or competition hint corroborates this entry.

    Recorded context only. Falling back to the entity's own name when it has no
    context would let a filter that narrowed nothing look as though it had, and
    a mononym would then appear corroborated by the very query that needs
    corroborating.
    """
    wanted = names.normalised(context)
    return any(names.normalised(hint) == wanted for hint in entry.context)


def _explain(hit: _Hit, match_type: MatchType, requires_context: bool) -> Explanation:
    steps = [
        ExplanationStep("entity", hit.entry.entity_id, hit.entry.canonical_name),
        ExplanationStep("matched", match_type.value, f"query reached {hit.matched_on!r}"),
    ]
    if hit.entry.merged_from:
        steps.append(
            ExplanationStep(
                "merge",
                hit.entry.entity_id,
                f"absorbed {len(hit.entry.merged_from)} entity(ies); their names resolve here",
            )
        )
    if match_type is MatchType.AMBIGUOUS:
        steps.append(
            ExplanationStep(
                "ambiguous",
                hit.entry.entity_id,
                "another entity matched this form just as well; nothing here chooses between them",
            )
        )
    if requires_context:
        steps.append(
            ExplanationStep(
                "mononym",
                hit.entry.entity_id,
                "a single-token name is never sufficient evidence of identity on its own",
            )
        )
    if hit.entry.awaiting_review:
        steps.append(
            ExplanationStep(
                "review",
                hit.entry.entity_id,
                "a mention touching this entity is queued for a human identity decision",
            )
        )
    return Explanation(tuple(steps))


def search_warnings(result: QueryResult[EntityMatch]) -> tuple[str, ...]:
    """What a caller must be told about this result before acting on it."""
    out: list[str] = []
    ambiguous = sum(1 for row in result.rows if row.match_type is MatchType.AMBIGUOUS)
    if ambiguous:
        out.append(
            f"{ambiguous} result(s) match the query equally well; nothing here chooses between them"
        )
    if result.rows and any(row.requires_context for row in result.rows):
        out.append(
            "the query is a single-token name; mononyms collide constantly and none of these "
            "results is an identification on its own"
        )
    if not result.rows:
        out.append(
            "no entity recorded under that name; absence of a record is not evidence that "
            "no such entity exists"
        )
    return tuple(out)


__all__ = [
    "MIN_PREFIX_LENGTH",
    "NAME_SCOPED",
    "EntityMatch",
    "MatchType",
    "ResolutionStatus",
    "entity_search",
    "search_warnings",
]

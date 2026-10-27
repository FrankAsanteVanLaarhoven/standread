"""The searchable view of the entity registry, as plain data.

Discovery has to answer questions about identity — which entity is canonical,
what names have ever pointed at it, which merge produced it — and identity lives
in the registry. The query layer may not hold a registry (ADR-0010, and the
boundary invariant that enforces it), so the shape it *may* hold is assembled
here and handed over as records.

**Derived on every read, never cached.** A merge or a split changes which entity
a name resolves to, and a search index that lagged behind them would keep
returning the entity a reviewer has already decided was wrong. That is not a
stale cache, it is a published answer about the wrong footballer. The registry
computes canonical identity from the merge log on every call for the same
reason, and this follows it rather than inventing a second answer.

This is deliberately unlike the relationship projection, which *is* a frozen
snapshot. A projection carries confidence that decays against the wall clock, so
rebuilding it inside a read would give two callers different numbers with
nothing explaining the difference. A catalogue entry is a pure function of
recorded identity decisions and has no such time dependence.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, fields

from nqfin.entities.models import Entity, EntityId, EntityKind
from nqfin.entities.registry import EntityRegistry

#: Every field a search may read. Written literally rather than derived from
#: :class:`CatalogueEntry`, because a set derived from the thing it constrains
#: grows silently when the thing does — the failure mode that let a retired
#: relationship type escape the vocabulary boundary in M5.1.1.
SEARCHABLE_FIELDS: frozenset[str] = frozenset(
    {
        "entity_id",
        "canonical_name",
        "kind",
        "aliases",
        "external_refs",
        "context",
        "merged_from",
        "awaiting_review",
    }
)

#: Attributes recorded on an entity or a mention that a search must never read.
#:
#: ``date_of_birth`` and ``nationality`` are personal data about a real person,
#: and a search field is a disclosure channel: a caller who can filter on them
#: can enumerate them, whether or not any response ever prints one. They stay
#: available to the matcher, where a date of birth *vetoes* a merge — using an
#: attribute to refuse a false identity is the opposite act from using it to
#: find people.
NON_SEARCHABLE_ATTRIBUTES: frozenset[str] = frozenset({"date_of_birth", "nationality"})


@dataclass(frozen=True, slots=True)
class CatalogueEntry:
    """One canonical entity, with every name that has ever pointed at it.

    Historical aliases stay searchable on purpose. A player whose feed name was
    corrected is still the player a journalist remembers under the old spelling,
    and a search that dropped it would answer "no such entity" about somebody we
    hold.
    """

    entity_id: EntityId
    """Always canonical. A merged-away id never appears here, so a result can
    never link to an entity a reviewer has already decided is a duplicate."""

    canonical_name: str
    kind: EntityKind
    aliases: tuple[str, ...]
    external_refs: tuple[str, ...]
    context: tuple[str, ...]
    """Club or competition context observed on mentions that resolved here.

    The only thing that distinguishes two footballers called Fred, and therefore
    the only thing that lets a mononym search return an answer at all."""

    merged_from: tuple[EntityId, ...]
    """Entity ids absorbed into this one. Empty for an entity never merged."""

    awaiting_review: bool
    """Whether a mention touching this entity is queued for a human decision.

    Surfaced so a terminal can decline to auto-select an entity whose identity
    is, by our own record, still an open question."""


def search_catalogue(registry: EntityRegistry) -> tuple[CatalogueEntry, ...]:
    """Assemble the searchable catalogue from recorded identity decisions.

    Reads only. Nothing here resolves a mention, records a decision, or touches
    the review queue — looking for a player must not be an editorial act.
    """
    absorbed: dict[EntityId, list[EntityId]] = defaultdict(list)
    for entity in registry.entities():
        canonical = registry.canonical_id(entity.id)
        if canonical != entity.id:
            absorbed[canonical].append(entity.id)

    names: dict[EntityId, set[str]] = defaultdict(set)
    refs: dict[EntityId, set[str]] = defaultdict(set)
    for entity in registry.entities():
        canonical = registry.canonical_id(entity.id)
        names[canonical] |= {entity.display_name, *entity.known_names}
        refs[canonical] |= set(entity.external_refs)

    context: dict[EntityId, set[str]] = defaultdict(set)
    for mention_id, resolution in registry.resolution_summaries().items():
        if resolution.entity_id is None:
            continue
        canonical = registry.canonical_id(resolution.entity_id)
        mention = registry.mention(mention_id)
        names[canonical].add(mention.name)
        if mention.club_hint:
            context[canonical].add(mention.club_hint)

    in_review: set[EntityId] = set()
    for item in registry.review_queue():
        if item.entity_id is not None:
            in_review.add(registry.canonical_id(item.entity_id))
        for candidate in item.review_candidates:
            in_review.add(registry.canonical_id(candidate))

    out: list[CatalogueEntry] = []
    for entity in registry.entities():
        if registry.canonical_id(entity.id) != entity.id:
            continue
        canonical_entity: Entity = registry.entity(entity.id)
        out.append(
            CatalogueEntry(
                entity_id=entity.id,
                canonical_name=canonical_entity.display_name,
                kind=canonical_entity.kind,
                aliases=tuple(sorted(names[entity.id] - {canonical_entity.display_name})),
                external_refs=tuple(sorted(refs[entity.id])),
                context=tuple(sorted(context[entity.id])),
                merged_from=tuple(sorted(absorbed[entity.id])),
                awaiting_review=entity.id in in_review,
            )
        )
    return tuple(sorted(out, key=lambda e: e.entity_id))


def catalogue_field_names() -> frozenset[str]:
    """The fields a catalogue entry actually carries, for the boundary sweep."""
    return frozenset(f.name for f in fields(CatalogueEntry))


__all__ = [
    "NON_SEARCHABLE_ATTRIBUTES",
    "SEARCHABLE_FIELDS",
    "CatalogueEntry",
    "catalogue_field_names",
    "search_catalogue",
]

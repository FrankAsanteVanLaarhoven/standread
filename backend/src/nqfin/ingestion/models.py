"""The ingestion contract.

Adapters do not write to the graph. They translate whatever a provider gives
them into the structures here, and the mapper applies those structures. That
separation exists so an adapter can be tested as a pure function - given this
payload, produce this record - and so the graph is only ever written by code
that enforces its invariants.

External keys, not internal ids
-------------------------------
Adapters never see a `SourceId` or `EvidenceId`. They emit stable, provider
scoped **external keys** (``x:12345``, ``sportradar:transfer:998``), and the
mapper resolves those to graph ids. This is what makes ingestion replay-safe:
re-processing the same payload resolves to the same nodes rather than creating
duplicates that would then be counted as independent corroboration.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

from nqfin.domain.enums import EvidenceKind, PublicationPermission, SourceDirectness


@dataclass(frozen=True, slots=True)
class RawItem:
    """A provider payload, normalised only as far as transport.

    Deliberately dumb. Everything interpretive - is this author a party to the
    event, is this a republication - is a *declared* field rather than something
    an adapter is expected to infer from text. Inference belongs behind an
    explicit flag someone can be held to, not buried in a regex.
    """

    provider: str
    external_id: str
    text: str
    author_handle: str
    published_at: datetime

    author_display_name: str = ""
    author_organisation: str | None = None
    url: str | None = None
    content_hash: str | None = None

    author_is_party: bool = False
    """The author is a party to the event: the club, the player, the agent on
    the deal. Never inferred from a verified badge or a follower count."""

    author_is_aggregator: bool = False
    """The author republishes others' reporting and adds nothing of its own."""

    repost_of_external_id: str | None = None
    """A verbatim republication. The strongest derivation signal there is."""

    quotes_external_id: str | None = None
    """A quote or commentary on another item."""

    cites_external_ids: tuple[str, ...] = ()
    """Other items this one draws on, e.g. a story crediting an earlier report."""

    def derivation_parents(self) -> tuple[str, ...]:
        """Every external id this item derives from, deduplicated in order.

        The single most important method in the ingestion layer. Anything this
        misses becomes an apparently independent origin, and apparent
        independence is how false stories get confirmed.
        """
        seen: list[str] = []
        for candidate in (
            self.repost_of_external_id,
            self.quotes_external_id,
            *self.cites_external_ids,
        ):
            if candidate and candidate not in seen:
                seen.append(candidate)
        return tuple(seen)


@dataclass(frozen=True, slots=True)
class SourceSpec:
    """The source an adapter says an item came from."""

    external_key: str
    display_name: str
    directness: SourceDirectness
    organisation_id: str | None = None
    root_source_external_key: str | None = None
    reliability_prior: float = 0.5
    """Adapters must not invent a track record. 0.5 means "unrated"; a real
    prior is set from an audited history, not from a provider's reputation."""

    protected: bool = False


@dataclass(frozen=True, slots=True)
class EvidenceSpec:
    """The evidence artefact an adapter extracted."""

    external_key: str
    kind: EvidenceKind
    summary: str
    permission: PublicationPermission
    obtained_at: datetime
    content_hash: str | None = None
    derived_from_external_keys: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class IngestionRecord:
    """One item, ready for the mapper. The complete adapter output."""

    source: SourceSpec
    evidence: EvidenceSpec


@dataclass(frozen=True, slots=True)
class IngestionResult:
    """What a batch did to the graph.

    ``stub_origins`` is the number of placeholder nodes created for derivation
    parents that were referenced but never seen. A number that keeps climbing
    means an adapter is citing items it never ingests, and should be
    investigated rather than tolerated.
    """

    evidence_ids: tuple[str, ...] = ()
    created: int = 0
    already_present: int = 0
    stub_origins: int = 0
    warnings: tuple[str, ...] = field(default_factory=tuple)

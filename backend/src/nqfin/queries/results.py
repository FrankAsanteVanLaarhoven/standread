"""The shape every query result shares.

Three things are carried on every envelope because ADR-0013 makes each of them
an editorial act if left implicit.

**The clock is named.** ``ORDER BY time`` with an unspecified clock is rejected
in review, because ranking "who broke it first" by ingestion time answers *when
our pipeline noticed*, which is a property of our infrastructure rather than of
journalism — and publishing it as a scoop attribution would be wrong about a
real person's work.

**Filters are echoed.** A caller must never receive a filtered result believing
it is complete. No family filters contested claims by default; a default that
hid them would make the platform quietly agree with whichever side has more
volume, which is the failure ADR-0003 exists to prevent, reintroduced at the
read layer.

**The explanation is part of the result, not a debugging affordance.** A
confidence figure a journalist cannot trace is one they cannot publish behind.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum, unique
from typing import Generic, TypeVar

from nqfin.domain.enums import Stance, TruthStatus

T = TypeVar("T")


@unique
class Clock(StrEnum):
    """Which clock an ordering sorts by. Never inferred, never defaulted."""

    EVENT = "event_time"
    """When it happened in football. Dating a medical by when we read about it
    is the wrong answer this distinction prevents."""

    PUBLICATION = "publication_time"
    """When a source said it. The only clock "who broke it first" may use."""

    INGESTION = "ingestion_time"
    """When we recorded it. An outage looks like a slow news day on this clock,
    so it answers questions about us and never about journalism."""


@unique
class Ordering(StrEnum):
    """What a page is ordered by when it is not ordered by a clock.

    Discovery is the one family whose ordering is not temporal. Labelling a
    relevance-ranked page with a clock name would be exactly the conflation
    ADR-0013 forbids — a caller would read "ingestion_time" and believe the top
    result is the newest record rather than the closest name match.
    """

    RELEVANCE = "relevance"


@unique
class OriginCertainty(StrEnum):
    """Whether the origin of an evidence chain is actually in the graph."""

    INGESTED = "ingested"
    """The origin is an evidence node we hold."""

    STUB = "stub"
    """The chain names a parent we never ingested. Reporting the earliest
    *known* assertion as the originator, when the graph records that something
    earlier existed, is a false attribution — so it is declared instead."""


@dataclass(frozen=True, slots=True)
class ExplanationStep:
    """One hop of the path that produced a result."""

    kind: str
    id: str
    detail: str


@dataclass(frozen=True, slots=True)
class Explanation:
    """The graph path behind a result. Never empty for a non-empty result."""

    steps: tuple[ExplanationStep, ...]

    def render(self) -> tuple[str, ...]:
        return tuple(f"{step.kind} {step.id}: {step.detail}" for step in self.steps)


@dataclass(frozen=True, slots=True)
class AppliedFilters:
    """What the caller asked to exclude, echoed back verbatim.

    ``statuses is None`` means no status filter was applied and contested claims
    are present. It is deliberately distinct from an empty tuple, which would be
    a filter matching nothing.
    """

    statuses: tuple[TruthStatus, ...] | None = None
    subject_entity_id: str | None = None
    source_id: str | None = None
    stance: Stance | None = None
    published_from: datetime | None = None
    published_to: datetime | None = None

    @property
    def filters_contested_claims(self) -> bool:
        """True when the caller explicitly excluded a contested status.

        Surfaced so a reader of the response can see that the result is a
        narrowed view rather than the whole picture.
        """
        if self.statuses is None:
            return False
        contested = {TruthStatus.DISPUTED, TruthStatus.FALSE_OR_MANIPULATED}
        return bool(contested - set(self.statuses))

    def describe(self) -> tuple[str, ...]:
        out: list[str] = []
        if self.statuses is None:
            out.append("status: no filter applied; contested claims are included")
        else:
            out.append("status: " + ", ".join(sorted(s.value for s in self.statuses)))
            if self.filters_contested_claims:
                out.append("warning: contested claims were excluded by an explicit filter")
        if self.subject_entity_id is not None:
            out.append(f"subject: {self.subject_entity_id}")
        if self.source_id is not None:
            out.append(f"source: {self.source_id}")
        if self.stance is not None:
            out.append(
                f"stance: {self.stance.value}; this source's other stance on the same claims "
                "is excluded"
            )
        if self.published_from is not None or self.published_to is not None:
            start = self.published_from.isoformat() if self.published_from else "the beginning"
            end = self.published_to.isoformat() if self.published_to else "now"
            out.append(f"published between {start} and {end}, on the publication clock")
        return tuple(out)


@dataclass(frozen=True, slots=True)
class Coverage:
    """What a family does *not* look at, declared on the result.

    A query named for a broad question and answering a narrow one is worse than
    no query. ``claims about an entity`` is the live case: a claim is
    attributable to an entity only through its proposition's mention endpoints,
    and most claims carry no proposition, so the honest scope is *relationship-
    bearing claims* until the legacy subject column is migrated — and that
    migration is blocked on a production census nothing in this repository can
    produce (ADR-0020).

    Declared rather than documented, because a caller reads the response and
    not the docstring.
    """

    scope: str
    includes_unstructured_claims: bool = False
    legacy_subjects_included: bool = False
    reason: str | None = None

    def describe(self) -> tuple[str, ...]:
        out = [f"scope: {self.scope}"]
        if not self.includes_unstructured_claims:
            out.append("claims carrying no structured proposition are not included")
        if not self.legacy_subjects_included:
            out.append("legacy subject_actor_ids values are not included")
        if self.reason:
            out.append(f"reason: {self.reason}")
        return tuple(out)


#: The scope every M5.2 entity-facing family is limited to, and why.
PROPOSITION_SCOPED = Coverage(
    scope="structured_proposition_endpoints",
    includes_unstructured_claims=False,
    legacy_subjects_included=False,
    reason="legacy subject migration blocked pending production census",
)

#: Families that read the whole graph and hide nothing.
FULL_GRAPH = Coverage(
    scope="all_claims_in_force",
    includes_unstructured_claims=True,
    legacy_subjects_included=False,
    reason=None,
)


@dataclass(frozen=True, slots=True)
class Page(Generic[T]):
    """One keyset page of results.

    Keyset rather than offset: an append-only graph grows under a paginated
    read, and offset pagination silently drops and duplicates rows when it does.

    ``cursor`` is the ``(clock value, id)`` of the last row, which is also the
    total ordering — timestamps collide, and a paginated query with a non-total
    order has the same defect as offset pagination by a different route.
    """

    rows: tuple[T, ...]
    ordered_by: Clock | Ordering
    cursor: str | None = None
    has_more: bool = False
    total: int | None = None
    """Rows this scan matched, before the page was cut — or ``None`` when the
    implementation cannot say.

    Real or absent, never estimated. The in-memory families here scan the whole
    candidate set to sort it, so the number costs nothing and a terminal can
    honestly render *showing 10 of 43*. A store-backed implementation that would
    need a second query to find out must leave this ``None`` rather than return
    a figure a reader would take for a count."""


@dataclass(frozen=True, slots=True)
class QueryResult(Generic[T]):
    """A page, plus everything needed to judge what it is not saying."""

    page: Page[T]
    filters: AppliedFilters = field(default_factory=AppliedFilters)
    coverage: Coverage = field(default_factory=lambda: FULL_GRAPH)
    as_of: datetime | None = None
    """What the system believed at this moment, or ``None`` for the present.

    First class rather than an option, because "why did we publish that" has to
    stay answerable months later, and that is the whole reason the graph is
    append-only."""

    @property
    def rows(self) -> tuple[T, ...]:
        return self.page.rows

    def summary(self) -> tuple[str, ...]:
        """What a caller should be told about this result before reading it."""
        lines = [
            f"{len(self.page.rows)} row(s), ordered by {self.page.ordered_by.value}",
            f"as of {self.as_of.isoformat() if self.as_of else 'now'}",
        ]
        lines.extend(self.filters.describe())
        lines.extend(self.coverage.describe())
        if self.page.has_more:
            lines.append("more rows available; page with the cursor")
        return tuple(lines)


def keyset(clock_value: datetime, row_id: str) -> str:
    """The total ordering key. Both halves, always.

    Ordering by a timestamp alone is not total: two assertions recorded in the
    same millisecond order arbitrarily, and a paginated read then drops one and
    repeats the other.
    """
    return f"{clock_value.isoformat()}|{row_id}"


def rank_key(score: float, row_id: str) -> str:
    """The total ordering key for a relevance-ranked page.

    Same discipline as :func:`keyset` and the same reason: scores collide
    constantly — two exact-alias matches score identically — so a page ordered
    on score alone is not totally ordered, and paginating a non-total order
    drops rows and repeats others.

    The score is stored as ``1 - score`` so that the string sorts ascending in
    the order a reader wants to read it: best match first. Six decimal places is
    the full precision every score in this module is constructed at.
    """
    if not 0.0 <= score <= 1.0:
        raise ValueError(f"match score {score} is outside [0, 1]")
    return f"{1.0 - score:.6f}|{row_id}"


def paginate_ranked(
    rows: Sequence[tuple[float, str, T]], *, ordering: Ordering, after: str | None, limit: int
) -> Page[T]:
    """Sort by ``(score descending, id ascending)`` and return one keyset page.

    Keyset over a rank rather than a clock. Offset would be worse here than
    anywhere else: the catalogue this reads is derived from identity decisions,
    so a merge landing between two pages renumbers everything after it.
    """
    if limit < 1:
        raise ValueError("limit must be at least 1")
    keyed = sorted(((rank_key(score, row_id), row) for score, row_id, row in rows))
    # Counted before the cursor is applied. "Showing 10 of 43" must mean the same
    # thing on page four as on page one; counting what remains would make the
    # total shrink as a reader walks through it.
    total = len(keyed)
    if after is not None:
        keyed = [entry for entry in keyed if entry[0] > after]
    window = keyed[:limit]
    return Page(
        rows=tuple(row for _, row in window),
        ordered_by=ordering,
        cursor=window[-1][0] if window else None,
        has_more=len(keyed) > len(window),
        total=total,
    )


def paginate(
    rows: Sequence[tuple[datetime, str, T]], *, clock: Clock, after: str | None, limit: int
) -> Page[T]:
    """Sort by ``(clock value, id)`` and return one keyset page.

    Takes the sort key alongside each row so that no caller can sort by one
    clock and label the result with another.
    """
    if limit < 1:
        raise ValueError("limit must be at least 1")
    ordered = sorted(rows, key=lambda row: (row[0], row[1]))
    total = len(ordered)  # before the cursor; see paginate_ranked
    if after is not None:
        ordered = [row for row in ordered if keyset(row[0], row[1]) > after]
    window = ordered[:limit]
    return Page(
        rows=tuple(row[2] for row in window),
        ordered_by=clock,
        cursor=keyset(window[-1][0], window[-1][1]) if window else None,
        has_more=len(ordered) > len(window),
        total=total,
    )

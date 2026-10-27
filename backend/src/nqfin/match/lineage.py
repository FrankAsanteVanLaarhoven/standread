"""Which revision is in force, and what one provider's fixture did.

Pure. It reads records and computes over them; it opens nothing, stamps
nothing, and imports no storage. That is what lets the same functions serve a
live read, a restart reconstruction and a test fixture without three answers.

**Everything here is scoped to one provenance lineage.** A lineage is one
source's account of one thing, and no function below ever compares two of them.
Deciding which provider is right is projection, and projection is M6.5-D
(ADR-0022). What these functions answer is the strictly weaker question the
earlier increments are allowed to ask: *what did this source last say?*

Head derivation
===============

A revision names the one it replaces. The head of a chain is therefore the
revision nothing names — computed, never stored.

The alternative, a stored ``is_head`` flag, needs a second write after the
append. Between the two writes storage holds a revision no reader can see, and
a process killed in that window leaves a chain whose head is the record it was
about to stop being. Deriving the head removes the window instead of narrowing
it.

Three properties make "exactly one head" true, and they are separable:

1. one opening revision per chain — enforced by storage;
2. no fork, so one revision cannot have two successors — enforced by storage;
3. exactly one head, which follows from (1) and (2) over a finite append-only
   chain and from neither alone.

:func:`forks` and :func:`heads` recompute (2) and (3) rather than trusting
them. A backend without the constraints, an import from a system that had none,
or a future migration that drops one would otherwise present a fork as a
silently arbitrary answer.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from enum import StrEnum, unique
from typing import Any, Protocol, TypeVar

from nqfin.domain.ids import SourceId
from nqfin.match.fixture import FixtureState, is_legal_transition
from nqfin.match.ids import FixtureId
from nqfin.match.models import MatchObservation, ObservationKind

#: The declared policy this module implements, named so a result can cite it.
#:
#: **The in-force clock reading for one lineage is the head of its revision
#: chain.** Not the latest by ingestion time, and not the largest reading.
#:
#: Ordering by ingestion time would let a stale packet arriving late win, which
#: is the ordinary behaviour of a reconnecting feed replaying its buffer.
#: Ordering by the reading itself would discard every backward correction — a
#: goal restamped from 63:00 to 61:00 is the correction this domain exists to
#: carry, and a policy that takes the maximum silently keeps the wrong minute.
#:
#: Versioned because it will be argued with. A result citing `ClockHeadPolicyV1`
#: says which rule produced it; a result citing nothing cannot be re-derived
#: after the rule changes.
CLOCK_HEAD_POLICY = "ClockHeadPolicyV1"


class Revisable(Protocol):
    """A record that can be superseded by a later revision of itself."""

    @property
    def id(self) -> str: ...

    @property
    def supersedes(self) -> str | None: ...


R = TypeVar("R", bound=Revisable)


@unique
class LineageFinding(StrEnum):
    """Why a set of revisions is not a lineage, named so a caller can branch.

    Prose is not a contract. Every one of these was previously a sentence
    inside a generic error, so a caller wanting to treat a forged import
    differently from a genuine fork had to match on English — and the first
    time somebody improved the wording, that caller broke silently.

    The four are kept distinct because they have different causes and
    different remedies. A fork means two writers raced past a constraint; a
    dangling predecessor means rows were pruned or partially imported; a
    cross-lineage succession means one provider's chain was pointed at
    another's, which is reconciliation performed by an INSERT; a cycle cannot
    be written through the insert-only tier at all and means the rows did not
    come through it.
    """

    FORK = "MATCH_LINEAGE_FORK"
    DANGLING_PREDECESSOR = "MATCH_LINEAGE_DANGLING_PREDECESSOR"
    CROSS_LINEAGE_SUCCESSION = "MATCH_LINEAGE_CROSS_LINEAGE_SUCCESSION"
    CYCLE = "MATCH_LINEAGE_CYCLE"


#: What a successor must share with the revision it supersedes.
#:
#: Applied to whichever of these a record carries: a competition has no
#: fixture and no kind, so requiring all three would make the check a no-op
#: for the record types that have fewer.
#:
#: These mirror the composite foreign keys exactly — `(supersedes, source_id)`
#: for a competition, `+fixture_id` for a team sheet, `+kind` for an
#: observation — so this can refuse nothing the database would have accepted.
LINEAGE_KEYS: tuple[str, ...] = ("fixture_id", "source_id", "kind")


@dataclass(frozen=True, slots=True)
class LineageIssue:
    """One named defect in a set of revisions.

    Carries the records involved rather than only a message, so a caller can
    quarantine exactly the affected chain instead of discarding the load.
    """

    code: LineageFinding
    detail: str
    records: tuple[str, ...]

    def __str__(self) -> str:
        return f"{self.code.value}: {self.detail}"


class LineageError(ValueError):
    """The stored revisions do not form the chains they claim to.

    Carries :attr:`code` when it was raised for a named condition, so the
    machine-readable vocabulary is the same whether a caller inspected with
    :func:`lineage_findings` or was raised at by :func:`chain`.
    """

    def __init__(self, message: str, code: LineageFinding | None = None) -> None:
        super().__init__(message)
        self.code = code


def _lineage_of(record: Any) -> dict[str, str]:
    return {
        key: str(getattr(record, key))
        for key in LINEAGE_KEYS
        if getattr(record, key, None) is not None
    }


def _mismatched_keys(record: Any, predecessor: Any) -> tuple[tuple[str, str, str], ...]:
    mine = _lineage_of(record)
    theirs = _lineage_of(predecessor)
    return tuple(
        (key, mine[key], theirs[key])
        for key in sorted(mine.keys() & theirs.keys())
        if mine[key] != theirs[key]
    )


def heads(records: Iterable[R]) -> tuple[R, ...]:
    """Every record no other record in ``records`` supersedes.

    Order is preserved from the input, so a caller that passed a deterministic
    order gets one back. Nothing here sorts by time: a head is a structural
    fact about the chain, and sorting would invite a reader to believe the
    order means recency.
    """
    materialised = list(records)
    replaced = {r.supersedes for r in materialised if r.supersedes is not None}
    return tuple(r for r in materialised if r.id not in replaced)


def forks(records: Iterable[R]) -> dict[str, tuple[str, ...]]:
    """Revisions with more than one successor, mapped to those successors.

    Empty is the only correct answer, and it is checked rather than assumed:
    a fork means two revisions each claim to replace the same predecessor, so
    the chain has two heads and "what did this source last say" has two
    answers. Returning them rather than raising lets a caller decide whether
    that is a load-time refusal or a finding to publish.
    """
    successors: dict[str, list[str]] = {}
    for record in records:
        if record.supersedes is not None:
            successors.setdefault(record.supersedes, []).append(record.id)
    return {
        predecessor: tuple(sorted(ids)) for predecessor, ids in successors.items() if len(ids) > 1
    }


def lineage_findings(records: Iterable[R]) -> tuple[LineageIssue, ...]:
    """Every named defect in ``records``, without raising.

    The inspection half of the rule. Whether invalid rows remain readable is a
    separate question from whether a canonical head may be emitted, and
    collapsing the two would force a caller to choose between seeing the
    problem and seeing the data.

    All four conditions are reported, not just the first: a partial import can
    produce several at once, and stopping at the first would send an operator
    round the loop once per defect.
    """
    materialised = list(records)
    by_id = {record.id: record for record in materialised}
    issues: list[LineageIssue] = []

    for predecessor, successors in sorted(forks(materialised).items()):
        issues.append(
            LineageIssue(
                code=LineageFinding.FORK,
                detail=f"{predecessor} is superseded by {', '.join(successors)}",
                records=(predecessor, *successors),
            )
        )

    for record in materialised:
        if record.supersedes is not None and record.supersedes not in by_id:
            issues.append(
                LineageIssue(
                    code=LineageFinding.DANGLING_PREDECESSOR,
                    detail=f"{record.id} supersedes {record.supersedes}, which is not present",
                    records=(record.id,),
                )
            )

    for record in materialised:
        if record.supersedes is None or record.supersedes not in by_id:
            continue
        for key, mine, theirs in _mismatched_keys(record, by_id[record.supersedes]):
            issues.append(
                LineageIssue(
                    code=LineageFinding.CROSS_LINEAGE_SUCCESSION,
                    detail=(
                        f"{record.id} supersedes {record.supersedes} across {key} "
                        f"({mine} != {theirs})"
                    ),
                    records=(record.id, record.supersedes),
                )
            )

    for start in sorted(by_id):
        seen: set[str] = set()
        cursor: str | None = start
        while cursor is not None and cursor not in seen:
            seen.add(cursor)
            step = by_id.get(cursor)
            cursor = None if step is None else step.supersedes
        if cursor is not None:
            issues.append(
                LineageIssue(
                    code=LineageFinding.CYCLE,
                    detail=f"the chain through {start} loops at {cursor}",
                    records=tuple(sorted(seen)),
                )
            )
            break  # one report per cyclic set; every member would repeat it

    return tuple(issues)


def trusted_heads(records: Iterable[R]) -> tuple[R, ...]:
    """The heads, but only when the lineage is sound.

    This is the invariant, executable::

        valid lineage    -> exactly one head per chain
        invalid lineage  -> a named finding, and no trusted head
        never            -> a chain that quietly disappears

    :func:`heads` is the raw structural answer and stays available, because a
    tool investigating a broken import needs to see what the rows claim. This
    is what a *reader* should use: a head derived from a set that contains a
    fork, a cycle or a cross-lineage edge is an arbitrary answer wearing the
    authority of a computed one.

    Returning ``()`` rather than raising is deliberate — the caller has already
    been told what is wrong by :func:`lineage_findings`, and a reader that must
    catch an exception to render an empty panel ends up catching it too widely.
    """
    if lineage_findings(records):
        return ()
    return heads(records)


def chain(records: Sequence[R], head_id: str) -> tuple[R, ...]:
    """The revisions behind ``head_id``, oldest first.

    Raises rather than truncating when the chain names a revision that is not
    present. A silently short chain reads as a record with no correction
    history, which is the opposite of what a missing link means.
    """
    by_id = {r.id: r for r in records}
    if head_id not in by_id:
        raise LineageError(f"{head_id} is not among the records supplied")

    walked: list[R] = []
    seen: set[str] = set()
    cursor: str | None = head_id
    while cursor is not None:
        if cursor in seen:
            raise LineageError(
                f"revision chain through {head_id} is cyclic at {cursor}",
                LineageFinding.CYCLE,
            )
        seen.add(cursor)
        record = by_id.get(cursor)
        if record is None:
            raise LineageError(
                f"revision {walked[-1].id} supersedes {cursor}, which is not among "
                "the records supplied",
                LineageFinding.DANGLING_PREDECESSOR,
            )
        walked.append(record)
        cursor = record.supersedes
    return tuple(reversed(walked))


# ---------------------------------------------------------------------------
# Fixture lifecycle, per lineage
# ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class LifecycleFinding:
    """A transition one source's own account cannot legally contain.

    A finding rather than a refusal. Storage accepted the assertion, because
    refusing it would drop a provider's account and no later append recovers
    what was never written. What the system owes instead is to say so: a feed
    reporting a match postponed after kickoff is mis-stamped, and this is where
    that becomes visible.
    """

    observation_id: str
    from_state: FixtureState
    to_state: FixtureState
    detail: str


@dataclass(frozen=True, slots=True)
class Lifecycle:
    """One source's fixture-state history for one fixture."""

    fixture_id: FixtureId
    source_id: SourceId
    entries: tuple[MatchObservation, ...]
    """In-force state assertions in publication order, oldest first."""

    findings: tuple[LifecycleFinding, ...]

    @property
    def current(self) -> FixtureState | None:
        """The last state this source asserted, or None if it asserted none.

        Deliberately not called ``state``. It is what one provider last said,
        not what the fixture is — no method here has enough information to
        answer the second question.
        """
        if not self.entries:
            return None
        return self.entries[-1].fixture_state


def _publication_order(observation: MatchObservation) -> tuple[object, ...]:
    """Order one source's own assertions by when that source published them.

    Publication time is the only clock that answers "who said what first"
    (ADR-0013). Ingestion time would reorder a provider's account according to
    our own outage, and event time is frequently absent.

    Ties break on ingestion time and then on id, so the order is total. An
    unstable order would make a reconstruction depend on row order, and two
    replicas would disagree about a fixture's history.
    """
    return (observation.published_at, observation.ingested_at, observation.id)


def lifecycles(observations: Iterable[MatchObservation]) -> tuple[Lifecycle, ...]:
    """One :class:`Lifecycle` per (fixture, source) that asserted any state.

    Grouped by source and never merged. Two providers disagreeing about whether
    a match has kicked off produce two lifecycles, both complete, neither
    preferred — which is the case M6.5 exists to model.
    """
    relevant = [o for o in observations if o.kind is ObservationKind.FIXTURE_STATE_CHANGE]
    in_force = heads(relevant)

    grouped: dict[tuple[FixtureId, SourceId], list[MatchObservation]] = {}
    for observation in in_force:
        grouped.setdefault((observation.fixture_id, observation.source_id), []).append(observation)

    built: list[Lifecycle] = []
    for (fixture_id, source_id), group in sorted(grouped.items()):
        entries = tuple(sorted(group, key=_publication_order))
        findings: list[LifecycleFinding] = []
        previous: FixtureState | None = None
        for entry in entries:
            state = entry.fixture_state
            if state is None:  # pragma: no cover - the model forbids it
                continue
            if not is_legal_transition(previous, state):
                origin = previous.value if previous is not None else "<no state>"
                findings.append(
                    LifecycleFinding(
                        observation_id=entry.id,
                        from_state=previous if previous is not None else state,
                        to_state=state,
                        detail=(
                            f"{source_id} asserts {origin} -> {state.value} for "
                            f"{fixture_id}, which the fixture table does not permit"
                        ),
                    )
                )
            previous = state
        built.append(
            Lifecycle(
                fixture_id=fixture_id,
                source_id=source_id,
                entries=entries,
                findings=tuple(findings),
            )
        )
    return tuple(built)


# ---------------------------------------------------------------------------
# Clock heads, per lineage
# ---------------------------------------------------------------------------

#: Observation kinds whose in-force revision is a statement about the clock.
CLOCK_BEARING_KINDS: frozenset[ObservationKind] = frozenset(
    {
        ObservationKind.PERIOD_START,
        ObservationKind.PERIOD_END,
        ObservationKind.CLOCK_STOPPED,
        ObservationKind.CLOCK_RESUMED,
    }
)


@dataclass(frozen=True, slots=True)
class ClockHead:
    """The in-force clock assertion for one lineage, and the rule behind it."""

    fixture_id: FixtureId
    source_id: SourceId
    observation: MatchObservation
    revisions: int
    """How many revisions stand behind this head. One means never corrected."""

    policy: str = CLOCK_HEAD_POLICY


def clock_heads(observations: Iterable[MatchObservation]) -> tuple[ClockHead, ...]:
    """The in-force clock assertion per (fixture, source, feed key).

    One head per *chain*, not per fixture. A source filing two clock chains for
    one fixture — a period start and a stoppage, or two chains under different
    feed keys — yields two heads, and choosing between them is not a question
    this function is allowed to answer.

    A head whose reading is *earlier* than its predecessor's is normal and is
    returned unremarked: that is a correction arriving, and
    :data:`CLOCK_HEAD_POLICY` exists precisely so that it is not discarded in
    favour of the larger number.
    """
    materialised = [o for o in observations if o.kind in CLOCK_BEARING_KINDS]
    built: list[ClockHead] = []
    for head in heads(materialised):
        built.append(
            ClockHead(
                fixture_id=head.fixture_id,
                source_id=head.source_id,
                observation=head,
                revisions=len(chain(materialised, head.id)),
            )
        )
    return tuple(sorted(built, key=lambda h: (h.fixture_id, h.source_id, h.observation.id)))


__all__ = [
    "CLOCK_BEARING_KINDS",
    "CLOCK_HEAD_POLICY",
    "LINEAGE_KEYS",
    "ClockHead",
    "Lifecycle",
    "LifecycleFinding",
    "LineageError",
    "LineageFinding",
    "LineageIssue",
    "Revisable",
    "chain",
    "clock_heads",
    "forks",
    "heads",
    "lifecycles",
    "lineage_findings",
    "trusted_heads",
]

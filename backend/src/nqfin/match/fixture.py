"""The fixture lifecycle, and the record required to leave it.

Organising rule: **a fixture's state answers "where is the ball", never "does
the result stand".** An abandoned match later awarded 3-0 stays `ABANDONED` and
carries a separate result claim. Folding the award into the state would record
"the match completed" and "the match was stopped at 60' and a result given"
identically, and the second is the one a reader needs flagged.

The vocabulary splits at kickoff, and that split is most of the table:
`POSTPONED` and `CANCELLED` are pre-kickoff facts, `SUSPENDED` and `ABANDONED`
are post-kickoff ones. A feed reporting a match "postponed" after kickoff is
mis-stamped, and refusing that edge is how it gets caught.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from enum import StrEnum, unique
from types import MappingProxyType

from pydantic import BaseModel, ConfigDict

from nqfin.domain.errors import IllegalTransitionError
from nqfin.domain.ids import ClaimId, EventId, PrincipalId
from nqfin.match.clocks import IngestedAt
from nqfin.match.ids import FixtureId
from nqfin.match.period import Period


@unique
class FixtureState(StrEnum):
    SCHEDULED = "scheduled"
    POSTPONED = "postponed"
    DELAYED = "delayed"
    LIVE = "live"
    SUSPENDED = "suspended"
    ABANDONED = "abandoned"
    FINISHED = "finished"
    CANCELLED = "cancelled"


F = FixtureState

#: States from which each state may be entered.
LEGAL_PREDECESSORS: Mapping[FixtureState, frozenset[FixtureState]] = MappingProxyType(
    {
        F.SCHEDULED: frozenset({F.POSTPONED}),
        # Feeds report the exception and rarely the return to normal, so a
        # delay is reachable from a postponement without a scheduled hop.
        F.DELAYED: frozenset({F.SCHEDULED, F.POSTPONED}),
        # Not from LIVE. A kicked-off match is suspended or abandoned; a
        # postponement afterwards is a mis-stamped feed.
        F.POSTPONED: frozenset({F.SCHEDULED, F.DELAYED}),
        F.LIVE: frozenset({F.SCHEDULED, F.DELAYED, F.POSTPONED, F.SUSPENDED, F.ABANDONED}),
        F.SUSPENDED: frozenset({F.LIVE}),
        F.ABANDONED: frozenset({F.LIVE, F.SUSPENDED}),
        # Only from LIVE. Reaching it from SUSPENDED or ABANDONED would let an
        # awarded result and a completed match read alike.
        F.FINISHED: frozenset({F.LIVE}),
        F.CANCELLED: frozenset({F.SCHEDULED, F.DELAYED, F.POSTPONED}),
    }
)

#: States with no ordinary successor.
#:
#: `ABANDONED` is deliberately **not** here, for the reason
#: :mod:`nqfin.domain.transfer` gives for `OFFICIALLY_ANNOUNCED`: matches
#: abandoned mid-half are resumed from that minute, and a terminal `ABANDONED`
#: would force the resumed half onto a second fixture id — splitting one match
#: across two timelines so that neither answers what the score was.
#:
#: `ABANDONED -> SCHEDULED` is still refused: a replay from scratch is a *new*
#: fixture, and putting its events on the abandoned fixture's timeline makes
#: every derived score the sum of two matches.
TERMINAL_STATES: frozenset[FixtureState] = frozenset({F.FINISHED, F.CANCELLED})

#: Every state may open a sequence. A season backfilled from an archive arrives
#: entirely at `FINISHED`, and refusing that would refuse the ordinary case of
#: not having watched it live.
OPENING_STATES: frozenset[FixtureState] = frozenset(FixtureState)

#: Transitions reachable **only** through a recorded reopening.
#:
#: `CANCELLED -> LIVE` is absent on purpose and cannot be reopened into: no
#: kickoff was ever recorded, so every minute derived against it is unanchored.
#: A cancelled fixture that is played is a new fixture.
REOPENABLE_PREDECESSORS: Mapping[FixtureState, frozenset[FixtureState]] = MappingProxyType(
    {
        F.LIVE: frozenset({F.FINISHED}),
        F.SCHEDULED: frozenset({F.CANCELLED}),
    }
)


def is_legal_transition(current: FixtureState | None, target: FixtureState) -> bool:
    """Whether ``target`` may be entered from ``current`` in the ordinary course.

    **Deliberately does not consult** :data:`REOPENABLE_PREDECESSORS`. Reopening
    a finished fixture is an editorial act with a decider and a reason, not a
    state this function can wave through, and there is no ``force: bool`` here
    for the same reason: such a flag stays False until the first incident, and
    the caller who passes True is recorded nowhere.
    """
    if current is None:
        return target in OPENING_STATES
    if current in TERMINAL_STATES:
        return False
    if current == target:
        return True  # A repeated state assertion is a duplicate, not a defect.
    return current in LEGAL_PREDECESSORS[target]


def assert_legal_transition(current: FixtureState | None, target: FixtureState) -> None:
    """Raise :class:`IllegalTransitionError` if the transition is not permitted."""
    if not is_legal_transition(current, target):
        origin = current.value if current is not None else "<new fixture>"
        raise IllegalTransitionError(
            f"fixture transition {origin} -> {target.value} is not legal; "
            "a finished fixture is reopened by a recorded decision, not by asserting a state"
        )


def validate_sequence(states: Sequence[FixtureState]) -> None:
    """Validate one source's observed sequence for a fixture."""
    previous: FixtureState | None = None
    for state in states:
        assert_legal_transition(previous, state)
        previous = state


def reachable_from(current: FixtureState | None) -> frozenset[FixtureState]:
    """Every state legally enterable in one ordinary step from ``current``."""
    return frozenset(state for state in FixtureState if is_legal_transition(current, state))


class FixtureReopening(BaseModel):
    """A recorded decision to move a fixture out of a terminal state.

    A record rather than a flag. The whole point is that reopening leaves a
    decider, a reason and a claim behind it — the same shape the provenance
    graph already uses for re-examining a dependency.
    """

    model_config = ConfigDict(frozen=True, extra="forbid")

    id: EventId
    fixture_id: FixtureId
    from_state: FixtureState
    to_state: FixtureState
    decided_by: PrincipalId
    """Who decided. A security identity, never a football entity (ADR-0020)."""
    claim_id: ClaimId
    """What the decision rests on. A reopening without a claim is an assertion
    with no provenance, which is the thing this domain refuses everywhere else."""
    reason: str
    decided_at: IngestedAt


def is_legal_reopening(decision: FixtureReopening) -> bool:
    return decision.from_state in REOPENABLE_PREDECESSORS.get(decision.to_state, frozenset())


def assert_legal_reopening(decision: FixtureReopening) -> None:
    """Raise unless this reopening is one the policy permits at all.

    `CANCELLED -> LIVE` fails here as well as in the ordinary table. There is no
    path to it, by any authority, because the fixture has no recorded kickoff to
    anchor a clock against.
    """
    if not is_legal_reopening(decision):
        raise IllegalTransitionError(
            f"fixture reopening {decision.from_state.value} -> {decision.to_state.value} "
            "is not a permitted reopening"
        )


#: Which periods a fixture in each state may be observed at.
#:
#: Total over :class:`FixtureState`, so a state added without a decision here is
#: a build failure rather than an unchecked combination.
PERMITTED_PERIODS: Mapping[FixtureState, frozenset[Period | None]] = MappingProxyType(
    {
        F.SCHEDULED: frozenset({None}),
        F.DELAYED: frozenset({None}),
        F.POSTPONED: frozenset({None}),
        F.CANCELLED: frozenset({None}),
        F.LIVE: frozenset(Period) - {Period.FULL_TIME},
        # Frozen at whatever it was. This is what preserves the 63' that a
        # period-shaped `ABANDONED` member would have discarded.
        F.SUSPENDED: frozenset(Period) - {Period.FULL_TIME},
        F.ABANDONED: frozenset(Period) - {Period.FULL_TIME},
        F.FINISHED: frozenset({Period.FULL_TIME}),
    }
)


def assert_consistent(state: FixtureState, period: Period | None) -> None:
    """Raise if a fixture state and a match period cannot hold together.

    **Deliberately not called by** :func:`assert_legal_transition`. The two facts
    arrive from different feeds seconds apart and will be transiently
    inconsistent; folding this into the transition guard would force ingestion
    to buffer, reorder or drop provider assertions, and a dropped assertion is
    the one thing this milestone exists to keep.

    What it catches when a reader asks for both at once: a fixture recorded
    `FINISHED` while its period is `SECOND_HALF` publishes a final score for a
    match still being played, and the mirror image leaves a live tile asserting
    play that ended an hour ago. Both come from one mechanism — a calendar feed
    and a pitch feed updating one fixture out of order.
    """
    if period not in PERMITTED_PERIODS[state]:
        shown = period.value if period is not None else "<no period>"
        raise IllegalTransitionError(f"a {state.value} fixture cannot be at {shown}")


__all__ = [
    "LEGAL_PREDECESSORS",
    "OPENING_STATES",
    "PERMITTED_PERIODS",
    "REOPENABLE_PREDECESSORS",
    "TERMINAL_STATES",
    "FixtureReopening",
    "FixtureState",
    "assert_consistent",
    "assert_legal_reopening",
    "assert_legal_transition",
    "is_legal_reopening",
    "is_legal_transition",
    "reachable_from",
    "validate_sequence",
]

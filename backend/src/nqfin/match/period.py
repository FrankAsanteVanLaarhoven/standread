"""The football clock's periods, and the order they may occur in.

**Admission rule for this vocabulary: a period member is admissible only if it
cannot displace a reading.** `FULL_TIME` passes — nothing follows it, so nothing
is lost by recording it. `SUSPENDED` and `ABANDONED` fail, and that is why they
are absent here and present in :class:`~nqfin.match.fixture.FixtureState`
instead.

The failure that rule prevents is unrecoverable, which is rare enough to be
worth stating. A match abandoned at 63' whose period becomes `ABANDONED` has
lost the 63'. Not stored wrongly — *never captured*, so no later append can
correct it, and the append-only design that makes every other mistake fixable
does nothing here. A suspension instead changes no period at all: it sets
`clock_running` false on an observation and the fixture's own state to
`SUSPENDED`, and resumption continues the period that was already running.

The same argument rejects `PRE_MATCH`: `period is None` already says it, and
adding a member would stop `period is not None` meaning "the ball has been in
play".

**This table detects impossibility, not incompleteness.** A terse feed that
emits only period starts jumps `FIRST_HALF -> SECOND_HALF` without reporting
half-time, and that is ordinary rather than wrong. `FIRST_HALF ->
PENALTY_SHOOTOUT` is impossible in any competition and is what the table is for.
A table that fired on every terse feed would be muted within a week, and a muted
detector is worse than none.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from enum import StrEnum, unique
from types import MappingProxyType

from nqfin.domain.errors import IllegalTransitionError


@unique
class Period(StrEnum):
    """Where the football clock is. Never where the wall clock is."""

    FIRST_HALF = "first_half"
    HALF_TIME = "half_time"
    SECOND_HALF = "second_half"

    BEFORE_EXTRA_TIME = "before_extra_time"
    """The break between full time and extra time.

    Its own member rather than folded into `SECOND_HALF` or `EXTRA_TIME_...`,
    because for those five minutes the ball is not in play — and a command
    centre that believes it is will telestrate a stationary pitch."""

    EXTRA_TIME_FIRST_HALF = "extra_time_first_half"
    EXTRA_TIME_HALF_TIME = "extra_time_half_time"
    EXTRA_TIME_SECOND_HALF = "extra_time_second_half"
    PENALTY_SHOOTOUT = "penalty_shootout"
    FULL_TIME = "full_time"


P = Period

#: Periods from which each period may be entered.
#:
#: Modelled as predecessors rather than a chain for the same reason
#: :mod:`nqfin.domain.transfer` does: real sequences skip. A feed reporting only
#: period starts never emits `HALF_TIME`, and refusing its `SECOND_HALF` would
#: reject a correct stream for being terse.
LEGAL_PREDECESSORS: Mapping[Period, frozenset[Period]] = MappingProxyType(
    {
        P.FIRST_HALF: frozenset(),
        P.HALF_TIME: frozenset({P.FIRST_HALF}),
        P.SECOND_HALF: frozenset({P.HALF_TIME, P.FIRST_HALF}),
        P.BEFORE_EXTRA_TIME: frozenset({P.SECOND_HALF}),
        P.EXTRA_TIME_FIRST_HALF: frozenset({P.BEFORE_EXTRA_TIME, P.SECOND_HALF}),
        P.EXTRA_TIME_HALF_TIME: frozenset({P.EXTRA_TIME_FIRST_HALF}),
        P.EXTRA_TIME_SECOND_HALF: frozenset({P.EXTRA_TIME_HALF_TIME, P.EXTRA_TIME_FIRST_HALF}),
        # Straight from the second half in competitions that skip extra time —
        # the Community Shield, and the EFL Cup since 2018-19. Deliberately not
        # reachable from either extra-time interval or from the first half:
        # those absences are what catch a shootout stamped against the wrong
        # period or the wrong fixture.
        P.PENALTY_SHOOTOUT: frozenset({P.EXTRA_TIME_SECOND_HALF, P.SECOND_HALF}),
        P.FULL_TIME: frozenset({P.SECOND_HALF, P.EXTRA_TIME_SECOND_HALF, P.PENALTY_SHOOTOUT}),
    }
)

#: The only period with no successor.
TERMINAL_PERIODS: frozenset[Period] = frozenset({P.FULL_TIME})

#: Every period may open a sequence.
#:
#: Not a weakening. A season backfilled from an archive arrives entirely at
#: `FULL_TIME`, and a feed subscribed to at 70' opens at `SECOND_HALF`. Refusing
#: those would refuse the ordinary case of not having been there from kickoff.
OPENING_PERIODS: frozenset[Period] = frozenset(Period)

#: Strictly increasing, so a sequence that goes backwards is detectable without
#: consulting the predecessor table. There are no interruption members, so the
#: football clock's period is monotonic — full stop, no skip-the-interruption
#: rule to get wrong.
PERIOD_ORDINAL: Mapping[Period, int] = MappingProxyType(
    {period: index for index, period in enumerate(Period)}
)

#: Periods in which the ball can be in play, and the regulation second at which
#: each ends. Cumulative from kickoff, matching how feeds report 46:00.
PERIOD_REGULATION_SECONDS: Mapping[Period, int] = MappingProxyType(
    {
        P.FIRST_HALF: 45 * 60,
        P.SECOND_HALF: 90 * 60,
        P.EXTRA_TIME_FIRST_HALF: 105 * 60,
        P.EXTRA_TIME_SECOND_HALF: 120 * 60,
    }
)

#: Where a clock reading carries elapsed seconds. A shootout is excluded on
#: purpose: the Laws give it no clock, so its kicks are ordered by index.
PLAYING_PERIODS: frozenset[Period] = frozenset(PERIOD_REGULATION_SECONDS)


def is_legal_transition(current: Period | None, target: Period) -> bool:
    """Whether ``target`` may follow ``current`` in one source's stream.

    ``current`` is None for the first period observed, which may be any of them:
    we are frequently not watching from kickoff.
    """
    if current is None:
        return target in OPENING_PERIODS
    if current in TERMINAL_PERIODS:
        return False
    if current == target:
        return True  # A repeated period start is a duplicate delivery, not a defect.
    return current in LEGAL_PREDECESSORS[target]


def assert_legal_transition(current: Period | None, target: Period) -> None:
    """Raise :class:`IllegalTransitionError` if the transition cannot happen."""
    if not is_legal_transition(current, target):
        origin = current.value if current is not None else "<no period observed>"
        raise IllegalTransitionError(f"match period {origin} -> {target.value} is not possible")


def validate_sequence(periods: Sequence[Period]) -> None:
    """Validate one source's observed sequence for a fixture.

    **Per source, never across sources.** Two providers' streams interleaved
    would fail this check whenever they disagree, and their disagreement is the
    finding — not a validation error to raise at whichever one arrived second.
    """
    previous: Period | None = None
    for period in periods:
        assert_legal_transition(previous, period)
        previous = period


def reachable_from(current: Period | None) -> frozenset[Period]:
    """Every period legally reachable in one step from ``current``."""
    return frozenset(period for period in Period if is_legal_transition(current, period))


__all__ = [
    "LEGAL_PREDECESSORS",
    "OPENING_PERIODS",
    "PERIOD_ORDINAL",
    "PERIOD_REGULATION_SECONDS",
    "PLAYING_PERIODS",
    "TERMINAL_PERIODS",
    "Period",
    "assert_legal_transition",
    "is_legal_transition",
    "reachable_from",
    "validate_sequence",
]

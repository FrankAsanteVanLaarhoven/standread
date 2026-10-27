"""The clocks a live event carries, and the one that is not a clock at all.

ADR-0013's three clocks stand and gain no members. ADR-0022 adds the match
clock, and the addition is declared rather than folded in:

===================  ==========================================================
``event_time``       when a source says it happened in the world
``publication_time`` when the source said it
``ingestion_time``   when we recorded it
match clock          where the referee's watch was
===================  ==========================================================

**The match clock is not a refinement of event time.** A goal at 62:14 has both,
and they are independent facts: a match restarted after a floodlight failure has
one event time per goal and a match clock that ran backwards in wall time.
Storing one and deriving the other destroys the disagreement, and the
disagreement is how a mis-stamped provider feed is caught (ADR-0022).

So :class:`ClockReading` **carries no wall-clock field at all**, and the absence
is the guarantee rather than an omission: an ordering or a comparison built from
this type cannot reach an instant, because there is none in it to reach. There
is deliberately no ``from_datetime``, ``to_datetime``, ``__add__(timedelta)``,
``now()`` or ``extrapolate()``. `extrapolate` is the function that derives
football time from wall time; once it exists, something calls it during a VAR
stop and publishes a goal at the wrong minute.

:class:`~nqfin.queries.results.Clock` gains no member either, and that is the
load-bearing half. A ``Clock.MATCH`` would widen every keyset helper in the
query layer to ``datetime | ClockReading``, and from that moment an
``event_time``-ordered family can be handed a match clock with no type error —
dissolving the three-clock discipline for every existing query, not only the new
ones.

**Honest limit.** Pydantic treats ``NewType`` as transparent, so
``model_validate`` on an untrusted payload will accept any datetime for any of
the three fields below. The guarantee is static and holds at Python call sites;
it is worth nothing at a parse boundary. M6.5-B must not treat these types as a
runtime guard — the adapter has to check what it is stamping.
"""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum, unique
from typing import NewType

from pydantic import BaseModel, ConfigDict, model_validator

from nqfin.match.period import PERIOD_REGULATION_SECONDS, PLAYING_PERIODS, Period

EventAt = NewType("EventAt", datetime)
"""When a source says it happened in the world. Orders on ``Clock.EVENT``."""

PublishedAt = NewType("PublishedAt", datetime)
"""When the source said it. The only clock "who reported it first" may use."""

IngestedAt = NewType("IngestedAt", datetime)
"""When we recorded it. An outage looks like a quiet match on this clock, so it
answers questions about us and never about football."""


@unique
class ClockPrecision(StrEnum):
    """How precisely a feed reports the match clock.

    Recorded on the observation rather than on the reading, because it is a
    property of the feed and not of football. Without it, a minute-precise feed
    and a second-precise one disagree by up to 59 seconds on every event, and a
    disagreement detector that fires on every event is one somebody turns off.
    """

    MINUTE = "minute"
    SECOND = "second"


class ClockReading(BaseModel):
    """Where the referee's watch was. Frozen, and holding no instant.

    ``elapsed_seconds`` is **cumulative from kickoff, not from the start of the
    period** — the second half opens at 2700, matching how feeds report 46:00.
    Stated because the other convention is equally natural and the two are
    indistinguishable in a first-half reading, so a mistake surfaces only after
    the interval.
    """

    model_config = ConfigDict(frozen=True, extra="forbid")

    period: Period
    elapsed_seconds: int | None = None
    added_time_seconds: int = 0

    @model_validator(mode="after")
    def _coherent(self) -> ClockReading:
        playing = self.period in PLAYING_PERIODS

        if playing and self.elapsed_seconds is None:
            raise ValueError(f"{self.period.value} is a playing period and needs elapsed_seconds")

        if not playing:
            # Never zero. A zero renders as 0:00 and sorts a half-time reading
            # ahead of every event in the half that just finished.
            if self.elapsed_seconds is not None:
                raise ValueError(
                    f"{self.period.value} has no clock; elapsed_seconds must be absent"
                )
            if self.added_time_seconds:
                raise ValueError(f"{self.period.value} has no clock; added time must be absent")

        if self.elapsed_seconds is not None and self.elapsed_seconds < 0:
            raise ValueError("elapsed_seconds cannot be negative")
        if self.added_time_seconds < 0:
            raise ValueError("added_time_seconds cannot be negative")

        # Added time means the regulation clock has run out, so elapsed must sit
        # exactly on the boundary. This catches the common feed defect of
        # folding added time into elapsed — 45+3 arriving as 2880 — which
        # otherwise constructs cleanly and then sorts into the wrong half.
        if self.added_time_seconds and playing:
            regulation = PERIOD_REGULATION_SECONDS[self.period]
            if self.elapsed_seconds != regulation:
                raise ValueError(
                    f"added time in {self.period.value} requires elapsed_seconds == {regulation}; "
                    f"got {self.elapsed_seconds}, which looks like added time folded into elapsed"
                )
        return self

    def sort_key(self) -> tuple[int, int, int]:
        """A total order over readings from one fixture.

        Lives here rather than in the query layer because comparing two readings
        is a football question. Putting it in ``queries/results.py`` would make
        that module import this package, which is the boundary M6.5-A exists to
        keep.
        """
        from nqfin.match.period import PERIOD_ORDINAL

        return (PERIOD_ORDINAL[self.period], self.elapsed_seconds or 0, self.added_time_seconds)

    def delta_seconds(self, other: ClockReading) -> int | None:
        """How far apart two readings are, or None when the periods differ.

        None rather than a number, on purpose. 45+2 against 46:00 of the second
        half is a disagreement about *which half*, and reporting it as a
        120-second gap would present a categorical disagreement as a rounding
        difference — losing the stronger finding.
        """
        if self.period is not other.period:
            return None
        mine = (self.elapsed_seconds or 0) + self.added_time_seconds
        theirs = (other.elapsed_seconds or 0) + other.added_time_seconds
        return mine - theirs


__all__ = [
    "ClockPrecision",
    "ClockReading",
    "EventAt",
    "IngestedAt",
    "PublishedAt",
]

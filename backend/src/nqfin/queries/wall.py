"""Fixture contexts for the live wall, composed from what sources asserted.

The wall needs to name a match. This domain does not hold a match's name — it
holds what each source filed, per source, with the disagreements intact. So
every field below is either something one source asserted, something every
source that spoke agreed on, or **absent**. There is no fourth case, and in
particular there is no "our best guess".

**This module reconciles nothing.** Deciding between two providers who filed
different team sheets, or who disagree about whether a match has kicked off, is
M6.5-D — a milestone that has not argued its policy yet. What happens here when
sources disagree is that the disagreement is reported and the value is withheld,
which is the only answer available to code that is not allowed to choose.

That is why nothing here is called `state`, `name` or `score`.
:class:`~nqfin.match.lineage.Lifecycle` sets the precedent: its `current` is
"what one provider last said, not what the fixture is", and it says so in those
words because a shorter name would have been read as the second thing.

Pure over :class:`~nqfin.persistence.match_store.MatchRecords`, like every other
family in this package. Storage is read by the caller; nothing here touches a
connection, and there is no path from this module to a write.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from nqfin.entities.models import MentionId
from nqfin.match.fixture import FixtureState
from nqfin.match.ids import CompetitionId, FixtureId, SeasonId
from nqfin.match.lineage import lifecycles, trusted_heads
from nqfin.match.models import Competition, Fixture, MatchSide, MatchTeam, Season
from nqfin.persistence.match_store import MatchRecords


@dataclass(frozen=True, slots=True)
class Participant:
    """One side of a fixture, as filed.

    `asserted_name` is `None` whenever the sources do not agree on one, or when
    no team sheet has been filed at all. A tile renders the absence rather than
    a chosen name: `(fixture_id, side)` is deliberately not unique in storage
    precisely so that two providers' accounts both survive, and picking one here
    would be the reconciliation that constraint exists to defer.

    `mention_id` is always present, because it comes from the fixture itself
    rather than from a team sheet. It is the identifier of a *mention*, never an
    entity — a fixture filed twenty minutes before kickoff routinely names a
    club the entity layer has not resolved.
    """

    mention_id: MentionId
    asserted_name: str | None = None
    contested: bool = False
    """True when more than one distinct name was filed for this side. The names
    are not listed here: a tile that showed both would be asking a member to
    adjudicate a provider disagreement, which is not their job."""


@dataclass(frozen=True, slots=True)
class FixtureContext:
    """One fixture, as much of it as can be stated without deciding anything."""

    fixture_id: FixtureId
    home: Participant
    away: Participant
    scheduled_kickoff: datetime | None = None
    competition_id: CompetitionId | None = None
    competition_name: str | None = None

    asserted_state: FixtureState | None = None
    """The state every source that spoke agrees on, or `None`.

    `None` covers three different situations and the two fields below separate
    them: nobody has asserted a state, exactly one source has (and this carries
    it), or sources disagree (and this is withheld). A caller that treated
    `None` as "scheduled" would be inventing the most common answer.
    """

    state_contested: bool = False
    sources_asserting_state: int = 0

    @property
    def is_named(self) -> bool:
        """Whether both sides have an agreed name. Not a quality score — a tile
        with an unnamed side is still a real fixture and still reservable."""
        return self.home.asserted_name is not None and self.away.asserted_name is not None


def _one_name(teams: list[MatchTeam]) -> tuple[str | None, bool]:
    """The name every filing agrees on, and whether they disagreed.

    Superseded team sheets are dropped first: a provider correcting its own
    filing is not two providers disagreeing, and counting the correction as a
    conflict would report every revised team sheet as contested.
    """
    names = {team.asserted_name for team in trusted_heads(teams)}
    if len(names) == 1:
        return names.pop(), False
    return None, len(names) > 1


def _competition(
    fixture: Fixture,
    seasons: dict[SeasonId, Season],
    competitions: dict[CompetitionId, Competition],
) -> tuple[CompetitionId | None, str | None]:
    """The competition, through the season that names it.

    A fixture carries no competition of its own. Both hops are allowed to fail
    and both failures mean the same thing to a reader — the competition is not
    established — so both return `None` rather than raising. A fixture whose
    season was never filed is a real fixture with an unknown competition, and
    refusing to show it would hide a match because of a missing join.
    """
    if fixture.season_id is None:
        return None, None
    season = seasons.get(fixture.season_id)
    if season is None:
        return None, None
    competition = competitions.get(season.competition_id)
    return season.competition_id, competition.asserted_name if competition else None


def wall_contexts(records: MatchRecords) -> tuple[FixtureContext, ...]:
    """Every fixture the wall may show, oldest kickoff first.

    Only fixture revisions nothing supersedes are returned. A superseded
    revision is a record of what was previously filed, not a second match, and
    a wall showing both would show one fixture twice.

    Fixtures with no scheduled kickoff sort last rather than being dropped. A
    kickoff time that has not been filed is missing information about a real
    match, and a wall that hid such matches would be quietly deciding that an
    incompletely-filed fixture does not exist.
    """
    seasons = {season.id: season for season in trusted_heads(list(records.seasons))}
    competitions = {c.id: c for c in trusted_heads(list(records.competitions))}

    by_fixture: dict[str, dict[MatchSide, list[MatchTeam]]] = {}
    for team in records.teams:
        by_fixture.setdefault(team.fixture_id, {}).setdefault(team.side, []).append(team)

    # One lifecycle per (fixture, source). Grouped by source and never merged,
    # which is what makes "sources disagree" representable at all.
    states: dict[str, list[FixtureState]] = {}
    for lifecycle in lifecycles(records.observations):
        current = lifecycle.current
        if current is not None:
            states.setdefault(lifecycle.fixture_id, []).append(current)

    contexts: list[FixtureContext] = []
    for fixture in trusted_heads(list(records.fixtures)):
        sides = by_fixture.get(fixture.id, {})
        home_name, home_contested = _one_name(sides.get(MatchSide.HOME, []))
        away_name, away_contested = _one_name(sides.get(MatchSide.AWAY, []))
        competition_id, competition_name = _competition(fixture, seasons, competitions)

        asserted = states.get(fixture.id, [])
        distinct = set(asserted)
        contexts.append(
            FixtureContext(
                fixture_id=fixture.id,
                home=Participant(
                    mention_id=fixture.home_club_mention_id,
                    asserted_name=home_name,
                    contested=home_contested,
                ),
                away=Participant(
                    mention_id=fixture.away_club_mention_id,
                    asserted_name=away_name,
                    contested=away_contested,
                ),
                scheduled_kickoff=fixture.scheduled_kickoff,
                competition_id=competition_id,
                competition_name=competition_name,
                asserted_state=distinct.pop() if len(distinct) == 1 else None,
                state_contested=len(distinct) > 1,
                sources_asserting_state=len(asserted),
            )
        )

    def _order(context: FixtureContext) -> tuple[bool, datetime, str]:
        kickoff = context.scheduled_kickoff
        return (kickoff is None, kickoff or _EPOCH, context.fixture_id)

    return tuple(sorted(contexts, key=_order))


#: Sort key for a fixture with no filed kickoff. Never rendered, and never
#: compared against a real time — the `is None` term above sorts those to the
#: end first, so this only orders them among themselves.
_EPOCH = datetime.min


def fixture_context(records: MatchRecords, fixture_id: FixtureId) -> FixtureContext | None:
    """One fixture's context, or `None` if no such fixture is in force.

    `None` also covers a fixture id that names only a superseded revision. That
    is the correct answer for a caller asking what to show: the revision exists
    and is readable through the store, and it is not a match to put on a wall.
    """
    for context in wall_contexts(records):
        if context.fixture_id == fixture_id:
            return context
    return None


def superseded_fixture_ids(records: MatchRecords) -> frozenset[str]:
    """Fixture revisions something else replaced.

    Exposed so a caller can tell "this fixture never existed" from "this
    revision was superseded" — two situations that both produce no context and
    mean entirely different things to whoever is asking.
    """
    live = {context.fixture_id for context in wall_contexts(records)}
    return frozenset(f.id for f in records.fixtures if f.id not in live)


__all__ = [
    "FixtureContext",
    "Participant",
    "fixture_context",
    "superseded_fixture_ids",
    "wall_contexts",
]

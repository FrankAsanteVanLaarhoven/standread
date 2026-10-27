"""The match domain's records. Every one frozen, every one carrying provenance.

Two decisions shape all of them.

**Endpoints are mentions, never entities.** A fixture names its clubs by
:class:`~nqfin.domain.ids.MentionId` — what a source said on one occasion,
before any decision about who it refers to. Storing an ``EntityId`` would be
broken by ADR-0001 rather than by ADR-0010: there is no ``UPDATE`` path, so a
merge, split or re-adjudication in the entity layer could only be corrected by
appending one node *per fixture*. Over a decade of match data that is an
O(fixtures) correction nobody will ever run, and the wrong club stays attached
permanently. With a mention, the same correction is one append that re-points
every fixture at once, because the merge closure is recomputed on read.

**Provenance is required, with no default and no ``| None``.** An optional
provenance field makes fabrication a one-line backfill: somebody fills the gap
with ``datetime.now()`` and a plausible source, and nothing fails. Required
fields force M6.5-B to say where a record came from, at the only moment anyone
actually knows.

What is deliberately absent, and the failure each absence prevents:

``status: TruthStatus``
    A second truth model, refused by ADR-0022. Disagreement between providers
    is adjudicated by the machinery that already exists, and a status here
    would let a match event be "confirmed" by a route that never consulted it.
``home_goals`` / ``away_goals`` / ``score``
    Score is derived from in-force score-affecting events (M6.5-D). A stored
    score is a second source of truth that drifts from the events the moment a
    goal is corrected.
``provider_priority`` / ``preferred_provider`` / ``canonical``
    Last-write-wins with extra steps. Once the field exists, the increment that
    needs a single answer fills it in rather than arguing with it.
``corrected_at``
    An in-place edit wearing a timestamp. A correction is a new record whose
    ``supersedes`` names the one it replaces.
``confidence``
    A number a reader takes for a judgement, computed from nothing yet.
"""

from __future__ import annotations

from enum import StrEnum, unique

from pydantic import BaseModel, ConfigDict, Field, model_validator

from nqfin.domain.ids import EvidenceId, MentionId, SourceId
from nqfin.match.clocks import ClockPrecision, ClockReading, EventAt, IngestedAt, PublishedAt
from nqfin.match.fixture import FixtureState
from nqfin.match.ids import (
    CompetitionId,
    FixtureId,
    MatchObservationId,
    MatchTeamId,
    SeasonId,
    VenueId,
)


class FrozenModel(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


@unique
class MatchSide(StrEnum):
    """Which side of a fixture. No NEUTRAL: a fixture at a neutral venue still
    has a designated home team, and that designation decides kit, dressing room
    and, in some competitions, the away-goals rule."""

    HOME = "home"
    AWAY = "away"


@unique
class LineupRole(StrEnum):
    """Named in the XI, or named on the bench.

    No `UNUSED_SUBSTITUTE`: whether a substitute came on is derived from the
    substitution events after full time, and recording it on the team sheet
    would be asserting at kickoff something only known at the end."""

    STARTER = "starter"
    SUBSTITUTE = "substitute"


@unique
class ObservationKind(StrEnum):
    """What a source asserts happened.

    Match facts only. A tactical reading — "pressing trigger", "low block" — is
    a hypothesis about play and is a claim about real people; it belongs to the
    analysis domain and its own adjudication, not to this vocabulary
    (ADR-0022 §5).
    """

    PERIOD_START = "period_start"
    PERIOD_END = "period_end"
    CLOCK_STOPPED = "clock_stopped"
    CLOCK_RESUMED = "clock_resumed"
    FIXTURE_STATE_CHANGE = "fixture_state_change"

    GOAL = "goal"
    OWN_GOAL = "own_goal"
    PENALTY_SCORED = "penalty_scored"
    PENALTY_MISSED = "penalty_missed"
    SHOOTOUT_KICK = "shootout_kick"

    YELLOW_CARD = "yellow_card"
    SECOND_YELLOW_CARD = "second_yellow_card"
    RED_CARD = "red_card"
    SUBSTITUTION = "substitution"

    VAR_REVIEW_STARTED = "var_review_started"
    VAR_DECISION = "var_decision"
    GOAL_DISALLOWED = "goal_disallowed"
    INJURY_STOPPAGE = "injury_stoppage"


class Provenanced(FrozenModel):
    """What every assertion in this domain carries.

    ``source_id`` is a :class:`~nqfin.domain.ids.SourceId` rather than a new
    ``FeedProviderId``. A data feed supplying a record *is* a source — the
    provenance graph already has `LICENSED_FEED_RECORD` for it, and
    ``Source.organisation_id`` / ``root_source_id`` are what let the
    independence engine see that two feeds resell one origin. Minting a fourth
    identity for it would hide every match observation from that engine.
    """

    source_id: SourceId
    evidence_id: EvidenceId
    published_at: PublishedAt
    ingested_at: IngestedAt


class Competition(Provenanced):
    """A competition as one source asserts it, for one fixture's purposes."""

    id: CompetitionId
    competition_mention_id: MentionId
    asserted_name: str
    supersedes: CompetitionId | None = None


class Season(Provenanced):
    id: SeasonId
    competition_id: CompetitionId
    asserted_label: str = Field(description="As filed, e.g. '2026/27'. Never parsed into dates.")
    supersedes: SeasonId | None = None


class Venue(Provenanced):
    id: VenueId
    venue_mention_id: MentionId | None = None
    asserted_name: str
    supersedes: VenueId | None = None


class LineupSlot(FrozenModel):
    """One name on a team sheet.

    ``player_mention_id`` is never an ``EntityId``, not even optionally. A team
    sheet filed twenty minutes before kickoff routinely names a player the
    entity layer has not resolved, and an optional entity field invites a
    caller to fabricate one rather than say so.
    """

    player_mention_id: MentionId
    asserted_name: str
    asserted_shirt_number: int | None = None
    role: LineupRole = LineupRole.STARTER
    position_as_filed: str | None = Field(
        default=None,
        description=(
            "Unnormalised, as the source filed it. 'Position' is not an admitted "
            "entity kind and normalising here would invent an ontology in a "
            "domain record (ADR-0017)."
        ),
    )


class MatchTeam(Provenanced):
    """A club as it took the field in one fixture, per one source.

    ``(fixture_id, side)`` is deliberately **not** unique. Two providers filing
    different XIs produce two records, and deciding between them is M6.5-D. A
    unique constraint here would mean the losing provider's team sheet is never
    written at all — and unstored data cannot be recovered by an append, so the
    provider disagreement this milestone exists to model would be destroyed at
    the point of capture, with nothing failing.
    """

    id: MatchTeamId
    fixture_id: FixtureId
    side: MatchSide
    club_mention_id: MentionId
    asserted_name: str
    asserted_formation: str | None = None
    slots: tuple[LineupSlot, ...] = ()
    supersedes: MatchTeamId | None = None


class Fixture(Provenanced):
    """One match, as one source describes it.

    Carries no ``state`` and no ``period``. Both are assertions with their own
    provenance and their own clock, so both are observations. A ``state`` field
    here would make two providers disagreeing about whether a match has kicked
    off unrepresentable, which is precisely the case M6.5 exists to model.
    """

    id: FixtureId
    season_id: SeasonId | None = None
    venue_id: VenueId | None = None
    home_club_mention_id: MentionId
    away_club_mention_id: MentionId
    scheduled_kickoff: EventAt | None = None
    supersedes: FixtureId | None = None


class MatchObservation(Provenanced):
    """One source's assertion that something happened in a fixture.

    Not a match event. A match event is what survives reconciliation, and
    naming this one would imply a decision M6.5-D has not made yet.
    """

    id: MatchObservationId
    fixture_id: FixtureId
    kind: ObservationKind

    provider_event_ref: str = Field(
        min_length=1,
        description=(
            "The feed's own key for this event. Required, and required for a "
            "structural reason rather than a stylistic one: the index that "
            "stops one chain being opened twice is keyed on it, and SQL treats "
            "NULLs as distinct — so two ref-less openings for one "
            "(fixture, source, kind) would both be accepted and the chain "
            "would have two derived heads. Leaving the column nullable made "
            "that unreachable rather than impossible, and unreachable lasts "
            "only until the next caller.\n\n"
            "An editorial or internally generated observation has no feed key "
            "and will need its own typed origin when one exists. It does not "
            "exist yet, so nothing is permitted to skip the key today."
        ),
    )

    reading: ClockReading | None = Field(
        default=None,
        description=(
            "Where the referee's watch was, if the source said. None means the "
            "source did not say, and is never filled from publication or "
            "ingestion time."
        ),
    )
    precision: ClockPrecision = ClockPrecision.SECOND
    clock_running: bool | None = None
    kick_index: int | None = Field(
        default=None,
        description="Shootout kicks are ordered by index; the Laws give them no clock.",
    )

    event_at: EventAt | None = None

    match_team_id: MatchTeamId | None = None
    subject_mention_id: MentionId | None = None
    related_mention_id: MentionId | None = Field(
        default=None, description="The other end: the player coming off, or the assist."
    )
    fixture_state: FixtureState | None = None

    supersedes: MatchObservationId | None = None

    @model_validator(mode="after")
    def _state_only_where_it_belongs(self) -> MatchObservation:
        asserts_state = self.kind is ObservationKind.FIXTURE_STATE_CHANGE
        if asserts_state and self.fixture_state is None:
            raise ValueError("a fixture state change must say which state")
        if not asserts_state and self.fixture_state is not None:
            raise ValueError(
                f"{self.kind.value} carries a fixture_state; only a state change may assert one"
            )
        return self


__all__ = [
    "Competition",
    "Fixture",
    "FrozenModel",
    "LineupRole",
    "LineupSlot",
    "MatchObservation",
    "MatchSide",
    "MatchTeam",
    "ObservationKind",
    "Provenanced",
    "Season",
    "Venue",
]

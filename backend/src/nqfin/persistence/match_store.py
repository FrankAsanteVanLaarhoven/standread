"""Durable storage for the match domain, one record at a time.

Deliberately not shaped like :mod:`nqfin.persistence.store`. That module takes
a whole in-memory graph and writes what storage does not already hold, which is
correct for journalism-rate writes and wrong here for two reasons.

**A full-state dump costs the whole graph per write.** A live match produces
writes at interaction speed, and a dump that diffs every node against every
stored id does work proportional to the season on every goal.

**A full-state dump needs the whole state in memory to be correct.** A process
holding a partial view — one restarted mid-match, one serving a single fixture
— would compute "what storage does not have" against a state that never
included the rest, and the diff would be right about nothing. Appending one
record removes the question: the record is written or it is not.

So every function here writes exactly one record, on a connection the caller
owns, inside a transaction the caller opened. Nothing commits. That is what
lets an ingestion contract put an evidence node, a claim, an assertion and an
observation in one transaction and get all of them or none.

What is not here
================

There is no update, no delete and no upsert. There is no `set_head`, no
`mark_current` and no score. A correction is a new record whose ``supersedes``
names the one it replaces, and which record is in force is computed by
:mod:`nqfin.match.lineage` rather than stored.

There is no API surface here either. :func:`load_match_records` is the restart
path and is exercised by test; nothing in ``nqfin.api`` calls it yet, because
there is no match read surface to serve from it. Wiring a reconstruction into
startup with no consumer would put the whole match history in every worker's
memory to be read by nothing.

There is also **no transition validation on the write path**, and that is a
decision rather than an omission. Refusing an illegal fixture-state sequence at
insert would mean dropping a provider's assertion, and a dropped assertion
cannot be recovered by any later append — while the illegal sequence itself is
a *finding*, which is exactly what a mis-stamped feed looks like. The sequence
is reconstructed and checked on read, by
:func:`nqfin.match.lineage.lifecycles`, where noticing it costs nothing and
loses nothing.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from sqlalchemy import insert, select
from sqlalchemy.engine import Connection

from nqfin.domain.errors import NQFinError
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
from nqfin.match.lineage import LineageError, LineageIssue, lineage_findings
from nqfin.match.models import (
    Competition,
    Fixture,
    LineupRole,
    LineupSlot,
    MatchObservation,
    MatchSide,
    MatchTeam,
    ObservationKind,
    Season,
    Venue,
)
from nqfin.match.period import Period
from nqfin.persistence.tables import (
    match_competitions_table,
    match_fixtures_table,
    match_observations_table,
    match_seasons_table,
    match_team_slots_table,
    match_teams_table,
    match_venues_table,
)


class MatchPersistenceError(NQFinError):
    """The stored match records cannot be replayed into valid domain records."""


def _provenance(record: Any) -> dict[str, Any]:
    return {
        "source_id": record.source_id,
        "evidence_id": record.evidence_id,
        "published_at": record.published_at,
        "ingested_at": record.ingested_at,
    }


# ---------------------------------------------------------------------------
# Append
# ---------------------------------------------------------------------------


def append_competition(conn: Connection, record: Competition) -> None:
    conn.execute(
        insert(match_competitions_table),
        {
            "id": record.id,
            "competition_mention_id": record.competition_mention_id,
            "asserted_name": record.asserted_name,
            "supersedes": record.supersedes,
            **_provenance(record),
        },
    )


def append_season(conn: Connection, record: Season) -> None:
    conn.execute(
        insert(match_seasons_table),
        {
            "id": record.id,
            "competition_id": record.competition_id,
            "asserted_label": record.asserted_label,
            "supersedes": record.supersedes,
            **_provenance(record),
        },
    )


def append_venue(conn: Connection, record: Venue) -> None:
    conn.execute(
        insert(match_venues_table),
        {
            "id": record.id,
            "venue_mention_id": record.venue_mention_id,
            "asserted_name": record.asserted_name,
            "supersedes": record.supersedes,
            **_provenance(record),
        },
    )


def append_fixture(conn: Connection, record: Fixture) -> None:
    conn.execute(
        insert(match_fixtures_table),
        {
            "id": record.id,
            "season_id": record.season_id,
            "venue_id": record.venue_id,
            "home_club_mention_id": record.home_club_mention_id,
            "away_club_mention_id": record.away_club_mention_id,
            "scheduled_kickoff": record.scheduled_kickoff,
            "supersedes": record.supersedes,
            **_provenance(record),
        },
    )


def append_match_team(conn: Connection, record: MatchTeam) -> None:
    """Write a team sheet and its slots together.

    One call rather than two because a team sheet with no slots and a team
    sheet whose slots failed to write are indistinguishable in storage, and the
    first is a legitimate record — a provider that named the club before naming
    the XI.
    """
    conn.execute(
        insert(match_teams_table),
        {
            "id": record.id,
            "fixture_id": record.fixture_id,
            "side": record.side.value,
            "club_mention_id": record.club_mention_id,
            "asserted_name": record.asserted_name,
            "asserted_formation": record.asserted_formation,
            "supersedes": record.supersedes,
            **_provenance(record),
        },
    )
    if record.slots:
        conn.execute(
            insert(match_team_slots_table),
            [
                {
                    "match_team_id": record.id,
                    "slot_index": index,
                    "player_mention_id": slot.player_mention_id,
                    "asserted_name": slot.asserted_name,
                    "asserted_shirt_number": slot.asserted_shirt_number,
                    "role": slot.role.value,
                    "position_as_filed": slot.position_as_filed,
                }
                for index, slot in enumerate(record.slots)
            ],
        )


def append_observation(conn: Connection, record: MatchObservation) -> None:
    reading = record.reading
    conn.execute(
        insert(match_observations_table),
        {
            "id": record.id,
            "fixture_id": record.fixture_id,
            "kind": record.kind.value,
            "provider_event_ref": record.provider_event_ref,
            "reading_period": reading.period.value if reading is not None else None,
            "reading_elapsed_seconds": reading.elapsed_seconds if reading is not None else None,
            "reading_added_time_seconds": (
                reading.added_time_seconds if reading is not None else None
            ),
            "clock_precision": record.precision.value,
            "clock_running": record.clock_running,
            "kick_index": record.kick_index,
            "event_at": record.event_at,
            "match_team_id": record.match_team_id,
            "subject_mention_id": record.subject_mention_id,
            "related_mention_id": record.related_mention_id,
            "fixture_state": record.fixture_state.value if record.fixture_state else None,
            "supersedes": record.supersedes,
            **_provenance(record),
        },
    )


# ---------------------------------------------------------------------------
# Reconstruct
# ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class MatchRecords:
    """Everything the match domain holds, rebuilt from storage.

    Flat tuples rather than an aggregate object with a `state` on it. An
    aggregate would need somewhere to put "the fixture's state", and there is
    no such thing here — only what each source said, which
    :mod:`nqfin.match.lineage` reports per lineage.
    """

    competitions: tuple[Competition, ...] = ()
    seasons: tuple[Season, ...] = ()
    venues: tuple[Venue, ...] = ()
    fixtures: tuple[Fixture, ...] = ()
    teams: tuple[MatchTeam, ...] = ()
    observations: tuple[MatchObservation, ...] = ()


class MatchLineageError(MatchPersistenceError):
    """An invalid revision lineage, carrying the code that names it.

    A subclass rather than a replacement, so every existing caller catching
    :class:`MatchPersistenceError` keeps working. What it adds is
    :attr:`code` — the difference between a caller that can quarantine a
    forged import and one that has to match on an error message somebody is
    free to reword.
    """

    def __init__(self, label: str, issue: LineageIssue) -> None:
        self.code = issue.code
        self.label = label
        self.issue = issue
        self.records = issue.records
        super().__init__(f"{issue.code.value}: {label} — {issue.detail}")


def check_chains(label: str, records: tuple[Any, ...]) -> None:
    """Refuse a load whose chains fork, dangle, cycle or cross a lineage.

    The storage tier prevents these with a unique constraint and a composite
    foreign key, and this checks them again on the way out. Trusting the
    constraints would make the guarantee conditional on the backend the rows
    happened to be written through — an import run with foreign keys disabled,
    a restored dump, or a migration that dropped an index would each produce a
    chain with two heads or a missing link, and the only symptom would be a
    reader silently getting one of them.

    **Containment is checked here too, and was not.** A successor must share
    its predecessor's fixture, source and kind. Without that, one provider's
    revision can supersede another's: the load succeeds, the superseded
    provider's chain acquires no head at all, and "what did source A last say"
    answers nothing while nothing reports a problem. That is reconciliation
    performed by an INSERT — the decision ADR-0022 places in M6.5-D, arrived at
    silently during a restart.

    Public, and called with records rather than with a connection, so that the
    guard can be exercised against forged input directly. A check that can only
    be reached through a schema which makes its failure impossible is a check
    nothing ever proves.

    **The detection lives in the domain**, in
    :func:`nqfin.match.lineage.lineage_findings`, and this raises on what it
    reports. Binding the vocabulary to the store would put four codes in the
    one place that cannot be reached without a database — and the next reader
    of the same rows, through a query layer or a projection, would have to
    restate them.
    """
    issues = lineage_findings(records)
    if issues:
        # The first, deterministically ordered, because raising carries one
        # code and a caller needing all of them should inspect rather than
        # catch. `lineage_findings` reports every defect; this reports that
        # the load may not proceed.
        raise MatchLineageError(label, issues[0])


def load_competitions(conn: Connection) -> tuple[Competition, ...]:
    records = tuple(
        Competition(
            id=CompetitionId(row["id"]),
            competition_mention_id=MentionId(row["competition_mention_id"]),
            asserted_name=row["asserted_name"],
            supersedes=CompetitionId(row["supersedes"]) if row["supersedes"] else None,
            source_id=SourceId(row["source_id"]),
            evidence_id=EvidenceId(row["evidence_id"]),
            published_at=PublishedAt(row["published_at"]),
            ingested_at=IngestedAt(row["ingested_at"]),
        )
        for row in conn.execute(
            select(match_competitions_table).order_by(match_competitions_table.c.id)
        ).mappings()
    )
    check_chains("competition", records)
    return records


def load_seasons(conn: Connection) -> tuple[Season, ...]:
    records = tuple(
        Season(
            id=SeasonId(row["id"]),
            competition_id=CompetitionId(row["competition_id"]),
            asserted_label=row["asserted_label"],
            supersedes=SeasonId(row["supersedes"]) if row["supersedes"] else None,
            source_id=SourceId(row["source_id"]),
            evidence_id=EvidenceId(row["evidence_id"]),
            published_at=PublishedAt(row["published_at"]),
            ingested_at=IngestedAt(row["ingested_at"]),
        )
        for row in conn.execute(
            select(match_seasons_table).order_by(match_seasons_table.c.id)
        ).mappings()
    )
    check_chains("season", records)
    return records


def load_venues(conn: Connection) -> tuple[Venue, ...]:
    records = tuple(
        Venue(
            id=VenueId(row["id"]),
            venue_mention_id=(
                MentionId(row["venue_mention_id"]) if row["venue_mention_id"] else None
            ),
            asserted_name=row["asserted_name"],
            supersedes=VenueId(row["supersedes"]) if row["supersedes"] else None,
            source_id=SourceId(row["source_id"]),
            evidence_id=EvidenceId(row["evidence_id"]),
            published_at=PublishedAt(row["published_at"]),
            ingested_at=IngestedAt(row["ingested_at"]),
        )
        for row in conn.execute(
            select(match_venues_table).order_by(match_venues_table.c.id)
        ).mappings()
    )
    check_chains("venue", records)
    return records


def load_fixtures(conn: Connection) -> tuple[Fixture, ...]:
    records = tuple(
        Fixture(
            id=FixtureId(row["id"]),
            season_id=SeasonId(row["season_id"]) if row["season_id"] else None,
            venue_id=VenueId(row["venue_id"]) if row["venue_id"] else None,
            home_club_mention_id=MentionId(row["home_club_mention_id"]),
            away_club_mention_id=MentionId(row["away_club_mention_id"]),
            scheduled_kickoff=(
                EventAt(row["scheduled_kickoff"]) if row["scheduled_kickoff"] else None
            ),
            supersedes=FixtureId(row["supersedes"]) if row["supersedes"] else None,
            source_id=SourceId(row["source_id"]),
            evidence_id=EvidenceId(row["evidence_id"]),
            published_at=PublishedAt(row["published_at"]),
            ingested_at=IngestedAt(row["ingested_at"]),
        )
        for row in conn.execute(
            select(match_fixtures_table).order_by(match_fixtures_table.c.id)
        ).mappings()
    )
    check_chains("fixture", records)
    return records


def load_teams(conn: Connection) -> tuple[MatchTeam, ...]:
    slots: dict[str, list[tuple[int, LineupSlot]]] = {}
    for row in conn.execute(select(match_team_slots_table)).mappings():
        slots.setdefault(row["match_team_id"], []).append(
            (
                row["slot_index"],
                LineupSlot(
                    player_mention_id=MentionId(row["player_mention_id"]),
                    asserted_name=row["asserted_name"],
                    asserted_shirt_number=row["asserted_shirt_number"],
                    role=LineupRole(row["role"]),
                    position_as_filed=row["position_as_filed"],
                ),
            )
        )

    records = tuple(
        MatchTeam(
            id=MatchTeamId(row["id"]),
            fixture_id=FixtureId(row["fixture_id"]),
            side=MatchSide(row["side"]),
            club_mention_id=MentionId(row["club_mention_id"]),
            asserted_name=row["asserted_name"],
            asserted_formation=row["asserted_formation"],
            # Sorted by the index the sheet was filed under, not by name or by
            # shirt number. A reordered XI is a different assertion about who
            # the provider named first.
            slots=tuple(slot for _, slot in sorted(slots.get(row["id"], []))),
            supersedes=MatchTeamId(row["supersedes"]) if row["supersedes"] else None,
            source_id=SourceId(row["source_id"]),
            evidence_id=EvidenceId(row["evidence_id"]),
            published_at=PublishedAt(row["published_at"]),
            ingested_at=IngestedAt(row["ingested_at"]),
        )
        for row in conn.execute(
            select(match_teams_table).order_by(match_teams_table.c.id)
        ).mappings()
    )
    check_chains("team sheet", records)
    return records


def _reading(row: Any) -> ClockReading | None:
    if row["reading_period"] is None:
        return None
    return ClockReading(
        period=Period(row["reading_period"]),
        elapsed_seconds=row["reading_elapsed_seconds"],
        added_time_seconds=row["reading_added_time_seconds"],
    )


def _observation(row: Any) -> MatchObservation:
    """Rebuild one observation through the model's own validators.

    Constructing the frozen record rather than handing back a row is what makes
    the reconstruction trustworthy: a stored row that the domain would have
    refused — added time folded into elapsed, a goal carrying a fixture state —
    fails here rather than being served as though it had always been valid.
    There is no privileged restore path.
    """
    try:
        return MatchObservation(
            id=MatchObservationId(row["id"]),
            fixture_id=FixtureId(row["fixture_id"]),
            kind=ObservationKind(row["kind"]),
            provider_event_ref=row["provider_event_ref"],
            reading=_reading(row),
            precision=ClockPrecision(row["clock_precision"]),
            clock_running=row["clock_running"],
            kick_index=row["kick_index"],
            event_at=EventAt(row["event_at"]) if row["event_at"] else None,
            match_team_id=MatchTeamId(row["match_team_id"]) if row["match_team_id"] else None,
            subject_mention_id=(
                MentionId(row["subject_mention_id"]) if row["subject_mention_id"] else None
            ),
            related_mention_id=(
                MentionId(row["related_mention_id"]) if row["related_mention_id"] else None
            ),
            fixture_state=FixtureState(row["fixture_state"]) if row["fixture_state"] else None,
            supersedes=MatchObservationId(row["supersedes"]) if row["supersedes"] else None,
            source_id=SourceId(row["source_id"]),
            evidence_id=EvidenceId(row["evidence_id"]),
            published_at=PublishedAt(row["published_at"]),
            ingested_at=IngestedAt(row["ingested_at"]),
        )
    except ValueError as exc:
        raise MatchPersistenceError(
            f"stored observation {row['id']} is not a valid domain record: {exc}"
        ) from exc


def load_observations(conn: Connection) -> tuple[MatchObservation, ...]:
    """Every stored observation, rebuilt as a domain record."""
    records = tuple(
        _observation(row)
        for row in conn.execute(
            select(match_observations_table).order_by(match_observations_table.c.id)
        ).mappings()
    )
    check_chains("observation", records)
    return records


def load_match_records(conn: Connection) -> MatchRecords:
    """Rebuild the whole match domain from storage.

    Used at startup. It is a read of every row by design — a restart has no
    prior state to be incremental against — and it is the only function here
    that reads more than it was asked for.
    """
    return MatchRecords(
        competitions=load_competitions(conn),
        seasons=load_seasons(conn),
        venues=load_venues(conn),
        fixtures=load_fixtures(conn),
        teams=load_teams(conn),
        observations=load_observations(conn),
    )


def load_fixture_observations(
    conn: Connection, fixture_id: FixtureId
) -> tuple[MatchObservation, ...]:
    """Every observation on one fixture, whatever its lineage or its kind.

    Whole chains, not just heads. A caller asking "what is in force" needs the
    superseded revisions too, because a head with no history behind it is
    indistinguishable from a record that was never corrected.
    """
    records = tuple(
        _observation(row)
        for row in conn.execute(
            select(match_observations_table)
            .where(match_observations_table.c.fixture_id == fixture_id)
            .order_by(match_observations_table.c.id)
        ).mappings()
    )
    check_chains(f"observation on {fixture_id}", records)
    return records


__all__ = [
    "LineageError",
    "MatchLineageError",
    "MatchPersistenceError",
    "MatchRecords",
    "append_competition",
    "append_fixture",
    "append_match_team",
    "append_observation",
    "append_season",
    "append_venue",
    "check_chains",
    "load_competitions",
    "load_fixture_observations",
    "load_fixtures",
    "load_match_records",
    "load_observations",
    "load_seasons",
    "load_teams",
    "load_venues",
]

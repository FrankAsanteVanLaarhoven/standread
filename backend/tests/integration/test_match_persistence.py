"""M6.5-B persistence, attacked at the points where a live feed actually breaks.

Every test here is driven against a real database file, and the crash tests
against a real process that is really killed. A durability claim tested with a
mocked store proves the mock is consistent; a restart tested by calling a
`reload()` method proves nothing about a process that died holding a lock.

The properties this file exists to hold:

* **A revision chain has exactly one head, and storage enforces it** — no
  fork, one opening per feed key, and no supersession that crosses a
  provenance lineage.
* **Nothing here decides between providers.** Two feeds asserting different
  states for one fixture both persist, and the store has no opinion about
  which is right.
* **The head is derived**, so there is no window between appending a revision
  and it becoming visible — which is why one of the crash tests can assert
  something a stored-head design could not.
* **A write is atomic or absent.** A process killed between two writes of one
  transaction leaves neither.
"""

from __future__ import annotations

import os
import signal
import subprocess
import sys
import textwrap
import threading
import time
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import (
    Column,
    Engine,
    MetaData,
    String,
    Table,
    create_engine,
    event,
    func,
    insert,
    select,
)

from nqfin.domain.ids import EvidenceId, MentionId, SourceId
from nqfin.match.clocks import ClockReading, EventAt, IngestedAt, PublishedAt
from nqfin.match.fixture import FixtureState
from nqfin.match.ids import (
    FixtureId,
    MatchObservationId,
    new_competition_id,
    new_fixture_id,
    new_match_observation_id,
    new_match_team_id,
    new_season_id,
    new_venue_id,
)
from nqfin.match.lineage import (
    CLOCK_HEAD_POLICY,
    LineageFinding,
    clock_heads,
    heads,
    lifecycles,
)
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
from nqfin.persistence.match_store import (
    MatchLineageError,
    MatchPersistenceError,
    append_competition,
    append_fixture,
    append_match_team,
    append_observation,
    append_season,
    append_venue,
    load_fixture_observations,
    load_match_records,
    load_observations,
    load_teams,
)
from nqfin.persistence.store import create_schema
from nqfin.persistence.tables import (
    evidence_table,
    match_competitions_table,
    match_fixtures_table,
    match_observation_ingestions_table,
    match_observations_table,
    match_seasons_table,
    match_team_slots_table,
    match_teams_table,
    match_venues_table,
    sources_table,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
NOW = datetime(2026, 8, 6, 19, 0, tzinfo=UTC)

#: Named rather than derived from a prefix. A table that drops out of this
#: tuple is a table the schema sweeps below stop covering, and a silently
#: smaller scan passes every absence check it was written to fail.
MATCH_TABLES = (
    match_competitions_table,
    match_seasons_table,
    match_venues_table,
    match_fixtures_table,
    match_teams_table,
    match_team_slots_table,
    match_observations_table,
    match_observation_ingestions_table,
)

#: Tables that hold no assertion of their own, and therefore carry no
#: provenance columns. Both point at something that does: a slot belongs to a
#: team sheet, and an ingestion row names the evidence node it indexed. A
#: second set of timestamps on either would be a second answer to "when did the
#: source say it".
NOT_RECORD_TABLES = frozenset({match_team_slots_table, match_observation_ingestions_table})

_OPENED: list[Engine] = []


@pytest.fixture(autouse=True)
def _dispose_engines():
    yield
    while _OPENED:
        _OPENED.pop().dispose()


def _engine(url: str) -> Engine:
    engine = create_engine(url)
    _OPENED.append(engine)

    @event.listens_for(engine, "connect")
    def _foreign_keys(dbapi_connection, _record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


#: What the storage tier raises when it refuses a write. Matched loosely on
#: purpose: which constraint fires — a unique index, a composite foreign key —
#: is a schema detail, and pinning it would make a test fail when the schema
#: gets *stricter*. What matters is that the transaction did not commit.
_REFUSED = r"UNIQUE|FOREIGN KEY|IntegrityError"


@contextmanager
def refuses(engine: Engine):
    """A write the storage tier must refuse, in a transaction it must not commit.

    The transaction is inside the assertion rather than around it, so a write
    that is accepted and only fails on commit is caught as well as one rejected
    by the statement.
    """
    with pytest.raises(Exception, match=_REFUSED), engine.begin() as conn:
        yield conn


# ---------------------------------------------------------------------------
# Provenance the match records point at
# ---------------------------------------------------------------------------


def _provenance(engine: Engine, *providers: str) -> None:
    """One source and one evidence node per provider, written directly.

    Direct inserts rather than the graph API. What is under test is the match
    tables' behaviour, and routing the setup through a second subsystem would
    make a failure there look like a failure here.
    """
    with engine.begin() as conn:
        for provider in providers:
            conn.execute(
                insert(sources_table),
                {
                    "id": f"src_{provider}",
                    "display_name": f"{provider} feed",
                    "directness": "unknown",
                    "organisation_id": None,
                    "root_source_id": None,
                    "reliability_prior": 0.5,
                    "protected": False,
                    "created_at": NOW,
                },
            )
            for index in range(6):
                conn.execute(
                    insert(evidence_table),
                    {
                        "id": f"evd_{provider}_{index}",
                        "kind": "licensed_feed_record",
                        "source_id": f"src_{provider}",
                        "summary": f"{provider} payload {index}",
                        "permission": "background_only",
                        "content_hash": None,
                        "obtained_at": NOW,
                        "created_at": NOW,
                    },
                )


def _stamps(provider: str, index: int) -> dict[str, object]:
    return {
        "source_id": SourceId(f"src_{provider}"),
        "evidence_id": EvidenceId(f"evd_{provider}_{index}"),
        "published_at": PublishedAt(NOW + timedelta(minutes=index)),
        "ingested_at": IngestedAt(NOW + timedelta(minutes=index, seconds=5)),
    }


def _fixture(provider: str, index: int = 0, **overrides: object) -> Fixture:
    payload: dict[str, object] = {
        "id": new_fixture_id(),
        "home_club_mention_id": MentionId("men_home"),
        "away_club_mention_id": MentionId("men_away"),
        "scheduled_kickoff": EventAt(datetime(2026, 8, 8, 14, 0, tzinfo=UTC)),
        **_stamps(provider, index),
    }
    payload.update(overrides)
    return Fixture(**payload)  # type: ignore[arg-type]


def _observation(
    fixture_id: FixtureId,
    provider: str,
    index: int = 0,
    **overrides: object,
) -> MatchObservation:
    payload: dict[str, object] = {
        "id": new_match_observation_id(),
        "fixture_id": fixture_id,
        "kind": ObservationKind.GOAL,
        **_stamps(provider, index),
    }
    payload.update(overrides)
    # Unique per observation unless a caller names one. The field is required,
    # and two openings sharing a key is exactly what the opening index refuses
    # — so a shared default would make every second observation a constraint
    # violation rather than a test.
    payload.setdefault("provider_event_ref", f"{provider}:auto:{payload['id']}")
    return MatchObservation(**payload)  # type: ignore[arg-type]


@pytest.fixture
def store(tmp_path):
    url = f"sqlite+pysqlite:///{tmp_path / 'match.db'}"
    engine = _engine(url)
    create_schema(engine)
    _provenance(engine, "alpha", "beta")
    return url, engine


# ---------------------------------------------------------------------------
# Round trip
# ---------------------------------------------------------------------------


class TestARestartReproducesWhatWasWritten:
    def test_every_record_type_survives_a_reconstruction_unchanged(self, store):
        _, engine = store
        fixture = _fixture("alpha")
        team = MatchTeam(
            id=new_match_team_id(),
            fixture_id=fixture.id,
            side=MatchSide.HOME,
            club_mention_id=MentionId("men_home"),
            asserted_name="Home FC",
            asserted_formation="4-3-3",
            slots=(
                LineupSlot(
                    player_mention_id=MentionId("men_keeper"),
                    asserted_name="A Keeper",
                    asserted_shirt_number=1,
                    role=LineupRole.STARTER,
                    position_as_filed="GK",
                ),
                LineupSlot(
                    player_mention_id=MentionId("men_sub"),
                    asserted_name="A Substitute",
                    role=LineupRole.SUBSTITUTE,
                ),
            ),
            **_stamps("alpha", 1),
        )
        observation = _observation(
            fixture.id,
            "alpha",
            2,
            reading=ClockReading(period=Period.SECOND_HALF, elapsed_seconds=3734),
            subject_mention_id=MentionId("men_scorer"),
            match_team_id=team.id,
            provider_event_ref="alpha:ev:1",
        )

        with engine.begin() as conn:
            append_fixture(conn, fixture)
            append_match_team(conn, team)
            append_observation(conn, observation)

        with _engine(f"sqlite+pysqlite:///{engine.url.database}").connect() as conn:
            records = load_match_records(conn)

        assert records.fixtures == (fixture,)
        assert records.teams == (team,)
        assert records.observations == (observation,)

    def test_the_structure_above_a_fixture_survives_too(self, store):
        """Competition, season and venue are assertions with provenance like
        everything else, and each is reconstructed through its own model rather
        than rebuilt from a fixture's foreign keys."""
        _, engine = store
        competition = Competition(
            id=new_competition_id(),
            competition_mention_id=MentionId("men_comp"),
            asserted_name="Premier League",
            **_stamps("alpha", 0),
        )
        season = Season(
            id=new_season_id(),
            competition_id=competition.id,
            asserted_label="2026/27",
            **_stamps("alpha", 1),
        )
        venue = Venue(
            id=new_venue_id(),
            venue_mention_id=MentionId("men_venue"),
            asserted_name="Home Ground",
            **_stamps("alpha", 2),
        )
        fixture = _fixture("alpha", 3, season_id=season.id, venue_id=venue.id)

        with engine.begin() as conn:
            append_competition(conn, competition)
            append_season(conn, season)
            append_venue(conn, venue)
            append_fixture(conn, fixture)

        with engine.connect() as conn:
            records = load_match_records(conn)

        assert records.competitions == (competition,)
        assert records.seasons == (season,)
        assert records.venues == (venue,)
        assert records.fixtures == (fixture,)

    def test_a_renamed_competition_is_an_append_and_the_old_name_survives(self, store):
        """A competition sold its naming rights; the reports filed under the
        old name were not retrospectively about a different competition."""
        _, engine = store
        original = Competition(
            id=new_competition_id(),
            competition_mention_id=MentionId("men_comp"),
            asserted_name="Old Sponsor League",
            **_stamps("alpha", 0),
        )
        renamed = Competition(
            id=new_competition_id(),
            competition_mention_id=MentionId("men_comp"),
            asserted_name="New Sponsor League",
            supersedes=original.id,
            **_stamps("alpha", 1),
        )

        with engine.begin() as conn:
            append_competition(conn, original)
            append_competition(conn, renamed)

        with engine.connect() as conn:
            stored = load_match_records(conn).competitions

        assert len(stored) == 2
        assert [c.asserted_name for c in heads(stored)] == ["New Sponsor League"]

    def test_a_team_sheet_reconstructs_in_the_order_it_was_filed(self, store):
        """A reordered XI is a different assertion about who was named first,
        so the sheet is restored by filing order rather than by name."""
        _, engine = store
        fixture = _fixture("alpha")
        names = ["Zeta", "Alpha", "Mu"]
        team = MatchTeam(
            id=new_match_team_id(),
            fixture_id=fixture.id,
            side=MatchSide.AWAY,
            club_mention_id=MentionId("men_away"),
            asserted_name="Away FC",
            slots=tuple(
                LineupSlot(player_mention_id=MentionId(f"men_{n}"), asserted_name=n) for n in names
            ),
            **_stamps("alpha", 1),
        )

        with engine.begin() as conn:
            append_fixture(conn, fixture)
            append_match_team(conn, team)

        with engine.connect() as conn:
            restored = load_teams(conn)

        assert [slot.asserted_name for slot in restored[0].slots] == names

    def test_a_team_sheet_with_no_slots_is_a_record_rather_than_a_failure(self, store):
        """A provider naming the club before naming the XI. Written in one call
        with its slots so that "no slots yet" and "the slots failed to write"
        cannot be confused — only the first is representable."""
        _, engine = store
        fixture = _fixture("alpha")
        team = MatchTeam(
            id=new_match_team_id(),
            fixture_id=fixture.id,
            side=MatchSide.HOME,
            club_mention_id=MentionId("men_home"),
            asserted_name="Home FC",
            **_stamps("alpha", 1),
        )

        with engine.begin() as conn:
            append_fixture(conn, fixture)
            append_match_team(conn, team)

        with engine.connect() as conn:
            assert load_teams(conn) == (team,)

    def test_a_stored_row_the_domain_would_refuse_fails_the_load(self, store):
        """There is no privileged restore path. A row written past the models —
        by an import, a hand-run UPDATE, a future migration — is refused on the
        way out rather than served as though it had always been valid."""
        _, engine = store
        fixture = _fixture("alpha")
        observation = _observation(fixture.id, "alpha", 1)

        with engine.begin() as conn:
            append_fixture(conn, fixture)
            append_observation(conn, observation)
            # 45+3 arriving as 2880: added time folded into elapsed, which the
            # model refuses and which sorts into the wrong half if it does not.
            conn.execute(
                match_observations_table.update()
                .where(match_observations_table.c.id == observation.id)
                .values(
                    reading_period=Period.FIRST_HALF.value,
                    reading_elapsed_seconds=2880,
                    reading_added_time_seconds=180,
                )
            )

        with (
            engine.connect() as conn,
            pytest.raises(MatchPersistenceError, match="folded into elapsed"),
        ):
            load_observations(conn)


# ---------------------------------------------------------------------------
# Duplicate fixture creation
# ---------------------------------------------------------------------------


class TestDuplicateFixtureCreation:
    def test_the_same_fixture_record_cannot_be_written_twice(self, store):
        _, engine = store
        fixture = _fixture("alpha")

        with engine.begin() as conn:
            append_fixture(conn, fixture)

        with refuses(engine) as conn:
            append_fixture(conn, fixture)

    def test_two_providers_filing_one_match_produce_two_fixtures_and_that_is_correct(self, store):
        """The case a uniqueness constraint over clubs and kickoff would
        "fix" — by refusing the second provider's write. Recognising that two
        fixture records describe one match is identity, and identity is
        M6.5-D; a constraint here would decide it in a schema, and the losing
        provider's account would never be written at all."""
        _, engine = store
        kickoff = EventAt(datetime(2026, 8, 8, 14, 0, tzinfo=UTC))

        with engine.begin() as conn:
            append_fixture(conn, _fixture("alpha", scheduled_kickoff=kickoff))
            append_fixture(conn, _fixture("beta", scheduled_kickoff=kickoff))

        with engine.connect() as conn:
            records = load_match_records(conn)

        assert len(records.fixtures) == 2
        assert {f.source_id for f in records.fixtures} == {"src_alpha", "src_beta"}


class TestTheSchemaDecidesNothing:
    """The absences, asserted over the tables rather than over one class.

    Bound to the schema so that a table added later inherits the rule. A guard
    written against `match_fixtures` alone disappears the moment somebody adds
    `match_events`, and no test notices.
    """

    #: Every column name that would decide something M6.5-B must not decide.
    FORBIDDEN = frozenset(
        {
            "score",
            "home_goals",
            "away_goals",
            "home_score",
            "away_score",
            "status",
            "truth_status",
            "state",
            "is_head",
            "is_current",
            "head",
            "canonical",
            "is_canonical",
            "preferred",
            "preferred_provider",
            "provider_priority",
            "priority",
            "confidence",
            "corrected_at",
        }
    )

    def test_no_match_table_carries_a_column_that_decides(self):
        # `column.name`, not `column`. Written as `column in self.FORBIDDEN`
        # this compared `Column` objects against a set of strings, which is
        # never true — so the tripwire guarding the M6.5-D boundary could not
        # fire, on any schema, for any column. The property held; the check
        # did not.
        offenders = [
            f"{table.name}.{column.name}"
            for table in MATCH_TABLES
            for column in table.c
            if column.name in self.FORBIDDEN
        ]

        assert offenders == []

    def test_the_forbidden_column_sweep_can_actually_fail(self):
        """The control the previous version needed and did not have.

        Its positive control asserted `"supersedes" in table.c`, a string
        lookup on a `ColumnCollection` — which exercises neither the loop nor
        the comparison that was broken. This runs the real expression over a
        table that does carry the forbidden columns."""
        guilty = Table(
            "match_scores_probe",
            MetaData(),
            Column("score", String(8)),
            Column("is_head", String(8)),
            Column("supersedes", String(8)),
        )

        caught = [column.name for column in guilty.c if column.name in self.FORBIDDEN]

        assert sorted(caught) == ["is_head", "score"]

    def test_every_record_table_requires_its_provenance(self):
        """An optional provenance column makes fabrication a one-line backfill:
        somebody fills the gap with a plausible source and nothing fails."""
        for table in MATCH_TABLES:
            if table in NOT_RECORD_TABLES:
                continue
            for column in ("source_id", "evidence_id", "published_at", "ingested_at"):
                assert not table.c[column].nullable, f"{table.name}.{column}"

    def test_every_revision_column_refuses_a_second_successor(self):
        """Property (2) of "exactly one head": without it a chain forks, and
        "what did this source last say" has two answers."""
        for table in MATCH_TABLES:
            if "supersedes" not in table.c:
                continue
            assert table.c["supersedes"].unique, table.name

    def test_the_sweep_covers_every_match_table_in_the_schema(self):
        """The positive control for all three checks above. A table added to
        the schema and not to `MATCH_TABLES` would be swept by nothing, and
        every absence check would keep passing."""
        from nqfin.persistence.tables import metadata

        in_schema = {name for name in metadata.tables if name.startswith("match_")}

        assert in_schema == {table.name for table in MATCH_TABLES}


# ---------------------------------------------------------------------------
# Fixture-state corrections
# ---------------------------------------------------------------------------


def _state(
    fixture_id: FixtureId,
    provider: str,
    index: int,
    state: FixtureState,
    *,
    ref: str,
    supersedes: MatchObservationId | None = None,
) -> MatchObservation:
    return _observation(
        fixture_id,
        provider,
        index,
        kind=ObservationKind.FIXTURE_STATE_CHANGE,
        fixture_state=state,
        provider_event_ref=ref,
        supersedes=supersedes,
    )


class TestAFixtureStateCorrectionAfterSuspension:
    def test_the_correction_becomes_the_head_and_the_original_stays_readable(self, store):
        """The whole reason a correction is an append. An UPDATE would leave no
        record that the feed ever said the match was suspended, and "what did
        we publish at 21:04" would be unanswerable."""
        _, engine = store
        fixture = _fixture("alpha")
        live = _state(fixture.id, "alpha", 1, FixtureState.LIVE, ref="alpha:state:1")
        suspended = _state(fixture.id, "alpha", 2, FixtureState.SUSPENDED, ref="alpha:state:2")
        corrected = _state(
            fixture.id,
            "alpha",
            3,
            FixtureState.ABANDONED,
            ref="alpha:state:2",
            supersedes=suspended.id,
        )

        with engine.begin() as conn:
            append_fixture(conn, fixture)
            for record in (live, suspended, corrected):
                append_observation(conn, record)

        with engine.connect() as conn:
            stored = load_fixture_observations(conn, fixture.id)

        assert len(stored) == 3, "the superseded revision is still stored"
        in_force = {o.id for o in heads(stored)}
        assert in_force == {live.id, corrected.id}
        assert suspended.id not in in_force

        (lifecycle,) = lifecycles(stored)
        assert lifecycle.current is FixtureState.ABANDONED
        assert lifecycle.findings == ()

    def test_an_illegal_sequence_is_recorded_and_reported_rather_than_refused(self, store):
        """A feed reporting a match postponed after kickoff is mis-stamped.
        Refusing the write would drop the provider's account, and a dropped
        assertion cannot be recovered by any later append — so it is stored,
        and the illegality becomes a finding."""
        _, engine = store
        fixture = _fixture("alpha")
        live = _state(fixture.id, "alpha", 1, FixtureState.LIVE, ref="alpha:state:1")
        postponed = _state(fixture.id, "alpha", 2, FixtureState.POSTPONED, ref="alpha:state:2")

        with engine.begin() as conn:
            append_fixture(conn, fixture)
            append_observation(conn, live)
            append_observation(conn, postponed)

        with engine.connect() as conn:
            stored = load_fixture_observations(conn, fixture.id)

        (lifecycle,) = lifecycles(stored)
        assert [f.observation_id for f in lifecycle.findings] == [postponed.id]
        assert "live -> postponed" in lifecycle.findings[0].detail

    def test_two_providers_disagreeing_about_the_state_produce_two_lifecycles(self, store):
        """Neither preferred, neither merged. This is the case M6.5 exists to
        model, and a store that answered "the fixture's state" would have had
        to pick one."""
        _, engine = store
        fixture = _fixture("alpha")

        with engine.begin() as conn:
            append_fixture(conn, fixture)
            append_observation(conn, _state(fixture.id, "alpha", 1, FixtureState.LIVE, ref="a:1"))
            append_observation(conn, _state(fixture.id, "beta", 1, FixtureState.DELAYED, ref="b:1"))

        with engine.connect() as conn:
            stored = load_fixture_observations(conn, fixture.id)

        by_source = {lc.source_id: lc.current for lc in lifecycles(stored)}

        assert by_source == {"src_alpha": FixtureState.LIVE, "src_beta": FixtureState.DELAYED}


# ---------------------------------------------------------------------------
# Clock revisions
# ---------------------------------------------------------------------------


class TestAClockRevisionMovingBackward:
    def test_the_head_is_the_correction_even_though_it_reads_earlier(self, store):
        """A policy that took the largest reading would silently keep 63:00
        after the provider restamped the incident to 61:00 — and the wrong
        minute is the one that gets published."""
        _, engine = store
        fixture = _fixture("alpha")
        first = _observation(
            fixture.id,
            "alpha",
            1,
            kind=ObservationKind.CLOCK_STOPPED,
            provider_event_ref="alpha:clock:1",
            reading=ClockReading(period=Period.SECOND_HALF, elapsed_seconds=3780),
        )
        corrected = _observation(
            fixture.id,
            "alpha",
            2,
            kind=ObservationKind.CLOCK_STOPPED,
            provider_event_ref="alpha:clock:1",
            reading=ClockReading(period=Period.SECOND_HALF, elapsed_seconds=3660),
            supersedes=first.id,
        )

        with engine.begin() as conn:
            append_fixture(conn, fixture)
            append_observation(conn, first)
            append_observation(conn, corrected)

        with engine.connect() as conn:
            stored = load_fixture_observations(conn, fixture.id)

        (head,) = clock_heads(stored)

        assert head.observation.id == corrected.id
        assert head.observation.reading is not None
        assert head.observation.reading.elapsed_seconds == 3660
        assert head.revisions == 2, "the superseded reading is still behind the head"
        assert head.policy == CLOCK_HEAD_POLICY

    def test_a_mis_stamped_feed_does_not_move_the_head(self, store):
        """The head follows the lineage, never the timestamps. A feed whose
        clocks disagree with its own revision order is precisely what this
        domain exists to catch, and a head derived from `ingested_at` would
        adopt the mis-stamping instead of exposing it: the superseded reading
        would come back in force because it happened to be stamped last."""
        _, engine = store
        fixture = _fixture("alpha")
        first = _observation(
            fixture.id,
            "alpha",
            5,  # stamped *after* the revision that replaces it
            kind=ObservationKind.PERIOD_START,
            provider_event_ref="alpha:period:2",
            reading=ClockReading(period=Period.SECOND_HALF, elapsed_seconds=2700),
        )
        corrected = _observation(
            fixture.id,
            "alpha",
            2,
            kind=ObservationKind.PERIOD_START,
            provider_event_ref="alpha:period:2",
            reading=ClockReading(period=Period.SECOND_HALF, elapsed_seconds=2705),
            supersedes=first.id,
        )

        with engine.begin() as conn:
            append_fixture(conn, fixture)
            append_observation(conn, first)
            append_observation(conn, corrected)

        with engine.connect() as conn:
            stored = load_fixture_observations(conn, fixture.id)

        assert corrected.ingested_at < first.ingested_at  # the mis-stamping

        (head,) = clock_heads(stored)

        assert head.observation.id == corrected.id

    def test_a_revision_cannot_be_written_before_the_record_it_replaces(self, store):
        """A consequence of the composite lineage key, worth pinning: a feed
        replaying its buffer newest-first cannot land a correction on a
        predecessor storage has never seen. The alternative — accepting it and
        resolving later — would mean holding a revision whose chain cannot be
        walked, which is the dangling state the load-time check refuses."""
        _, engine = store
        fixture = _fixture("alpha")
        first = _observation(fixture.id, "alpha", 1, provider_event_ref="alpha:ev:9")
        corrected = _observation(
            fixture.id, "alpha", 2, provider_event_ref="alpha:ev:9", supersedes=first.id
        )

        with engine.begin() as conn:
            append_fixture(conn, fixture)

        with refuses(engine) as conn:
            append_observation(conn, corrected)


# ---------------------------------------------------------------------------
# One head per chain, enforced by storage
# ---------------------------------------------------------------------------


class TestStorageEnforcesOneHeadPerChain:
    def test_a_chain_cannot_fork(self, store):
        """Two revisions each claiming to replace one predecessor gives the
        chain two heads, and "what did this source last say" two answers."""
        _, engine = store
        fixture = _fixture("alpha")
        original = _state(fixture.id, "alpha", 1, FixtureState.LIVE, ref="alpha:state:1")
        first = _state(
            fixture.id,
            "alpha",
            2,
            FixtureState.SUSPENDED,
            ref="alpha:state:1",
            supersedes=original.id,
        )
        second = _state(
            fixture.id,
            "alpha",
            3,
            FixtureState.ABANDONED,
            ref="alpha:state:1",
            supersedes=original.id,
        )

        with engine.begin() as conn:
            append_fixture(conn, fixture)
            append_observation(conn, original)
            append_observation(conn, first)

        with refuses(engine) as conn:
            append_observation(conn, second)

    def test_one_provider_cannot_open_two_chains_under_one_feed_key(self, store):
        _, engine = store
        fixture = _fixture("alpha")

        with engine.begin() as conn:
            append_fixture(conn, fixture)
            append_observation(
                conn, _state(fixture.id, "alpha", 1, FixtureState.LIVE, ref="alpha:state:1")
            )

        with refuses(engine) as conn:
            append_observation(
                conn,
                _state(fixture.id, "alpha", 2, FixtureState.SUSPENDED, ref="alpha:state:1"),
            )

    def test_two_providers_may_use_the_same_feed_key(self, store):
        """The opening index is scoped to the lineage, not to the fixture. Two
        providers numbering their events from one is ordinary, and a key space
        shared across providers would make the second one's write a duplicate."""
        _, engine = store
        fixture = _fixture("alpha")

        with engine.begin() as conn:
            append_fixture(conn, fixture)
            append_observation(conn, _state(fixture.id, "alpha", 1, FixtureState.LIVE, ref="ev:1"))
            append_observation(
                conn, _state(fixture.id, "beta", 1, FixtureState.DELAYED, ref="ev:1")
            )

        with engine.connect() as conn:
            assert len(load_fixture_observations(conn, fixture.id)) == 2

    def test_one_provider_cannot_supersede_another_providers_revision(self, store):
        """Reconciliation performed by an INSERT. Left unguarded, the increment
        forbidden to decide between providers could do it in one statement."""
        _, engine = store
        fixture = _fixture("alpha")
        theirs = _state(fixture.id, "alpha", 1, FixtureState.LIVE, ref="alpha:state:1")
        mine = _state(
            fixture.id,
            "beta",
            1,
            FixtureState.SUSPENDED,
            ref="beta:state:1",
            supersedes=theirs.id,
        )

        with engine.begin() as conn:
            append_fixture(conn, fixture)
            append_observation(conn, theirs)

        with refuses(engine) as conn:
            append_observation(conn, mine)

    def test_a_revision_cannot_change_the_kind_of_the_thing_it_corrects(self, store):
        """A goal superseded by a card is not a correction; it is two events
        collapsed into one chain, and the card would inherit the goal's
        history."""
        _, engine = store
        fixture = _fixture("alpha")
        goal = _observation(fixture.id, "alpha", 1, provider_event_ref="alpha:ev:1")
        card = _observation(
            fixture.id,
            "alpha",
            2,
            kind=ObservationKind.YELLOW_CARD,
            provider_event_ref="alpha:ev:1",
            supersedes=goal.id,
        )

        with engine.begin() as conn:
            append_fixture(conn, fixture)
            append_observation(conn, goal)

        with refuses(engine) as conn:
            append_observation(conn, card)

    def test_a_revision_naming_a_predecessor_that_is_not_stored_fails_the_load(self, store):
        """Defence in depth, and the reason the load re-derives what the schema
        already promises. The constraints hold for rows written through this
        engine; an import run with foreign keys disabled — which is how bulk
        loads are routinely run — writes whatever it was given. A dangling
        predecessor would otherwise read as a record with no correction
        history, the opposite of what a missing link means."""
        _, engine = store
        fixture = _fixture("alpha")
        original = _state(fixture.id, "alpha", 1, FixtureState.LIVE, ref="alpha:state:1")
        successor = _state(
            fixture.id,
            "alpha",
            2,
            FixtureState.SUSPENDED,
            ref="alpha:state:1",
            supersedes=original.id,
        )

        with engine.begin() as conn:
            append_fixture(conn, fixture)
            append_observation(conn, original)
            append_observation(conn, successor)

        # A second engine with no foreign-key pragma: the bulk-import path.
        careless = create_engine(str(engine.url))
        _OPENED.append(careless)
        with careless.begin() as conn:
            conn.execute(
                match_observations_table.update()
                .where(match_observations_table.c.id == successor.id)
                .values(supersedes="obs_never_stored")
            )

        with engine.connect() as conn, pytest.raises(MatchLineageError) as raised:
            load_fixture_observations(conn, fixture.id)

        assert raised.value.code is LineageFinding.DANGLING_PREDECESSOR


class TestConcurrentFixtureStateWrites:
    def test_two_processes_opening_one_chain_at_once_resolve_at_the_storage_tier(self, store):
        """A read-then-write guard in the application loses this race by
        design: both writers find no opening revision, both proceed, and the
        fixture ends with two heads and no record of which was first."""
        url, engine = store
        fixture = _fixture("alpha")
        with engine.begin() as conn:
            append_fixture(conn, fixture)

        barrier = threading.Barrier(2)
        outcomes: list[str] = []
        lock = threading.Lock()

        def write(index: int) -> None:
            own = _engine(url)
            record = _state(fixture.id, "alpha", index + 1, FixtureState.LIVE, ref="alpha:state:1")
            barrier.wait()
            try:
                with own.begin() as conn:
                    append_observation(conn, record)
                outcome = "committed"
            except Exception:
                outcome = "refused"
            with lock:
                outcomes.append(outcome)

        threads = [threading.Thread(target=write, args=(i,)) for i in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        assert sorted(outcomes) == ["committed", "refused"]
        with engine.connect() as conn:
            assert len(load_fixture_observations(conn, fixture.id)) == 1


# ---------------------------------------------------------------------------
# Process kill
# ---------------------------------------------------------------------------

_CHILD = textwrap.dedent(
    """
    import datetime
    import sys
    import time

    from sqlalchemy import create_engine, event, insert
    from nqfin.persistence.tables import evidence_table, match_observations_table

    __PAYLOADS__

    url, ready, mode = sys.argv[1], sys.argv[2], sys.argv[3]
    engine = create_engine(url)

    @event.listens_for(engine, "connect")
    def _fk(dbapi_connection, _record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    if mode == "mid-transaction":
        # Killed after the evidence row is written and before the observation
        # that cites it, inside one transaction that never commits.
        with engine.begin() as conn:
            conn.execute(insert(evidence_table), EVIDENCE)
            open(ready, "w").write("x")
            time.sleep(120)
    else:
        # Killed immediately after the append commits, with nothing else left
        # to do — because there is nothing else to do.
        with engine.begin() as conn:
            conn.execute(insert(evidence_table), EVIDENCE)
            conn.execute(insert(match_observations_table), OBSERVATION)
        open(ready, "w").write("x")
        time.sleep(120)
    """
)


def _run_child(tmp_path: Path, url: str, mode: str, payload: dict[str, object]) -> None:
    """Start a real process, wait for it to reach the failure point, SIGKILL it.

    `SIGKILL` rather than an exception or `SIGTERM`: the point is a process
    that gets no chance to clean up, roll back, or flush. Anything catchable
    would test the handler instead of the storage tier.
    """
    script = tmp_path / "child.py"
    ready = tmp_path / f"ready-{mode}"
    script.write_text(
        _CHILD.replace(
            "__PAYLOADS__",
            f"EVIDENCE = {payload['evidence']!r}\nOBSERVATION = {payload['observation']!r}",
        ),
        encoding="utf-8",
    )
    child = subprocess.Popen(  # noqa: S603
        [sys.executable, str(script), url, str(ready), mode],
        cwd=REPO_ROOT,
        env={**os.environ, "PYTHONPATH": str(REPO_ROOT / "src")},
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    try:
        deadline = time.monotonic() + 30
        while not ready.exists():
            if child.poll() is not None:
                _, err = child.communicate()
                pytest.fail(f"child exited before reaching the failure point: {err.decode()}")
            if time.monotonic() > deadline:
                pytest.fail("child never reached the failure point")
            time.sleep(0.02)
        os.kill(child.pid, signal.SIGKILL)
    finally:
        child.wait(timeout=30)
        child.stdout.close()  # type: ignore[union-attr]
        child.stderr.close()  # type: ignore[union-attr]

    assert child.returncode == -signal.SIGKILL


class TestAKilledProcess:
    """A real `SIGKILL`, at the two boundaries an append-only writer has."""

    def _payloads(self, fixture_id: FixtureId) -> dict[str, object]:
        return {
            "evidence": {
                "id": "evd_crash",
                "kind": "licensed_feed_record",
                "source_id": "src_alpha",
                "summary": "the payload the process died holding",
                "permission": "background_only",
                "content_hash": None,
                "obtained_at": NOW,
                "created_at": NOW,
            },
            "observation": {
                "id": "obs_crash",
                "fixture_id": str(fixture_id),
                "kind": ObservationKind.GOAL.value,
                "provider_event_ref": "alpha:crash:1",
                "reading_period": None,
                "reading_elapsed_seconds": None,
                "reading_added_time_seconds": None,
                "clock_precision": "second",
                "clock_running": None,
                "kick_index": None,
                "event_at": None,
                "match_team_id": None,
                "subject_mention_id": None,
                "related_mention_id": None,
                "fixture_state": None,
                "supersedes": None,
                "source_id": "src_alpha",
                "evidence_id": "evd_crash",
                "published_at": NOW,
                "ingested_at": NOW,
            },
        }

    def test_dying_between_the_evidence_and_the_observation_leaves_neither(self, store, tmp_path):
        """The failure point the ingestion contract is built around. Both
        writes are one transaction, so the window the question names does not
        exist — and a redelivery afterwards creates the observation cleanly
        rather than finding an orphaned evidence node to attach to."""
        url, engine = store
        fixture = _fixture("alpha")
        with engine.begin() as conn:
            append_fixture(conn, fixture)

        _run_child(tmp_path, url, "mid-transaction", self._payloads(fixture.id))

        with engine.connect() as conn:
            evidence = conn.execute(
                select(func.count())
                .select_from(evidence_table)
                .where(evidence_table.c.id == "evd_crash")
            ).scalar_one()
            assert evidence == 0
            assert load_fixture_observations(conn, fixture.id) == ()

    def test_dying_straight_after_the_append_leaves_a_visible_head(self, store, tmp_path):
        """The test a stored-head design could not pass. There is no head
        advancement to be killed before: the head is whatever nothing
        supersedes, so a revision is in force the instant its transaction
        commits."""
        url, engine = store
        fixture = _fixture("alpha")
        with engine.begin() as conn:
            append_fixture(conn, fixture)

        _run_child(tmp_path, url, "after-commit", self._payloads(fixture.id))

        with engine.connect() as conn:
            stored = load_fixture_observations(conn, fixture.id)

        assert [o.id for o in stored] == ["obs_crash"]
        assert [o.id for o in heads(stored)] == ["obs_crash"]


# ---------------------------------------------------------------------------
# Migration
# ---------------------------------------------------------------------------


class TestTheMigrationRoundTripsWithHistoryPresent:
    def test_base_to_head_to_base_with_superseded_revisions_stored(self, tmp_path):
        """`metadata.create_all` and the migration are two descriptions of one
        schema, and only one of them runs in production. This exercises the
        migration itself, with a revision chain in the tables — the shape a
        constraint added later could not be applied over."""
        database = tmp_path / "migrated.db"
        url = f"sqlite+pysqlite:///{database}"
        environment = {**os.environ, "NQFIN_DATABASE_URL": url}

        def alembic(*args: str) -> None:
            result = subprocess.run(  # noqa: S603
                [sys.executable, "-m", "alembic", *args],
                cwd=REPO_ROOT,
                env=environment,
                capture_output=True,
                text=True,
            )
            assert result.returncode == 0, result.stderr

        alembic("upgrade", "head")

        engine = _engine(url)
        _provenance(engine, "alpha")
        fixture = _fixture("alpha")
        original = _state(fixture.id, "alpha", 1, FixtureState.LIVE, ref="alpha:state:1")
        correction = _state(
            fixture.id,
            "alpha",
            2,
            FixtureState.SUSPENDED,
            ref="alpha:state:1",
            supersedes=original.id,
        )
        with engine.begin() as conn:
            append_fixture(conn, fixture)
            append_observation(conn, original)
            append_observation(conn, correction)

        # The constraints exist on the migrated schema too, not only on the one
        # `create_schema` builds.
        with refuses(engine) as conn:
            append_observation(
                conn,
                _state(
                    fixture.id,
                    "alpha",
                    3,
                    FixtureState.ABANDONED,
                    ref="alpha:state:1",
                    supersedes=original.id,
                ),
            )

        with engine.connect() as conn:
            assert len(load_fixture_observations(conn, fixture.id)) == 2

        engine.dispose()
        alembic("downgrade", "base")
        alembic("upgrade", "head")

        # Stated rather than discovered during an incident: the downgrade drops
        # the tables, so the match history does not survive it. The reverse
        # migration is a schema guarantee, not a data one.
        fresh = _engine(url)
        with fresh.connect() as conn:
            remaining = conn.execute(
                select(func.count()).select_from(match_observations_table)
            ).scalar_one()

        assert remaining == 0

"""What a wall tile may say, and everything it must refuse to say.

The match domain holds what each source filed, per source, with the
disagreements intact. A wall wants one name per side and one status per match.
Those are not the same thing, and the gap between them is where a tile would
invent football.

So most of this file is absences. Every test that asserts `None` is asserting
that the composer declined to choose between sources — which is M6.5-D's
decision to make and is not made here.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from nqfin.entities.models import MentionId
from nqfin.match.clocks import EventAt, IngestedAt, PublishedAt
from nqfin.match.fixture import FixtureState
from nqfin.match.ids import (
    CompetitionId,
    FixtureId,
    MatchObservationId,
    MatchTeamId,
    SeasonId,
)
from nqfin.match.models import (
    Competition,
    Fixture,
    MatchObservation,
    MatchSide,
    MatchTeam,
    ObservationKind,
    Season,
)
from nqfin.persistence.match_store import MatchRecords
from nqfin.queries.wall import fixture_context, superseded_fixture_ids, wall_contexts

NOW = datetime(2026, 8, 9, 15, 0, tzinfo=UTC)
HOME = MentionId("men_home")
AWAY = MentionId("men_away")


def _stamps(source: str = "alpha", minute: int = 0) -> dict[str, object]:
    return {
        "source_id": f"src_{source}",
        "evidence_id": f"evd_{source}_{minute}",
        "published_at": PublishedAt(NOW + timedelta(minutes=minute)),
        "ingested_at": IngestedAt(NOW + timedelta(minutes=minute, seconds=5)),
    }


def fixture(fid: str = "fix_1", **overrides) -> Fixture:
    fields: dict[str, object] = {
        "id": FixtureId(fid),
        "home_club_mention_id": HOME,
        "away_club_mention_id": AWAY,
        "scheduled_kickoff": EventAt(NOW + timedelta(hours=2)),
        **_stamps(),
    }
    fields.update(overrides)
    return Fixture(**fields)  # type: ignore[arg-type]


def team(
    fid: str, side: MatchSide, name: str, *, tid: str, source: str = "alpha", **over
) -> MatchTeam:
    fields: dict[str, object] = {
        "id": MatchTeamId(tid),
        "fixture_id": FixtureId(fid),
        "side": side,
        "club_mention_id": HOME if side is MatchSide.HOME else AWAY,
        "asserted_name": name,
        **_stamps(source),
    }
    fields.update(over)
    return MatchTeam(**fields)  # type: ignore[arg-type]


def state(
    fid: str, value: FixtureState, *, oid: str, source: str = "alpha", minute: int = 0
) -> MatchObservation:
    return MatchObservation(  # type: ignore[arg-type]
        id=MatchObservationId(oid),
        fixture_id=FixtureId(fid),
        kind=ObservationKind.FIXTURE_STATE_CHANGE,
        provider_event_ref=f"{source}-{oid}",
        fixture_state=value,
        **_stamps(source, minute),
    )


class TestAParticipantIsNamedOnlyWhenSourcesAgree:
    def test_one_filing_names_the_side(self):
        records = MatchRecords(
            fixtures=(fixture(),),
            teams=(team("fix_1", MatchSide.HOME, "Northgate United", tid="mtm_1"),),
        )

        [context] = wall_contexts(records)

        assert context.home.asserted_name == "Northgate United"
        assert context.home.contested is False

    def test_two_sources_filing_different_names_leave_it_unnamed(self):
        """`(fixture_id, side)` is deliberately not unique so both filings
        survive capture. Choosing between them here would be the reconciliation
        that constraint exists to defer — and the member would be shown one
        provider's answer wearing the authority of a decided one."""
        records = MatchRecords(
            fixtures=(fixture(),),
            teams=(
                team("fix_1", MatchSide.HOME, "Northgate United", tid="mtm_1", source="alpha"),
                team("fix_1", MatchSide.HOME, "Northgate Utd", tid="mtm_2", source="beta"),
            ),
        )

        [context] = wall_contexts(records)

        assert context.home.asserted_name is None
        assert context.home.contested is True

    def test_a_source_correcting_itself_is_not_a_disagreement(self):
        """A superseding filing replaces its predecessor. Counting the
        correction as a conflict would report every revised team sheet as
        contested, which would make the contested flag meaningless."""
        records = MatchRecords(
            fixtures=(fixture(),),
            teams=(
                team("fix_1", MatchSide.HOME, "Northgate Utd", tid="mtm_1"),
                team("fix_1", MatchSide.HOME, "Northgate United", tid="mtm_2", supersedes="mtm_1"),
            ),
        )

        [context] = wall_contexts(records)

        assert context.home.asserted_name == "Northgate United"
        assert context.home.contested is False

    def test_no_team_sheet_leaves_the_side_unnamed_and_uncontested(self):
        """Absent and disputed are different states. A fixture filed before any
        team sheet is normal; reporting it as contested would invent a
        disagreement between sources that have not spoken."""
        [context] = wall_contexts(MatchRecords(fixtures=(fixture(),)))

        assert context.home.asserted_name is None
        assert context.home.contested is False

    def test_the_mention_is_always_carried_even_when_unnamed(self):
        """It comes from the fixture rather than from a team sheet, so it
        survives having no name — and it is a mention, never an entity."""
        [context] = wall_contexts(MatchRecords(fixtures=(fixture(),)))

        assert context.home.mention_id == HOME
        assert context.away.mention_id == AWAY


class TestStatusIsNeverChosenForTheMember:
    def test_no_state_asserted_reads_as_unknown_rather_than_scheduled(self):
        """`SCHEDULED` is the most common answer and would be right most of the
        time, which is exactly what makes guessing it dangerous."""
        [context] = wall_contexts(MatchRecords(fixtures=(fixture(),)))

        assert context.asserted_state is None
        assert context.sources_asserting_state == 0
        assert context.state_contested is False

    def test_one_source_asserting_a_state_carries_it(self):
        records = MatchRecords(
            fixtures=(fixture(),),
            observations=(state("fix_1", FixtureState.LIVE, oid="obs_1"),),
        )

        [context] = wall_contexts(records)

        assert context.asserted_state is FixtureState.LIVE
        assert context.sources_asserting_state == 1

    def test_two_sources_agreeing_still_carries_it(self):
        records = MatchRecords(
            fixtures=(fixture(),),
            observations=(
                state("fix_1", FixtureState.LIVE, oid="obs_1", source="alpha"),
                state("fix_1", FixtureState.LIVE, oid="obs_2", source="beta"),
            ),
        )

        [context] = wall_contexts(records)

        assert context.asserted_state is FixtureState.LIVE
        assert context.sources_asserting_state == 2

    def test_two_sources_disagreeing_withhold_the_state(self):
        """The case ADR-0022 says M6.5 exists to model. Two providers
        disagreeing about whether a match has kicked off is not a fault to
        resolve here; deciding between them is M6.5-D."""
        records = MatchRecords(
            fixtures=(fixture(),),
            observations=(
                state("fix_1", FixtureState.LIVE, oid="obs_1", source="alpha"),
                state("fix_1", FixtureState.SCHEDULED, oid="obs_2", source="beta"),
            ),
        )

        [context] = wall_contexts(records)

        assert context.asserted_state is None
        assert context.state_contested is True
        assert context.sources_asserting_state == 2

    def test_one_source_revising_itself_gives_its_latest_word(self):
        """Within one source, later publication supersedes earlier. That is not
        reconciliation across providers — it is one provider's own account."""
        records = MatchRecords(
            fixtures=(fixture(),),
            observations=(
                state("fix_1", FixtureState.SCHEDULED, oid="obs_1", minute=0),
                state("fix_1", FixtureState.LIVE, oid="obs_2", minute=5),
            ),
        )

        [context] = wall_contexts(records)

        assert context.asserted_state is FixtureState.LIVE
        assert context.state_contested is False


class TestCompetitionComesThroughTheSeasonOrNotAtAll:
    def test_the_join_is_followed_when_both_hops_exist(self):
        records = MatchRecords(
            competitions=(
                Competition(  # type: ignore[arg-type]
                    id=CompetitionId("cmp_1"),
                    competition_mention_id=MentionId("men_cmp"),
                    asserted_name="Northern Invitational",
                    **_stamps(),
                ),
            ),
            seasons=(
                Season(  # type: ignore[arg-type]
                    id=SeasonId("ssn_1"),
                    competition_id=CompetitionId("cmp_1"),
                    asserted_label="2026/27",
                    **_stamps(),
                ),
            ),
            fixtures=(fixture(season_id=SeasonId("ssn_1")),),
        )

        [context] = wall_contexts(records)

        assert context.competition_id == "cmp_1"
        assert context.competition_name == "Northern Invitational"

    def test_a_fixture_with_no_season_is_still_shown(self):
        """A missing join is missing information about a real match. Hiding the
        match would be deciding that an incompletely-filed fixture does not
        exist."""
        [context] = wall_contexts(MatchRecords(fixtures=(fixture(),)))

        assert context.competition_id is None
        assert context.competition_name is None
        assert context.fixture_id == "fix_1"

    def test_a_season_naming_an_absent_competition_yields_the_id_without_a_name(self):
        records = MatchRecords(
            seasons=(
                Season(  # type: ignore[arg-type]
                    id=SeasonId("ssn_1"),
                    competition_id=CompetitionId("cmp_missing"),
                    asserted_label="2026/27",
                    **_stamps(),
                ),
            ),
            fixtures=(fixture(season_id=SeasonId("ssn_1")),),
        )

        [context] = wall_contexts(records)

        assert context.competition_id == "cmp_missing"
        assert context.competition_name is None


class TestOnlyFixturesInForceReachTheWall:
    def test_a_superseded_revision_is_not_a_second_match(self):
        records = MatchRecords(
            fixtures=(
                fixture("fix_1"),
                fixture("fix_2", supersedes=FixtureId("fix_1")),
            )
        )

        contexts = wall_contexts(records)

        assert [c.fixture_id for c in contexts] == ["fix_2"]

    def test_a_superseded_revision_is_distinguishable_from_one_that_never_existed(self):
        """Two situations that both produce no context and mean entirely
        different things to whoever is asking."""
        records = MatchRecords(
            fixtures=(
                fixture("fix_1"),
                fixture("fix_2", supersedes=FixtureId("fix_1")),
            )
        )

        assert fixture_context(records, FixtureId("fix_1")) is None
        assert superseded_fixture_ids(records) == frozenset({"fix_1"})
        assert fixture_context(records, FixtureId("fix_nonexistent")) is None
        assert "fix_nonexistent" not in superseded_fixture_ids(records)

    def test_one_fixture_is_returned_by_its_own_identifier(self):
        records = MatchRecords(fixtures=(fixture("fix_1"), fixture("fix_2")))

        found = fixture_context(records, FixtureId("fix_2"))

        assert found is not None
        assert found.fixture_id == "fix_2"


class TestOrdering:
    def test_kickoffs_come_first_and_in_order(self):
        records = MatchRecords(
            fixtures=(
                fixture("fix_late", scheduled_kickoff=EventAt(NOW + timedelta(hours=5))),
                fixture("fix_early", scheduled_kickoff=EventAt(NOW + timedelta(hours=1))),
            )
        )

        assert [c.fixture_id for c in wall_contexts(records)] == ["fix_early", "fix_late"]

    def test_a_fixture_with_no_kickoff_sorts_last_rather_than_vanishing(self):
        """A kickoff nobody filed is missing information about a real match."""
        records = MatchRecords(
            fixtures=(
                fixture("fix_undated", scheduled_kickoff=None),
                fixture("fix_dated", scheduled_kickoff=EventAt(NOW + timedelta(hours=1))),
            )
        )

        assert [c.fixture_id for c in wall_contexts(records)] == ["fix_dated", "fix_undated"]


class TestNothingIsInvented:
    def test_an_empty_domain_produces_an_empty_wall(self):
        assert wall_contexts(MatchRecords()) == ()

    def test_a_context_carries_no_score_no_odds_and_no_prediction(self):
        """The fields that would make a tile look populated are the fields this
        domain cannot prove. Asserted by shape rather than by review."""
        [context] = wall_contexts(MatchRecords(fixtures=(fixture(),)))

        for invented in ("score", "home_score", "away_score", "odds", "prediction", "form"):
            assert not hasattr(context, invented), f"a tile field {invented!r} was invented"

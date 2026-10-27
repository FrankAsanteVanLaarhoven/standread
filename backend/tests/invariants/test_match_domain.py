"""The M6.5-A match domain, attacked rather than exercised.

Three properties carry this file, and each is a thing a live-event domain gets
wrong in a way no feature test would notice:

* **Football time cannot be reached from wall time.** Not by convention — there
  is no instant inside a clock reading to reach, and no function that would
  make one.
* **Nothing here decides between sources.** No canonical flag, no priority, no
  score, no truth status. A field that exists gets filled in, and the increment
  that fills it in is the one that quietly acquires the authority to discard a
  provider's account.
* **No vocabulary member may displace a reading.** A period called `ABANDONED`
  would lose the 63' a match was abandoned at — and unlike every other mistake
  in an append-only system, that one cannot be corrected later, because the
  minute was never captured.

Several checks below are absence checks, and an absence check passes on an
empty package. Every one therefore carries a **positive control** asserting the
scan found something it should — otherwise the test proves the walker is broken
rather than that the code is clean.
"""

from __future__ import annotations

import ast
import inspect
from pathlib import Path

import pytest
from pydantic import ValidationError

from nqfin.domain.errors import IllegalTransitionError
from nqfin.match import clocks, fixture, ids, lineage, models, period
from nqfin.match.clocks import ClockReading
from nqfin.match.fixture import FixtureState as F
from nqfin.match.models import ObservationKind
from nqfin.match.period import Period as MatchPeriod

ROOT = Path(__file__).resolve().parents[2]
PACKAGE = ROOT / "src" / "nqfin" / "match"

MODULES = (ids, clocks, period, fixture, models, lineage)


def _annotations(module: object) -> list[tuple[str, str]]:
    """Every annotated field in a module, as (owner, rendered annotation).

    Read from the AST rather than from `model_fields`, because `from __future__
    import annotations` leaves them as strings anyway and a walker that only
    saw resolved types would miss exactly the ones written as `X | None`.
    """
    source = Path(inspect.getfile(module)).read_text(encoding="utf-8")  # type: ignore[arg-type]
    tree = ast.parse(source)
    found: list[tuple[str, str]] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.ClassDef):
            continue
        for statement in node.body:
            if isinstance(statement, ast.AnnAssign) and statement.annotation is not None:
                found.append((node.name, ast.unparse(statement.annotation)))
    return found


ALL_ANNOTATIONS = [(m.__name__, owner, text) for m in MODULES for owner, text in _annotations(m)]

#: Modules with annotated class fields, which is what the sweep reads.
#:
#: Named explicitly rather than derived, so that a module dropping out of the
#: sweep is a failure rather than a silently smaller scan. `ids.py` is all
#: `NewType` assignments and `period.py` is an enum plus module-level tables —
#: neither has an annotated class field, and both are checked by their own
#: assertions below instead.
CLASS_MODULES = frozenset({clocks.__name__, fixture.__name__, models.__name__, lineage.__name__})


def executable(source: str) -> str:
    """Source with docstrings and comments removed.

    A rule's own explanation must neither satisfy the rule nor trip it. The
    module docstring in `models.py` names `TruthStatus` precisely to say why no
    model carries one, and a scan reading prose would report that sentence as a
    violation of the rule it describes — the same defect that once disabled the
    frontend's route guard with the comment explaining the route guard.
    """
    tree = ast.parse(source)
    for node in ast.walk(tree):
        if isinstance(node, ast.Module | ast.ClassDef | ast.FunctionDef | ast.AsyncFunctionDef):
            body = node.body
            if (
                body
                and isinstance(body[0], ast.Expr)
                and isinstance(body[0].value, ast.Constant)
                and isinstance(body[0].value.value, str)
            ):
                node.body = body[1:] or [ast.Pass()]
    return ast.unparse(tree)


class TestTheWalkerActuallySeesTheCode:
    def test_it_found_annotations_in_every_module_that_declares_a_class(self):
        """The positive control every absence check below depends on. A walker
        returning nothing satisfies all of them while proving nothing."""
        seen = {module for module, _, _ in ALL_ANNOTATIONS}

        assert seen == CLASS_MODULES
        assert len(ALL_ANNOTATIONS) > 40

    def test_the_two_modules_outside_the_sweep_are_outside_it_for_a_reason(self):
        """Stated so their absence above is a fact about them rather than a gap
        in the scan."""
        identifiers = (PACKAGE / "ids.py").read_text(encoding="utf-8")
        periods = (PACKAGE / "period.py").read_text(encoding="utf-8")

        assert identifiers.count("NewType(") == 6
        assert "class " not in identifiers
        assert "class Period(StrEnum)" in periods
        assert not _annotations(period)

    def test_the_stripper_removes_prose_and_keeps_code(self):
        """Directly tested, because every scan below inherits its blind spots
        and a stripper that deletes too much makes them all pass."""
        stripped = executable('"""A docstring naming TruthStatus."""\nx: int = 1  # a comment\n')

        assert "TruthStatus" not in stripped
        assert "x: int = 1" in stripped

    def test_it_reads_an_optional_and_a_tuple_annotation(self):
        """`X | None` and `tuple[X, ...]` are how a forbidden type would most
        likely arrive, so the walker has to render both."""
        rendered = {text for _, _, text in ALL_ANNOTATIONS}

        assert any("| None" in text for text in rendered)
        assert any(text.startswith("tuple[") for text in rendered)
        assert ("MatchObservation", "ClockReading | None") in [
            (owner, text) for _, owner, text in ALL_ANNOTATIONS
        ]


class TestFootballTimeIsNotWallTime:
    def test_a_clock_reading_holds_no_instant(self):
        """The guarantee is the absence. An ordering or comparison built from
        this type cannot reach an instant, because there is none in it."""
        annotations = [text for _, owner, text in ALL_ANNOTATIONS if owner == "ClockReading"]

        assert annotations  # positive control: the class was found
        for text in annotations:
            assert "datetime" not in text
            assert "At" not in text  # EventAt / PublishedAt / IngestedAt

    @pytest.mark.parametrize(
        "forbidden", ["to_datetime", "from_datetime", "extrapolate", "now", "__add__"]
    )
    def test_no_bridge_from_a_reading_to_an_instant_exists(self, forbidden: str):
        """`extrapolate` is the function that derives football time from wall
        time. Once it exists, something calls it during a VAR stop and
        publishes a goal at the wrong minute."""
        assert not hasattr(ClockReading, forbidden)

    def test_the_query_clock_vocabulary_gained_no_member(self):
        """A `Clock.MATCH` would widen every keyset helper to
        `datetime | ClockReading`, and from that moment an event-time family can
        be handed a match clock with no type error."""
        from nqfin.queries.results import Clock, Ordering

        assert {c.value for c in Clock} == {"event_time", "publication_time", "ingestion_time"}
        assert {o.value for o in Ordering} == {"relevance"}

    def test_the_match_package_does_not_import_the_query_layer(self):
        """A `sort_key` living in `queries/results.py` would make that module
        import this package, dissolving the boundary in the other direction."""
        offenders: list[str] = []
        for path in sorted(PACKAGE.rglob("*.py")):
            tree = ast.parse(path.read_text(encoding="utf-8"))
            for node in ast.walk(tree):
                if (
                    isinstance(node, ast.ImportFrom)
                    and node.module
                    and node.module.startswith(("nqfin.queries", "nqfin.api", "nqfin.persistence"))
                ):
                    offenders.append(f"{path.name} -> {node.module}")

        assert offenders == []
        assert len(list(PACKAGE.rglob("*.py"))) >= 6  # positive control


class TestAddedTimeIsNotFoldedIntoElapsed:
    def test_a_reading_on_the_regulation_boundary_is_accepted(self):
        reading = ClockReading(
            period=MatchPeriod.FIRST_HALF, elapsed_seconds=2700, added_time_seconds=180
        )

        assert reading.added_time_seconds == 180

    def test_added_time_folded_into_elapsed_is_refused(self):
        """45+3 arriving as 2880 constructs cleanly under a naive model and then
        sorts into the wrong half."""
        with pytest.raises(ValidationError, match="folded into elapsed"):
            ClockReading(
                period=MatchPeriod.FIRST_HALF, elapsed_seconds=2880, added_time_seconds=180
            )

    def test_a_break_carries_no_clock_at_all(self):
        """Never zero. A zero renders as 0:00 and sorts a half-time reading
        ahead of every event in the half that just ended."""
        with pytest.raises(ValidationError):
            ClockReading(period=MatchPeriod.HALF_TIME, elapsed_seconds=0)

        assert ClockReading(period=MatchPeriod.HALF_TIME).elapsed_seconds is None

    def test_a_playing_period_must_say_where_the_clock_was(self):
        with pytest.raises(ValidationError):
            ClockReading(period=MatchPeriod.SECOND_HALF)

    def test_elapsed_is_cumulative_from_kickoff(self):
        """The convention that silently breaks otherwise: both readings are
        indistinguishable in the first half, so a mistake surfaces only after
        the interval."""
        second_half_start = ClockReading(period=MatchPeriod.SECOND_HALF, elapsed_seconds=2700)
        first_half_end = ClockReading(period=MatchPeriod.FIRST_HALF, elapsed_seconds=2700)

        assert second_half_start.sort_key() > first_half_end.sort_key()

    def test_a_cross_period_delta_is_none_rather_than_a_number(self):
        """45+2 against 46:00 of the second half is a disagreement about which
        half. Reporting 120 seconds would present that as a rounding gap."""
        stoppage = ClockReading(
            period=MatchPeriod.FIRST_HALF, elapsed_seconds=2700, added_time_seconds=120
        )
        restart = ClockReading(period=MatchPeriod.SECOND_HALF, elapsed_seconds=2700)

        assert stoppage.delta_seconds(restart) is None
        assert restart.delta_seconds(restart) == 0


class TestNoVocabularyMemberDisplacesAReading:
    def test_the_period_vocabulary_holds_no_status_shaped_member(self):
        """A period called ABANDONED loses the minute a match was abandoned at,
        and no later append can recover it — the minute was never captured."""
        members = {member.value for member in MatchPeriod}

        for status in ("abandoned", "suspended", "postponed", "cancelled", "pre_match"):
            assert status not in members

    def test_the_fixture_vocabulary_does_hold_them(self):
        """The positive control for the check above. Without it that test
        proves both vocabularies are empty rather than that the split exists."""
        members = {member.value for member in F}

        assert {"abandoned", "suspended", "cancelled", "postponed"} <= members

    def test_an_abandoned_fixture_keeps_the_period_it_was_abandoned_at(self):
        """The whole point of the split, stated as behaviour."""
        fixture.assert_consistent(F.ABANDONED, MatchPeriod.SECOND_HALF)

        with pytest.raises(IllegalTransitionError):
            fixture.assert_consistent(F.ABANDONED, MatchPeriod.FULL_TIME)


class TestTheFixtureTable:
    def test_it_is_total_over_the_vocabulary(self):
        assert set(fixture.LEGAL_PREDECESSORS) == set(F)
        assert set(fixture.PERMITTED_PERIODS) == set(F)

    def test_no_state_is_its_own_predecessor(self):
        for state, predecessors in fixture.LEGAL_PREDECESSORS.items():
            assert state not in predecessors

    def test_reachable_from_agrees_with_the_predicate(self):
        for current in [None, *F]:
            expected = {s for s in F if fixture.is_legal_transition(current, s)}
            assert fixture.reachable_from(current) == expected

    def test_every_non_terminal_state_leads_somewhere(self):
        """A table where a state has no successor is a state a fixture enters
        and never leaves, which no test of a single transition would notice."""
        for state in set(F) - fixture.TERMINAL_STATES:
            assert fixture.reachable_from(state) - {state}

    @pytest.mark.parametrize(
        ("current", "target"),
        [
            (F.SCHEDULED, F.LIVE),
            (F.DELAYED, F.LIVE),
            (F.LIVE, F.SUSPENDED),
            (F.SUSPENDED, F.LIVE),
            (F.ABANDONED, F.LIVE),
            (F.LIVE, F.FINISHED),
            (F.SCHEDULED, F.CANCELLED),
        ],
    )
    def test_these_happen(self, current: F, target: F):
        assert fixture.is_legal_transition(current, target)

    @pytest.mark.parametrize(
        ("current", "target", "why"),
        [
            (F.FINISHED, F.LIVE, "reopening a finished match is a recorded decision, not a state"),
            (F.CANCELLED, F.LIVE, "no kickoff was recorded, so every derived minute is unanchored"),
            (F.LIVE, F.POSTPONED, "a kicked-off match is suspended or abandoned, never postponed"),
            (F.SUSPENDED, F.FINISHED, "an awarded result must not read as a completed match"),
            (F.ABANDONED, F.FINISHED, "same: the stoppage is what a reader needs flagged"),
            (F.ABANDONED, F.SCHEDULED, "a replay from scratch is a new fixture"),
            (F.LIVE, F.CANCELLED, "cancellation is a pre-kickoff fact"),
        ],
    )
    def test_these_do_not(self, current: F, target: F, why: str):
        assert not fixture.is_legal_transition(current, target), why

    def test_a_backfilled_season_arriving_finished_is_accepted(self):
        """Refusing it would refuse the ordinary case of not having watched."""
        fixture.validate_sequence([F.FINISHED])

    def test_reopening_is_a_record_and_never_a_flag(self):
        """A `force: bool` stays False until the first incident, and the caller
        who passes True is recorded nowhere."""
        signature = inspect.signature(fixture.assert_legal_transition)

        assert list(signature.parameters) == ["current", "target"]
        assert "force" not in inspect.getsource(fixture.assert_legal_transition)

    def test_the_ordinary_table_never_grants_a_reopening(self):
        for target, predecessors in fixture.REOPENABLE_PREDECESSORS.items():
            for predecessor in predecessors:
                assert not fixture.is_legal_transition(predecessor, target)

    def test_a_cancelled_fixture_cannot_be_reopened_into_play_by_any_authority(self):
        assert F.LIVE not in fixture.REOPENABLE_PREDECESSORS.get(F.CANCELLED, frozenset())
        assert F.CANCELLED not in fixture.REOPENABLE_PREDECESSORS[F.LIVE]


class TestThePeriodTable:
    def test_it_is_total_and_ordinally_ordered(self):
        assert set(period.LEGAL_PREDECESSORS) == set(MatchPeriod)
        assert sorted(period.PERIOD_ORDINAL.values()) == list(range(len(MatchPeriod)))

    def test_reachable_from_agrees_with_the_predicate(self):
        for current in [None, *MatchPeriod]:
            expected = {p for p in MatchPeriod if period.is_legal_transition(current, p)}
            assert period.reachable_from(current) == expected

    @pytest.mark.parametrize(
        ("current", "target", "why"),
        [
            (
                MatchPeriod.FIRST_HALF,
                MatchPeriod.SECOND_HALF,
                "terse feeds emit only period starts",
            ),
            (
                MatchPeriod.SECOND_HALF,
                MatchPeriod.PENALTY_SHOOTOUT,
                "the Community Shield skips extra time",
            ),
            (
                MatchPeriod.EXTRA_TIME_SECOND_HALF,
                MatchPeriod.PENALTY_SHOOTOUT,
                "the ordinary route",
            ),
            (MatchPeriod.SECOND_HALF, MatchPeriod.BEFORE_EXTRA_TIME, "the break before extra time"),
        ],
    )
    def test_these_happen(self, current: MatchPeriod, target: MatchPeriod, why: str):
        assert period.is_legal_transition(current, target), why

    @pytest.mark.parametrize(
        ("current", "target", "why"),
        [
            (MatchPeriod.FIRST_HALF, MatchPeriod.PENALTY_SHOOTOUT, "impossible in any competition"),
            (
                MatchPeriod.EXTRA_TIME_FIRST_HALF,
                MatchPeriod.PENALTY_SHOOTOUT,
                "a shootout stamped at the wrong period",
            ),
            (
                MatchPeriod.SECOND_HALF,
                MatchPeriod.FIRST_HALF,
                "the football clock does not run backwards",
            ),
            (MatchPeriod.FULL_TIME, MatchPeriod.SECOND_HALF, "nothing follows full time"),
        ],
    )
    def test_these_do_not(self, current: MatchPeriod, target: MatchPeriod, why: str):
        assert not period.is_legal_transition(current, target), why

    def test_a_terse_stream_validates_and_a_backwards_one_does_not(self):
        period.validate_sequence(
            [MatchPeriod.FIRST_HALF, MatchPeriod.SECOND_HALF, MatchPeriod.FULL_TIME]
        )

        with pytest.raises(IllegalTransitionError):
            period.validate_sequence([MatchPeriod.SECOND_HALF, MatchPeriod.FIRST_HALF])

    def test_a_repeated_period_start_is_a_duplicate_rather_than_a_defect(self):
        period.validate_sequence([MatchPeriod.FIRST_HALF, MatchPeriod.FIRST_HALF])


class TestTheCrossTableInvariantIsNotWiredIntoTheGuard:
    def test_a_finished_fixture_cannot_be_at_the_second_half(self):
        """It would publish a final score for a match still being played."""
        with pytest.raises(IllegalTransitionError):
            fixture.assert_consistent(F.FINISHED, MatchPeriod.SECOND_HALF)

    def test_a_scheduled_fixture_has_no_period_at_all(self):
        fixture.assert_consistent(F.SCHEDULED, None)

        with pytest.raises(IllegalTransitionError):
            fixture.assert_consistent(F.SCHEDULED, MatchPeriod.FIRST_HALF)

    def test_the_transition_guard_does_not_call_it(self):
        """The two facts arrive from different feeds seconds apart and will be
        transiently inconsistent. Folding this into the transition guard forces
        ingestion to buffer, reorder or drop assertions — and a dropped
        assertion is the one thing this milestone exists to keep."""
        source = inspect.getsource(fixture.assert_legal_transition)

        assert "assert_consistent" not in source
        assert "PERMITTED_PERIODS" not in source


class TestNothingHereDecidesBetweenSources:
    @pytest.mark.parametrize(
        "forbidden",
        [
            "status",
            "truth_status",
            "canonical",
            "is_canonical",
            "preferred",
            "preferred_provider",
            "provider_priority",
            "priority",
            "score",
            "home_score",
            "away_score",
            "home_goals",
            "away_goals",
            "confidence",
            "corrected_at",
        ],
    )
    def test_no_match_model_carries(self, forbidden: str):
        """Each of these would decide something this increment must not decide.
        Score is derived (M6.5-D); a priority is last-write-wins with extra
        steps; a `corrected_at` is an in-place edit wearing a timestamp."""
        offenders = [
            f"{owner}.{forbidden}"
            for _, owner, _ in ALL_ANNOTATIONS
            for source_line in [None]
            if False
        ]
        # Field names, read from the models themselves rather than the AST.
        for name in dir(models):
            attribute = getattr(models, name)
            fields = getattr(attribute, "model_fields", None)
            if isinstance(fields, dict) and forbidden in fields:
                offenders.append(f"{name}.{forbidden}")

        assert offenders == []

    def test_the_models_that_should_be_scanned_were_found(self):
        """Positive control. The check above passes on an empty module."""
        scanned = {
            name
            for name in dir(models)
            if isinstance(getattr(getattr(models, name), "model_fields", None), dict)
        }

        assert {"Fixture", "MatchTeam", "MatchObservation", "Competition"} <= scanned
        assert "supersedes" in models.Fixture.model_fields
        assert "kick_index" in models.MatchObservation.model_fields

    def test_truth_status_is_not_named_anywhere_in_the_match_package(self):
        """A second truth model is what ADR-0022 refuses. Bound to the
        vocabulary rather than to one class, so a future model inherits it."""
        named = [
            path.name
            for path in sorted(PACKAGE.rglob("*.py"))
            if "TruthStatus" in executable(path.read_text(encoding="utf-8"))
        ]

        assert named == []
        # Positive control: the prose that explains the absence is still there,
        # so this is not passing because the file was emptied.
        assert "TruthStatus" in (PACKAGE / "models.py").read_text(encoding="utf-8")

    def test_no_model_references_a_football_entity_directly(self):
        """An `EntityId` here would make an entity merge correctable only by one
        append per fixture — an O(fixtures) correction nobody runs, after which
        the wrong club stays attached permanently."""
        offenders = [
            f"{owner}: {text}"
            for _, owner, text in ALL_ANNOTATIONS
            if "EntityId" in text or "entity_id" in text
        ]

        assert offenders == []
        # Positive control: the sweep does see the mention references.
        assert any("MentionId" in text for _, _, text in ALL_ANNOTATIONS)

    def test_provenance_is_required_on_every_assertion(self):
        """An optional provenance field makes fabrication a one-line backfill."""
        for name in ("Competition", "Season", "Venue", "MatchTeam", "Fixture", "MatchObservation"):
            model = getattr(models, name)
            for field in ("source_id", "evidence_id", "published_at", "ingested_at"):
                assert model.model_fields[field].is_required(), f"{name}.{field}"


class TestTheIdentityNamespacesStayApart:
    def test_every_match_identifier_mints_a_distinct_prefix(self):
        minted = {
            ids.new_competition_id(),
            ids.new_season_id(),
            ids.new_venue_id(),
            ids.new_match_team_id(),
            ids.new_fixture_id(),
            ids.new_match_observation_id(),
        }
        prefixes = {value.split("_")[0] for value in minted}

        assert len(prefixes) == 6

    def test_no_prefix_collides_with_an_existing_namespace(self):
        """A shared prefix makes two namespaces indistinguishable in a log, a
        URL and a support conversation, which is where the confusion actually
        happens."""
        from nqfin.domain import ids as domain_ids

        existing = {
            domain_ids.new_source_id().split("_")[0],
            domain_ids.new_evidence_id().split("_")[0],
            domain_ids.new_claim_id().split("_")[0],
            domain_ids.new_event_id().split("_")[0],
            domain_ids.new_stub_id().split("_")[0],
            "ent",
        }
        mine = {
            ids.new_competition_id().split("_")[0],
            ids.new_season_id().split("_")[0],
            ids.new_venue_id().split("_")[0],
            ids.new_match_team_id().split("_")[0],
            ids.new_fixture_id().split("_")[0],
            ids.new_match_observation_id().split("_")[0],
        }

        assert existing & mine == set()

    def test_no_conversion_function_between_namespaces_exists(self):
        """One convenient conversion is how `ActorId` came to mean three
        things."""
        source = (PACKAGE / "ids.py").read_text(encoding="utf-8")

        for smell in ("def to_entity", "def from_entity", "def as_entity", "EntityId"):
            assert smell not in source


class TestAnObservationCannotAssertWhatItIsNotAbout:
    def test_a_state_change_must_say_which_state(self):
        with pytest.raises(ValidationError):
            _observation(kind=ObservationKind.FIXTURE_STATE_CHANGE, fixture_state=None)

    def test_a_goal_may_not_carry_a_fixture_state(self):
        """Otherwise a goal event silently moves the fixture's state, and the
        two facts stop being separately attributable to their sources."""
        with pytest.raises(ValidationError):
            _observation(kind=ObservationKind.GOAL, fixture_state=F.FINISHED)

    def test_an_observation_with_no_reading_says_so_rather_than_guessing(self):
        """None means the source did not say. It is never filled from
        publication or ingestion time."""
        assert _observation(kind=ObservationKind.GOAL).reading is None


def _observation(**overrides: object) -> models.MatchObservation:
    from datetime import UTC, datetime

    from nqfin.domain.ids import EvidenceId, SourceId

    when = datetime(2026, 8, 5, 14, 0, tzinfo=UTC)
    payload: dict[str, object] = {
        "id": ids.new_match_observation_id(),
        "fixture_id": ids.new_fixture_id(),
        "kind": ObservationKind.GOAL,
        "source_id": SourceId("src_probe"),
        "evidence_id": EvidenceId("evd_probe"),
        "published_at": when,
        "ingested_at": when,
        "provider_event_ref": "probe:ev:1",
    }
    payload.update(overrides)
    return models.MatchObservation(**payload)  # type: ignore[arg-type]


class TestAChainCannotBeOpenedTwice:
    """A ref-less observation could open one chain twice.

    The opening index was predicated on `provider_event_ref IS NOT NULL`, and
    SQL treats NULLs as distinct — so two openings for one
    (fixture, source, kind) with no feed key were both accepted and the chain
    acquired two derived heads. "What did this source last say" then had two
    answers, and picking between them is the reconciliation M6.5-D exists to
    argue about, arrived at by accident.

    Excluding the shape from the index made it unreachable, not impossible. It
    was unreachable only because the one production writer happens to require a
    key — a property of today's caller rather than of the model.
    """

    def test_an_observation_without_a_provider_reference_cannot_be_built(self):
        with pytest.raises(ValidationError):
            _observation(provider_event_ref=None)

    def test_an_empty_reference_is_refused_too(self):
        """An empty string satisfies `str` and defeats the index just as well:
        two openings both keyed on "" collide only if the column rejects it."""
        with pytest.raises(ValidationError):
            _observation(provider_event_ref="")

    def test_a_real_reference_is_accepted(self):
        """Positive control. Without it the two checks above pass on a model
        that refuses every observation."""
        assert _observation(provider_event_ref="alpha:ev:1").provider_event_ref == "alpha:ev:1"

    def test_the_opening_index_no_longer_excludes_null_rows(self):
        """The predicate that was covering for the nullable column is gone. If
        it came back while the column were nullable again, the original defect
        would return with the index still looking correct."""
        from nqfin.persistence.tables import match_observations_table

        index = next(
            i for i in match_observations_table.indexes if i.name == "uq_match_observations_opening"
        )
        predicate = str(index.dialect_options["sqlite"]["where"])
        column = match_observations_table.c.provider_event_ref

        assert "provider_event_ref" not in predicate
        assert column.nullable is False

"""Head derivation and per-lineage reconstruction, without a database.

The functions under test are what "in force" means in this domain, so the
failures they have to prevent are semantic rather than mechanical:

* a fork silently answering "what did this source last say" twice;
* a chain that walks short because a link is missing, reading as a record that
  was never corrected;
* one provider's account merged with another's, which is reconciliation;
* an illegal fixture-state sequence disappearing instead of surfacing.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest

from nqfin.domain.ids import EvidenceId, SourceId
from nqfin.match.clocks import ClockReading, IngestedAt, PublishedAt
from nqfin.match.fixture import FixtureState
from nqfin.match.ids import FixtureId, new_fixture_id, new_match_observation_id
from nqfin.match.lineage import (
    CLOCK_HEAD_POLICY,
    Lifecycle,
    LineageError,
    LineageFinding,
    chain,
    clock_heads,
    forks,
    heads,
    lifecycles,
    lineage_findings,
    trusted_heads,
)
from nqfin.match.models import MatchObservation, ObservationKind
from nqfin.match.period import Period
from nqfin.persistence.match_store import (
    MatchLineageError,
    MatchPersistenceError,
    check_chains,
)

NOW = datetime(2026, 8, 6, 19, 0, tzinfo=UTC)


@dataclass(frozen=True)
class Rev:
    """The smallest thing the head rules apply to."""

    id: str
    supersedes: str | None = None


class TestHeads:
    def test_the_head_is_the_revision_nothing_replaces(self):
        records = [Rev("a"), Rev("b", "a"), Rev("c", "b")]

        assert [r.id for r in heads(records)] == ["c"]

    def test_independent_chains_each_keep_their_own_head(self):
        """One head per chain, not one head per collection. Collapsing two
        chains to one answer is exactly the choice this increment must not
        make."""
        records = [Rev("a"), Rev("b", "a"), Rev("x"), Rev("y", "x")]

        assert {r.id for r in heads(records)} == {"b", "y"}

    def test_input_order_is_preserved(self):
        """A caller that sorted deterministically gets its order back, and no
        function here reorders by time — a head is a structural fact, and a
        time-sorted result would invite a reader to believe it means recency."""
        records = [Rev("z"), Rev("m"), Rev("a")]

        assert [r.id for r in heads(records)] == ["z", "m", "a"]

    def test_nothing_in_nothing_out(self):
        assert heads([]) == ()


class TestForks:
    def test_two_successors_to_one_revision_are_reported(self):
        branching = forks([Rev("a"), Rev("b", "a"), Rev("c", "a")])

        assert branching == {"a": ("b", "c")}

    def test_a_well_formed_chain_reports_nothing(self):
        assert forks([Rev("a"), Rev("b", "a"), Rev("c", "b")]) == {}


class TestTheLoadTimeGuard:
    """`check_chains` exercised against forged records, which is the only way
    it can be exercised at all.

    The schema makes both failures impossible to write through it: a unique
    constraint on `supersedes` refuses a fork, and a composite foreign key
    refuses a dangling predecessor. That is exactly why the guard has to be
    callable without a database — a check reachable only through a schema which
    makes its failure unreachable is a check nothing ever proves, and it rots
    silently until the day an import arrives with the constraints disabled.
    """

    def test_a_fork_is_refused_with_both_successors_named(self):
        with pytest.raises(MatchLineageError) as raised:
            check_chains("observation", (Rev("a"), Rev("b", "a"), Rev("c", "a")))

        assert raised.value.code is LineageFinding.FORK
        assert "b, c" in str(raised.value)

    def test_a_dangling_predecessor_is_refused(self):
        with pytest.raises(MatchLineageError) as raised:
            check_chains("observation", (Rev("b", "a"),))

        assert raised.value.code is LineageFinding.DANGLING_PREDECESSOR

    def test_a_well_formed_set_passes(self):
        check_chains("observation", (Rev("a"), Rev("b", "a")))

    def test_the_code_is_asserted_rather_than_the_wording(self):
        """Why every assertion here reads `.code` and not the message.

        These conditions were previously distinguishable only by prose, so a
        caller wanting to treat a forged import differently from a genuine
        fork had to match on English — and the first improvement to the
        wording would have broken it silently. The message stays useful for a
        human; it is not the contract."""
        with pytest.raises(MatchLineageError) as raised:
            check_chains("observation", (Rev("a"), Rev("b", "a"), Rev("c", "a")))

        assert raised.value.code.value == "MATCH_LINEAGE_FORK"
        assert raised.value.records == ("a", "b", "c")
        assert isinstance(raised.value, MatchPersistenceError), (
            "must stay catchable by existing callers"
        )


class TestChain:
    def test_it_returns_the_history_oldest_first(self):
        records = [Rev("c", "b"), Rev("a"), Rev("b", "a")]

        assert [r.id for r in chain(records, "c")] == ["a", "b", "c"]

    def test_a_missing_link_raises_rather_than_truncating(self):
        """A silently short chain reads as a record with no correction history,
        which is the opposite of what a missing link means."""
        with pytest.raises(LineageError, match="not among the records"):
            chain([Rev("c", "b")], "c")

    def test_an_unknown_head_raises(self):
        with pytest.raises(LineageError, match="not among the records"):
            chain([Rev("a")], "b")

    def test_a_cycle_raises_rather_than_looping_forever(self):
        with pytest.raises(LineageError, match="cyclic"):
            chain([Rev("a", "b"), Rev("b", "a")], "a")


# ---------------------------------------------------------------------------


def _observation(
    fixture_id: FixtureId,
    provider: str,
    minute: int,
    **overrides: object,
) -> MatchObservation:
    payload: dict[str, object] = {
        "id": new_match_observation_id(),
        "fixture_id": fixture_id,
        "kind": ObservationKind.GOAL,
        "source_id": SourceId(f"src_{provider}"),
        "evidence_id": EvidenceId(f"evd_{provider}_{minute}"),
        "published_at": PublishedAt(NOW + timedelta(minutes=minute)),
        "ingested_at": IngestedAt(NOW + timedelta(minutes=minute, seconds=5)),
    }
    payload.update(overrides)
    payload.setdefault("provider_event_ref", f"{provider}:auto:{payload['id']}")
    return MatchObservation(**payload)  # type: ignore[arg-type]


def _state(
    fixture_id: FixtureId, provider: str, minute: int, state: FixtureState, **overrides: object
) -> MatchObservation:
    return _observation(
        fixture_id,
        provider,
        minute,
        kind=ObservationKind.FIXTURE_STATE_CHANGE,
        fixture_state=state,
        **overrides,
    )


class TestLifecycles:
    def test_one_lifecycle_per_provider_and_never_merged(self):
        """Two providers disagreeing about whether a match has kicked off
        produce two complete accounts, neither preferred. Merging them would be
        reconciliation, and reconciliation is M6.5-D."""
        fixture = new_fixture_id()
        built = lifecycles(
            [
                _state(fixture, "alpha", 1, FixtureState.LIVE),
                _state(fixture, "beta", 1, FixtureState.DELAYED),
            ]
        )

        assert {lc.source_id: lc.current for lc in built} == {
            "src_alpha": FixtureState.LIVE,
            "src_beta": FixtureState.DELAYED,
        }

    def test_entries_are_ordered_by_when_the_source_published_them(self):
        """Publication time is the only clock that answers "who said what
        first". Ingestion time would reorder a provider's account according to
        our own outage."""
        fixture = new_fixture_id()
        late = _state(fixture, "alpha", 9, FixtureState.FINISHED)
        early = _state(fixture, "alpha", 1, FixtureState.LIVE)

        (lifecycle,) = lifecycles([late, early])

        assert [o.id for o in lifecycle.entries] == [early.id, late.id]
        assert lifecycle.current is FixtureState.FINISHED

    def test_superseded_revisions_are_not_part_of_the_lifecycle(self):
        fixture = new_fixture_id()
        original = _state(fixture, "alpha", 1, FixtureState.SUSPENDED)
        correction = _state(fixture, "alpha", 2, FixtureState.ABANDONED, supersedes=original.id)

        (lifecycle,) = lifecycles([original, correction])

        assert [o.id for o in lifecycle.entries] == [correction.id]
        assert lifecycle.current is FixtureState.ABANDONED

    def test_an_illegal_transition_becomes_a_finding_and_the_entry_stays(self):
        """The assertion is kept because dropping it loses a provider's account
        permanently; the illegality is reported because a mis-stamped feed is
        the thing worth catching."""
        fixture = new_fixture_id()
        built = lifecycles(
            [
                _state(fixture, "alpha", 1, FixtureState.LIVE),
                _state(fixture, "alpha", 2, FixtureState.POSTPONED),
            ]
        )

        (lifecycle,) = built

        assert len(lifecycle.entries) == 2
        assert len(lifecycle.findings) == 1
        assert lifecycle.findings[0].to_state is FixtureState.POSTPONED

    def test_a_backfilled_season_arriving_finished_produces_no_finding(self):
        """Refusing it would refuse the ordinary case of not having watched."""
        fixture = new_fixture_id()

        (lifecycle,) = lifecycles([_state(fixture, "alpha", 1, FixtureState.FINISHED)])

        assert lifecycle.findings == ()

    def test_a_lifecycle_with_no_entries_says_nothing_rather_than_guessing(self):
        """`lifecycles` never builds one, but the type is constructible and a
        caller filtering entries could reach it. `None` is the honest answer:
        a source that asserted no state has not said the fixture is scheduled."""
        empty = Lifecycle(
            fixture_id=new_fixture_id(), source_id=SourceId("src_alpha"), entries=(), findings=()
        )

        assert empty.current is None

    def test_observations_that_are_not_state_changes_are_ignored(self):
        fixture = new_fixture_id()

        assert lifecycles([_observation(fixture, "alpha", 1)]) == ()


class TestClockHeads:
    def test_a_backward_correction_is_the_head(self):
        """A policy taking the largest reading would keep 63:00 after the
        provider restamped the incident to 61:00, and the wrong minute is the
        one that gets published."""
        fixture = new_fixture_id()
        first = _observation(
            fixture,
            "alpha",
            1,
            kind=ObservationKind.CLOCK_STOPPED,
            reading=ClockReading(period=Period.SECOND_HALF, elapsed_seconds=3780),
        )
        corrected = _observation(
            fixture,
            "alpha",
            2,
            kind=ObservationKind.CLOCK_STOPPED,
            reading=ClockReading(period=Period.SECOND_HALF, elapsed_seconds=3660),
            supersedes=first.id,
        )

        (head,) = clock_heads([first, corrected])

        assert head.observation.id == corrected.id
        assert head.revisions == 2
        assert head.policy == CLOCK_HEAD_POLICY

    def test_two_providers_produce_two_heads_rather_than_a_decision(self):
        fixture = new_fixture_id()
        readings = [
            _observation(
                fixture,
                provider,
                1,
                kind=ObservationKind.PERIOD_START,
                reading=ClockReading(period=Period.SECOND_HALF, elapsed_seconds=2700),
            )
            for provider in ("alpha", "beta")
        ]

        assert len({h.source_id for h in clock_heads(readings)}) == 2

    def test_a_goal_is_not_a_clock_assertion(self):
        """The clock-bearing kinds are the ones that say where the referee's
        watch was. A goal carries a reading, but what it asserts is the goal —
        treating it as a clock head would let a scoring event move the clock."""
        fixture = new_fixture_id()
        goal = _observation(
            fixture,
            "alpha",
            1,
            reading=ClockReading(period=Period.SECOND_HALF, elapsed_seconds=3734),
        )

        assert clock_heads([goal]) == ()


class TestReconstructionRefusesACorruptedChain:
    """`check_chains` re-derives the storage guarantees on the way out.

    It re-derived two of them and not the third. A successor must share its
    predecessor's fixture, source and kind; without that check a cross-provider
    supersession loaded clean, the superseded provider's chain acquired no head
    at all, and "what did source A last say" answered nothing while nothing
    reported a problem. That is reconciliation performed by an INSERT — the
    decision ADR-0022 places in M6.5-D — arrived at silently during a restart.

    Forged records rather than forged rows, because the guard takes records
    precisely so it can be exercised without a schema that makes its failure
    impossible.
    """

    def test_a_cross_source_supersession_is_refused(self):
        records = (
            _record("a1", source_id="src_alpha"),
            _record("b1", source_id="src_beta", supersedes="a1"),
        )

        with pytest.raises(MatchLineageError) as raised:
            check_chains("observation", records)

        assert raised.value.code is LineageFinding.CROSS_LINEAGE_SUCCESSION

    def test_a_cross_fixture_supersession_is_refused(self):
        records = (
            _record("a1", fixture_id="fx1"),
            _record("b1", fixture_id="fx2", supersedes="a1"),
        )

        with pytest.raises(MatchLineageError) as raised:
            check_chains("observation", records)

        assert raised.value.code is LineageFinding.CROSS_LINEAGE_SUCCESSION

    def test_a_cross_kind_supersession_is_refused(self):
        """A fixture-state revision must not supersede a period observation:
        the two answer different questions and have different heads."""
        records = (
            _record("a1", kind="period_start"),
            _record("b1", kind="fixture_state_change", supersedes="a1"),
        )

        with pytest.raises(MatchLineageError) as raised:
            check_chains("observation", records)

        assert raised.value.code is LineageFinding.CROSS_LINEAGE_SUCCESSION

    def test_a_chain_within_one_lineage_still_loads(self):
        """Otherwise the checks above would pass on a build that refused every
        supersession, which is not a containment rule."""
        check_chains(
            "observation",
            (
                _record("a1"),
                _record("a2", supersedes="a1"),
                _record("a3", supersedes="a2"),
            ),
        )

    def test_a_cycle_is_refused_rather_than_walked(self):
        """A looping chain has no head, and a reader walking it does not
        terminate — a hang rather than an error."""
        records = (_record("a1", supersedes="a2"), _record("a2", supersedes="a1"))

        with pytest.raises(MatchLineageError) as raised:
            check_chains("observation", records)

        assert raised.value.code is LineageFinding.CYCLE

    def test_a_record_type_without_a_fixture_or_kind_is_still_checked_on_source(self):
        """A competition has no fixture and no kind. The containment rule
        applies to whichever keys the record carries, so it must not become a
        no-op for the simpler types."""
        records = (
            SimpleNamespace(id="c1", source_id="src_alpha", supersedes=None),
            SimpleNamespace(id="c2", source_id="src_beta", supersedes="c1"),
        )

        with pytest.raises(MatchLineageError) as raised:
            check_chains("competition", records)

        assert raised.value.code is LineageFinding.CROSS_LINEAGE_SUCCESSION


def _record(
    identifier: str,
    *,
    fixture_id: str = "fx1",
    source_id: str = "src_alpha",
    kind: str = "fixture_state_change",
    supersedes: str | None = None,
) -> SimpleNamespace:
    return SimpleNamespace(
        id=identifier,
        fixture_id=fixture_id,
        source_id=source_id,
        kind=kind,
        supersedes=supersedes,
    )


class TestNamedLineageFindings:
    """The invariant, stated as four reproductions and two controls.

        valid lineage    -> exactly one trusted head
        invalid lineage  -> a named finding, and no trusted head
        never            -> a chain that quietly disappears

    The third line is the one that motivated this. Before the codes existed, a
    cross-lineage edge or a cycle produced *zero* heads: `heads()` returns
    every record nothing supersedes, and in a cycle everything is superseded.
    A reader asking "what did this provider last say" got nothing back and no
    reason — a silent disappearance that looks exactly like a provider who has
    said nothing yet.
    """

    def _codes(self, records) -> list[str]:
        return [issue.code.value for issue in lineage_findings(records)]

    # ---- one reproduction per named condition ---------------------------

    def test_fork(self):
        records = (Rev("a1"), Rev("a2", "a1"), Rev("a3", "a1"))

        assert self._codes(records) == ["MATCH_LINEAGE_FORK"]
        assert trusted_heads(records) == ()

    def test_dangling_predecessor(self):
        records = (Rev("a2", "a1"),)

        assert self._codes(records) == ["MATCH_LINEAGE_DANGLING_PREDECESSOR"]
        assert trusted_heads(records) == ()

    def test_cross_lineage_succession(self):
        records = (
            _record("a1", source_id="src_alpha"),
            _record("b1", source_id="src_beta", supersedes="a1"),
        )

        assert self._codes(records) == ["MATCH_LINEAGE_CROSS_LINEAGE_SUCCESSION"]
        assert trusted_heads(records) == ()

    def test_cycle(self):
        records = (Rev("a1", "a2"), Rev("a2", "a1"))

        assert self._codes(records) == ["MATCH_LINEAGE_CYCLE"]
        assert trusted_heads(records) == ()
        assert heads(records) == (), "the silent-disappearance shape this replaces"

    # ---- the controls ---------------------------------------------------

    def test_a_valid_lineage_reports_nothing_and_yields_exactly_one_head(self):
        """The control every check above needs. Without it a `trusted_heads`
        that always returned `()` would satisfy all four."""
        records = (Rev("a1"), Rev("a2", "a1"), Rev("a3", "a2"))

        assert lineage_findings(records) == ()
        assert [r.id for r in trusted_heads(records)] == ["a3"]

    def test_two_valid_lineages_each_keep_their_head(self):
        records = (
            _record("a1", source_id="src_alpha"),
            _record("a2", source_id="src_alpha", supersedes="a1"),
            _record("b1", source_id="src_beta"),
        )

        assert lineage_findings(records) == ()
        assert {r.id for r in trusted_heads(records)} == {"a2", "b1"}

    def test_every_defect_is_reported_not_just_the_first(self):
        """A partial import produces several at once, and stopping at the
        first sends an operator round the loop once per defect."""
        records = (
            Rev("a1"),
            Rev("a2", "a1"),
            Rev("a3", "a1"),
            Rev("z2", "z1"),
        )

        assert set(self._codes(records)) == {
            "MATCH_LINEAGE_FORK",
            "MATCH_LINEAGE_DANGLING_PREDECESSOR",
        }

    def test_the_finding_names_the_records_involved(self):
        """So a caller can quarantine the affected chain rather than discard
        the whole load."""
        (issue,) = lineage_findings((Rev("a1"), Rev("a2", "a1"), Rev("a3", "a1")))

        assert issue.records == ("a1", "a2", "a3")

    def test_the_vocabulary_is_total_over_what_the_guard_can_raise(self):
        """A condition detected but not named would be a silent disappearance
        with extra steps."""
        assert {f.value for f in LineageFinding} == {
            "MATCH_LINEAGE_FORK",
            "MATCH_LINEAGE_DANGLING_PREDECESSOR",
            "MATCH_LINEAGE_CROSS_LINEAGE_SUCCESSION",
            "MATCH_LINEAGE_CYCLE",
        }

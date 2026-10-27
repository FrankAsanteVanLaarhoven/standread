"""Relationship queries: what holds, what held, and what can be checked.

The product question a journalist asks is not "what relationship exists" but
"who asserted it, what supports it, what can I verify, and what changed". These
tests are mostly about the last two.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from nqfin.domain.enums import EvidenceKind, SourceDirectness, TruthStatus
from nqfin.domain.models import Evidence, ProvenanceStub
from nqfin.entities.models import EntityKind, EntityMention
from nqfin.queries.relationships import (
    ExclusionCode,
    current_relationships,
    historical_relationships,
    relationship_explanation,
    relationships_valid_at,
)
from nqfin.queries.results import Clock
from tests.conftest import T0, attach, make_source
from tests.conftest_propositions import World

SEASON_START = datetime(2025, 7, 1, tzinfo=UTC)
SEASON_END = datetime(2026, 6, 30, tzinfo=UTC)
LATER = datetime(2027, 1, 1, tzinfo=UTC)


@pytest.fixture
def w() -> World:
    return World()


def _subject(world: World):
    return world.entity_of(world.player)


class TestIntervalBoundaries:
    def test_a_relationship_before_its_start_is_excluded(self, w):
        w.confirmed_relationship(valid_from=SEASON_START)
        result = current_relationships(
            w.build(), _subject(w), as_of=SEASON_START - timedelta(seconds=1)
        )
        assert result.rows == ()

    def test_a_relationship_at_its_start_is_included(self, w):
        """Half-open: the interval includes its own start."""
        w.confirmed_relationship(valid_from=SEASON_START)
        assert len(current_relationships(w.build(), _subject(w), as_of=SEASON_START).rows) == 1

    def test_a_relationship_at_its_end_is_excluded(self, w):
        """A contract expiring on the 30th means he was not under it on the 30th.

        The question asked when a registration deadline falls that day.
        """
        w.confirmed_relationship(valid_from=SEASON_START, valid_to=SEASON_END)
        assert current_relationships(w.build(), _subject(w), as_of=SEASON_END).rows == ()
        assert (
            len(
                current_relationships(
                    w.build(), _subject(w), as_of=SEASON_END - timedelta(seconds=1)
                ).rows
            )
            == 1
        )

    def test_an_open_ended_relationship_holds_indefinitely(self, w):
        w.confirmed_relationship(valid_from=SEASON_START)
        assert len(current_relationships(w.build(), _subject(w), as_of=LATER).rows) == 1


class TestHistoricalOverlap:
    def test_a_partial_overlap_is_returned(self, w):
        """A loan starting before the window and ending inside it is part of it.

        Returning only fully-contained intervals would silently drop the longest
        relationships, which are the ones most worth knowing about.
        """
        w.confirmed_relationship(valid_from=SEASON_START, valid_to=SEASON_END)
        result = historical_relationships(
            w.build(),
            _subject(w),
            start=SEASON_END - timedelta(days=30),
            end=SEASON_END + timedelta(days=30),
        )
        assert len(result.rows) == 1

    def test_an_interval_entirely_before_the_window_is_excluded(self, w):
        w.confirmed_relationship(valid_from=SEASON_START, valid_to=SEASON_END)
        result = historical_relationships(
            w.build(), _subject(w), start=LATER, end=LATER + timedelta(days=30)
        )
        assert result.rows == ()

    def test_an_inverted_window_is_refused_rather_than_returning_nothing(self, w):
        with pytest.raises(ValueError, match="end must be after start"):
            historical_relationships(w.build(), _subject(w), start=LATER, end=SEASON_START)

    def test_valid_at_and_current_agree_because_the_past_is_not_degraded(self, w):
        w.confirmed_relationship(valid_from=SEASON_START, valid_to=SEASON_END)
        moment = SEASON_START + timedelta(days=10)
        assert [
            e.edge_id for e in relationships_valid_at(w.build(), _subject(w), valid_at=moment).rows
        ] == [e.edge_id for e in current_relationships(w.build(), _subject(w), as_of=moment).rows]


class TestResultSemantics:
    def test_as_of_is_required_and_echoed(self, w):
        """ "Current" is meaningless without saying current when."""
        w.confirmed_relationship(valid_from=SEASON_START)
        result = current_relationships(w.build(), _subject(w), as_of=LATER)
        assert result.as_of == LATER
        assert "as of" in " ".join(result.summary())

    def test_the_clock_is_the_world_clock(self, w):
        """Ordering a career by when we read about it would be the wrong answer."""
        w.confirmed_relationship(valid_from=SEASON_START)
        assert current_relationships(w.build(), _subject(w), as_of=LATER).page.ordered_by is (
            Clock.EVENT
        )

    def test_coverage_declares_what_is_not_included(self, w):
        w.confirmed_relationship(valid_from=SEASON_START)
        described = " ".join(
            current_relationships(w.build(), _subject(w), as_of=LATER).coverage.describe()
        )
        assert "no structured proposition" in described
        assert "legacy subject_actor_ids" in described

    def test_the_edge_id_is_stable_across_rebuilds(self, w):
        """Row identity is build metadata; an addressable id cannot be."""
        w.confirmed_relationship(valid_from=SEASON_START)
        first = w.build().edges[0].edge_id
        second = w.build(now=T0 + timedelta(days=200)).edges[0].edge_id
        assert first == second


class TestExplanation:
    def _explain(self, w: World, **kwargs: object):
        build = w.build()
        return relationship_explanation(
            build,
            w.graph,
            w.registry.resolution_summaries(),
            build.edges[0].edge_id,
            **kwargs,  # type: ignore[arg-type]
        )

    def test_every_returned_edge_has_a_complete_explanation(self, w):
        w.confirmed_relationship(valid_from=SEASON_START)
        found = self._explain(w)
        assert found is not None
        assert found.claim_revision_in_force in found.justifying_claim_ids
        assert found.proposition is not None
        assert found.subject_resolution is not None
        assert found.object_resolution is not None
        assert found.confidence_components
        assert found.explanation.steps

    def test_it_names_the_resolution_that_produced_each_endpoint(self, w):
        w.confirmed_relationship(valid_from=SEASON_START)
        found = self._explain(w)
        assert found is not None
        assert found.subject_resolution.mention_id == w.player
        assert found.subject_resolution.entity_id is not None
        assert found.subject_resolution.resolution_id is not None

    def test_a_re_adjudicated_mention_shows_the_resolution_in_force(self, w):
        """The edge follows the current decision, and says which one it is."""
        w.confirmed_relationship(valid_from=SEASON_START)
        other = w.registry.resolve(
            EntityMention(name="A different player", kind=EntityKind.PLAYER, observed_at=T0), T0
        )
        w.registry.re_resolve(
            w.player, other.entity_id, T0 + timedelta(days=2), actor_id="editor:jane"
        )
        build = w.build()
        found = relationship_explanation(
            build, w.graph, w.registry.resolution_summaries(), build.edges[0].edge_id
        )
        assert found is not None
        assert found.subject_resolution.entity_id == other.entity_id
        assert found.subject_resolution.resolved_by == "editor:jane"

    def test_a_superseded_claim_names_the_current_revision(self, w):
        from nqfin.domain.models import Claim

        claim_id = w.confirmed_relationship(valid_from=SEASON_START)
        successor = Claim(
            statement="corrected",
            status=TruthStatus.CONFIRMED_FACT,
            proposition=w.proposition(valid_from=SEASON_START),
            created_at=T0 + timedelta(days=2),
        )
        w.graph.supersede(claim_id, successor, T0 + timedelta(days=2))
        found = self._explain(w)
        assert found is not None
        assert found.claim_revision_in_force == successor.id
        assert w.graph.claim(claim_id).proposition is not None

    def test_an_unknown_edge_id_returns_nothing_rather_than_guessing(self, w):
        w.confirmed_relationship(valid_from=SEASON_START)
        build = w.build()
        assert (
            relationship_explanation(
                build, w.graph, w.registry.resolution_summaries(), "rel_nonexistent"
            )
            is None
        )


class TestVerifiableVersusStructuralLineages:
    def _stub_backed_claim(self, w: World) -> None:
        """A confirmed claim whose only support cites an unreachable source."""
        stub = w.graph.add_stub(
            ProvenanceStub(external_reference="https://paywalled.example", first_observed_at=T0)
        )
        outlet = w.graph.add_source(
            make_source("Citing outlet", directness=SourceDirectness.AGGREGATOR)
        )
        citing = w.graph.add_evidence(
            Evidence(
                kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT,
                source_id=outlet.id,
                summary="cites something unreachable",
                cites_stubs=(stub.id,),
                obtained_at=T0,
                created_at=T0,
            )
        )
        claim = w.claim(
            "via an unreachable source", proposition=w.proposition(valid_from=SEASON_START)
        )
        attach(w.graph, claim, citing)
        w.graph.transition_claim(claim.id, TruthStatus.CONFIRMED_FACT, T0 + timedelta(hours=2))

    def test_an_edge_can_have_origins_and_no_checkable_ones(self, w):
        """Two reported origins, zero independently checkable, both shown.

        A single "independent origins" number would present this as
        corroboration.
        """
        self._stub_backed_claim(w)
        build = w.build()
        found = relationship_explanation(
            build, w.graph, w.registry.resolution_summaries(), build.edges[0].edge_id
        )
        assert found is not None
        assert found.independent_lineages >= 1
        assert found.verifiable_independent_lineages == 0
        assert not found.has_verifiable_support

    def test_the_absence_of_checkable_support_is_flagged_as_an_exclusion(self, w):
        self._stub_backed_claim(w)
        build = w.build()
        found = relationship_explanation(
            build, w.graph, w.registry.resolution_summaries(), build.edges[0].edge_id
        )
        assert found is not None
        assert ExclusionCode.UNVERIFIABLE_ONLY_SUPPORT in {e.code for e in found.exclusions}
        assert any("cannot reach" in step.detail for step in found.explanation.steps)

    def test_an_ordinary_edge_has_checkable_support(self, w):
        w.confirmed_relationship(valid_from=SEASON_START)
        build = w.build()
        found = relationship_explanation(
            build, w.graph, w.registry.resolution_summaries(), build.edges[0].edge_id
        )
        assert found is not None
        assert found.verifiable_independent_lineages >= 1
        assert found.has_verifiable_support


class TestExclusions:
    def _explain_first(self, w: World):
        build = w.build()
        return relationship_explanation(
            build, w.graph, w.registry.resolution_summaries(), build.edges[0].edge_id
        )

    def test_a_disputed_claim_is_reported_with_its_code(self, w):
        w.confirmed_relationship(valid_from=SEASON_START)
        w.dispute(w.claim("contested", proposition=w.proposition(valid_from=SEASON_END)))
        found = self._explain_first(w)
        assert found is not None
        assert ExclusionCode.CLAIM_DISPUTED in {e.code for e in found.exclusions}

    def test_an_unconfirmed_claim_is_reported_with_its_code(self, w):
        w.confirmed_relationship(valid_from=SEASON_START)
        w.claim("not yet confirmed", proposition=w.proposition(valid_from=SEASON_END))
        found = self._explain_first(w)
        assert found is not None
        assert ExclusionCode.CLAIM_NOT_CONFIRMED in {e.code for e in found.exclusions}

    def test_an_unresolved_endpoint_is_reported_with_its_code(self, w):
        w.confirmed_relationship(valid_from=SEASON_START)
        stranger = w.mention("Unknown Club", EntityKind.CLUB, resolve=False)
        w.confirm(w.claim("unresolved", proposition=w.proposition(object_mention_id=stranger)))
        found = self._explain_first(w)
        assert found is not None
        assert ExclusionCode.UNRESOLVED_OBJECT_MENTION in {e.code for e in found.exclusions}

    def test_exclusion_codes_are_a_stable_vocabulary(self):
        """Stable, and every member reachable.

        ``withdrawn_resolution`` was removed in the history increment: nothing
        withdraws a resolution, so no path could emit it, and a code a terminal
        never sees reads as a condition that does not happen rather than one
        that cannot be represented. Reachability is swept in
        ``test_query_history.py``.
        """
        assert {c.value for c in ExclusionCode} == {
            "unresolved_subject_mention",
            "unresolved_object_mention",
            "claim_not_confirmed",
            "claim_disputed",
            "claim_superseded",
            "no_proposition",
            "blocked_relationship_type",
            "outside_validity_interval",
            "unverifiable_only_support",
        }


class TestPagination:
    def _spells(self, w: World, count: int) -> None:
        for index in range(count):
            club = w.mention(f"Club {index}", EntityKind.CLUB)
            w.confirm(
                w.claim(
                    f"spell {index}",
                    proposition=w.proposition(
                        object_mention_id=club,
                        valid_from=SEASON_START + timedelta(days=index * 400),
                    ),
                )
            )

    def test_pagination_loses_no_edges(self, w):
        self._spells(w, 5)
        build = w.build()
        seen: list[str] = []
        cursor = None
        for _ in range(10):
            page = current_relationships(
                build, _subject(w), as_of=LATER + timedelta(days=3650), after=cursor, limit=2
            ).page
            seen.extend(e.edge_id for e in page.rows)
            cursor = page.cursor
            if not page.has_more:
                break
        assert len(seen) == len(set(seen)) == 5

    def test_an_edge_appended_between_pages_does_not_shift_earlier_ones(self, w):
        self._spells(w, 4)
        far_future = LATER + timedelta(days=3650)
        first_page = current_relationships(w.build(), _subject(w), as_of=far_future, limit=2).page
        seen = {e.edge_id for e in first_page.rows}

        club = w.mention("Late Club", EntityKind.CLUB)
        w.confirm(
            w.claim(
                "late", proposition=w.proposition(object_mention_id=club, valid_from=SEASON_START)
            )
        )

        second = current_relationships(
            w.build(), _subject(w), as_of=far_future, after=first_page.cursor, limit=10
        ).page
        assert not seen & {e.edge_id for e in second.rows}

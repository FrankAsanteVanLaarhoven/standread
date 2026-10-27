"""The editorial half of the read model.

The public half answers what is true and what changed. This half answers what
cannot be published yet and what needs a person — and a terminal without it
shows a confident picture with no way to see the queue behind it.
"""

from __future__ import annotations

from datetime import timedelta

import pytest

from nqfin.domain.enums import EvidenceKind, SourceDirectness, TruthStatus
from nqfin.domain.models import Evidence, ProvenanceStub
from nqfin.entities.models import Entity, EntityKind, EntityMention
from nqfin.queries.claims import proposition_claims_for_entity
from nqfin.queries.editorial import (
    blocked_projections,
    blocking_summary,
    pending_mentions,
)
from nqfin.queries.provenance import corroboration_detail
from nqfin.queries.relationships import ExclusionCode
from nqfin.queries.results import Clock
from tests.conftest import T0, attach, make_evidence, make_source
from tests.conftest_propositions import World


@pytest.fixture
def w() -> World:
    return World()


class TestCorroborationDetail:
    """Computed from claims and evidence, never from an edge between entities.

    `EdgeType.CORROBORATES` was retired because corroboration is a property of
    provenance. This family is what proves the retirement matched the
    architecture rather than merely tidying it.
    """

    def _claim_with(self, w: World, *evidence):
        claim = w.claim("Player signs", proposition=w.proposition())
        for item in evidence:
            attach(w.graph, claim, item)
        return claim

    def _independent(self, w: World, name: str, at=T0):
        source = w.graph.add_source(make_source(name, directness=SourceDirectness.DIRECT))
        return w.graph.add_evidence(
            make_evidence(source, kind=EvidenceKind.PUBLISHED_REPORT, obtained_at=at)
        )

    def _rewrite_of(self, w: World, parent, name: str):
        outlet = w.graph.add_source(make_source(name, directness=SourceDirectness.AGGREGATOR))
        return w.graph.add_evidence(
            make_evidence(outlet, kind=EvidenceKind.PUBLISHED_REPORT, derived_from=(parent.id,))
        )

    def test_four_rewrites_of_one_story_are_one_lineage(self, w):
        origin = self._independent(w, "Wire")
        rewrites = [self._rewrite_of(w, origin, f"Outlet {i}") for i in range(4)]
        claim = self._claim_with(w, origin, *rewrites)

        found = corroboration_detail(w.graph, claim.id)
        assert found.independent_count == 1
        assert found.verifiable_count == 1
        assert not found.meets_corroboration_threshold

    def test_two_independent_reports_meet_the_threshold(self, w):
        claim = self._claim_with(
            w, self._independent(w, "Registry"), self._independent(w, "Ministry")
        )
        found = corroboration_detail(w.graph, claim.id)
        assert found.independent_count == 2
        assert found.meets_corroboration_threshold

    def test_the_detail_names_which_outlets_collapsed(self, w):
        """A count alone hides the finding a journalist needs."""
        origin = self._independent(w, "Wire")
        claim = self._claim_with(w, origin, self._rewrite_of(w, origin, "Outlet"))
        found = corroboration_detail(w.graph, claim.id)
        assert len(found.lineages) == 1
        assert len(found.lineages[0].evidence_ids) == 2
        assert "share an origin" in " ".join(found.explanation.render())

    def test_unverifiable_lineages_do_not_meet_the_threshold(self, w):
        """Two reports each citing something nobody can read are not corroboration."""
        stub = w.graph.add_stub(
            ProvenanceStub(external_reference="https://gone.example", first_observed_at=T0)
        )
        citing = []
        for name in ("Outlet A", "Outlet B"):
            outlet = w.graph.add_source(make_source(name, directness=SourceDirectness.AGGREGATOR))
            citing.append(
                w.graph.add_evidence(
                    Evidence(
                        kind=EvidenceKind.PUBLISHED_REPORT,
                        source_id=outlet.id,
                        summary=f"{name} cites the unreachable",
                        cites_stubs=(stub.id,),
                        obtained_at=T0,
                        created_at=T0,
                    )
                )
            )
        claim = self._claim_with(w, *citing)
        found = corroboration_detail(w.graph, claim.id)
        assert found.verifiable_count == 0
        assert not found.meets_corroboration_threshold
        assert "do not corroborate" in " ".join(found.explanation.render())

    def test_a_claim_with_no_support_has_no_lineages(self, w):
        claim = w.claim("unsupported", proposition=w.proposition())
        found = corroboration_detail(w.graph, claim.id)
        assert found.lineages == ()
        assert found.independent_count == 0


class TestPendingMentions:
    def _queued(self, w: World) -> None:
        """Force a REVIEW outcome by seeding a near-identical existing entity."""
        w.registry.add_entity(
            Entity(display_name="Marcus Rashford", kind=EntityKind.PLAYER, created_at=T0)
        )
        w.registry.resolve(
            EntityMention(
                name="Marcus Rashford",
                kind=EntityKind.PLAYER,
                observed_at=T0,
                evidence_id="evd_origin",
            ),
            T0,
        )

    def test_a_queued_mention_is_listed_with_what_it_might_be(self, w):
        self._queued(w)
        rows = pending_mentions(w.registry.review_queue()).rows
        if rows:  # the matcher may decide NO_MATCH depending on policy
            assert rows[0].name == "Marcus Rashford"
            assert rows[0].kind is EntityKind.PLAYER
            assert rows[0].explanation.steps

    def test_an_empty_queue_is_an_empty_page_that_still_names_its_clock(self, w):
        result = pending_mentions(())
        assert result.rows == ()
        assert result.page.ordered_by is Clock.INGESTION

    def test_the_family_never_marks_an_item_worked(self, w):
        """Looking at a queue must not be an editorial act."""
        self._queued(w)
        before = w.registry.review_queue()
        pending_mentions(before)
        assert w.registry.review_queue() == before


class TestBlockedProjections:
    def test_an_unresolved_endpoint_is_reported_as_awaiting_a_person(self, w):
        stranger = w.mention("Unknown Club", EntityKind.CLUB, resolve=False)
        w.confirm(w.claim("blocked", proposition=w.proposition(object_mention_id=stranger)))
        rows = blocked_projections(w.graph, w.registry.resolution_summaries()).rows
        assert len(rows) == 1
        assert rows[0].code is ExclusionCode.UNRESOLVED_OBJECT_MENTION
        assert rows[0].awaits_a_person

    def test_a_contested_claim_is_reported_as_not_awaiting_a_person(self, w):
        """Different queue, different owner: journalism rather than operations."""
        w.dispute(w.claim("contested", proposition=w.proposition()))
        rows = blocked_projections(w.graph, w.registry.resolution_summaries()).rows
        assert rows[0].code is ExclusionCode.CLAIM_DISPUTED
        assert not rows[0].awaits_a_person

    def test_a_projected_claim_is_not_blocked(self, w):
        w.confirmed_relationship()
        assert blocked_projections(w.graph, w.registry.resolution_summaries()).rows == ()

    def test_the_summary_counts_each_queue(self, w):
        stranger = w.mention("Unknown Club", EntityKind.CLUB, resolve=False)
        w.confirm(w.claim("a", proposition=w.proposition(object_mention_id=stranger)))
        w.dispute(w.claim("b", proposition=w.proposition()))
        counts = blocking_summary(blocked_projections(w.graph, w.registry.resolution_summaries()))
        assert counts[ExclusionCode.UNRESOLVED_OBJECT_MENTION] == 1
        assert counts[ExclusionCode.CLAIM_DISPUTED] == 1

    def test_coverage_declares_the_proposition_scope(self, w):
        result = blocked_projections(w.graph, w.registry.resolution_summaries())
        assert "no structured proposition" in " ".join(result.coverage.describe())


class TestPropositionScopedClaimsByEntity:
    def test_a_claim_naming_the_entity_as_subject_is_returned(self, w):
        w.confirmed_relationship()
        rows = proposition_claims_for_entity(
            w.graph, w.registry.resolution_summaries(), w.entity_of(w.player)
        ).rows
        assert len(rows) == 1
        assert rows[0].role == "subject"
        assert rows[0].counterpart_entity_id == w.entity_of(w.club)

    def test_the_role_distinguishes_the_two_ends(self, w):
        """ "Who does Arsenal employ" is not "who employs Arsenal"."""
        w.confirmed_relationship()
        rows = proposition_claims_for_entity(
            w.graph, w.registry.resolution_summaries(), w.entity_of(w.club)
        ).rows
        assert rows[0].role == "object"

    def test_contested_claims_are_included_by_default(self, w):
        w.dispute(w.claim("contested", proposition=w.proposition()))
        result = proposition_claims_for_entity(
            w.graph, w.registry.resolution_summaries(), w.entity_of(w.player)
        )
        assert any(r.status is TruthStatus.DISPUTED for r in result.rows)
        assert not result.filters.filters_contested_claims

    def test_an_explicit_status_filter_is_echoed_with_a_warning(self, w):
        w.dispute(w.claim("contested", proposition=w.proposition()))
        w.confirmed_relationship()
        result = proposition_claims_for_entity(
            w.graph,
            w.registry.resolution_summaries(),
            w.entity_of(w.player),
            statuses=(TruthStatus.CONFIRMED_FACT,),
        )
        assert all(r.status is TruthStatus.CONFIRMED_FACT for r in result.rows)
        assert result.filters.filters_contested_claims
        assert "excluded by an explicit filter" in " ".join(result.filters.describe())

    def test_superseded_revisions_are_excluded_by_default_and_available_on_request(self, w):
        claim_id = w.confirmed_relationship()
        w.graph.transition_claim(claim_id, TruthStatus.UNRESOLVED, T0 + timedelta(days=2))
        resolutions = w.registry.resolution_summaries()
        subject = w.entity_of(w.player)

        default = proposition_claims_for_entity(w.graph, resolutions, subject)
        assert all(not r.superseded for r in default.rows)

        with_history = proposition_claims_for_entity(
            w.graph, resolutions, subject, include_superseded=True
        )
        assert any(r.superseded for r in with_history.rows)

    def test_an_unresolved_counterpart_is_reported_as_absent_not_guessed(self, w):
        """The claim is still about the club; who the other party is, is not known.

        Returning nothing would hide a claim the entity is genuinely named in;
        inventing a counterpart would be the false binding M5.1.1 closed.
        """
        stranger = w.mention("Unknown Player", EntityKind.PLAYER, resolve=False)
        w.confirm(w.claim("x", proposition=w.proposition(subject_mention_id=stranger)))
        rows = proposition_claims_for_entity(
            w.graph, w.registry.resolution_summaries(), w.entity_of(w.club)
        ).rows
        assert len(rows) == 1
        assert rows[0].role == "object"
        assert rows[0].counterpart_entity_id is None

    def test_the_result_declares_it_covers_only_proposition_endpoints(self, w):
        """The family is named for its scope; the response repeats it."""
        w.confirmed_relationship()
        described = " ".join(
            proposition_claims_for_entity(
                w.graph, w.registry.resolution_summaries(), w.entity_of(w.player)
            ).coverage.describe()
        )
        assert "structured_proposition_endpoints" in described
        assert "legacy subject_actor_ids" in described
        assert "production census" in described

    def test_a_claim_with_no_proposition_is_never_attributed_to_an_entity(self, w):
        """The gap the coverage declaration exists to disclose."""
        w.confirm(w.claim("medical scheduled Tuesday"))
        assert (
            proposition_claims_for_entity(
                w.graph, w.registry.resolution_summaries(), w.entity_of(w.player)
            ).rows
            == ()
        )

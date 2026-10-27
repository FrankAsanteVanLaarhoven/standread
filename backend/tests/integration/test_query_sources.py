"""What a source has said, and what a source page must refuse to imply.

Two things under test. The first is arithmetic a newsroom would check: one row
per lineage, originating reporting told apart from republication, corrections
and contradictions visible rather than netted off. The second is the harder one
— that nothing on this page can be read as a rating, because a descriptive
history rendered next to a plausible number becomes an editorial ranking however
it is captioned.
"""

from __future__ import annotations

from dataclasses import fields
from datetime import timedelta

import pytest

from nqfin.domain.enums import EvidenceKind, SourceDirectness, Stance, TruthStatus
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.models import Claim, Evidence, ProvenanceStub
from nqfin.queries.sources import (
    PROFILE_FIELDS,
    REPUTATION_NOT_IMPLEMENTED,
    WITHHELD_PROFILE_FIELDS,
    OriginRole,
    SourceProfile,
    claims_by_source,
    profile_warnings,
    source_profile,
)
from tests.conftest import T0, attach, make_evidence, make_source


@pytest.fixture
def graph() -> ProvenanceGraph:
    return ProvenanceGraph()


def wire(graph: ProvenanceGraph, name: str = "Wire", **kwargs):
    return graph.add_source(make_source(name, **kwargs))


def report(graph, source, claim, *, at=None, stance=Stance.SUPPORTS, **kwargs):
    evidence = graph.add_evidence(
        make_evidence(source, obtained_at=at or T0, **kwargs),
    )
    attach(graph, claim, evidence, stance=stance)
    return evidence


def claim_of(graph, statement="Rashford joins Villa"):
    return graph.add_claim(Claim(statement=statement, created_at=T0))


class TestOneRowPerLineage:
    def test_a_claim_corrected_three_times_is_one_row(self, graph):
        """Four nodes, one piece of journalism."""
        source = wire(graph)
        claim = claim_of(graph)
        report(graph, source, claim)
        current = claim
        for step in range(3):
            successor = current.with_status(TruthStatus.SINGLE_SOURCE_REPORT)
            graph.supersede(current.id, successor, T0 + timedelta(hours=step + 1))
            current = successor

        rows = claims_by_source(graph, source.id).rows

        assert len(rows) == 1
        assert rows[0].claim_lineage_id == claim.id
        assert rows[0].revision_in_force == current.id
        assert rows[0].was_corrected

    def test_the_row_shows_the_statement_in_force_not_the_original(self, graph):
        source = wire(graph)
        claim = claim_of(graph, "Rashford to Villa, subject to a medical")
        report(graph, source, claim)
        successor = claim.model_copy(
            update={"id": "clm_corrected", "statement": "Rashford's Villa move is off"}
        )
        graph.supersede(claim.id, successor, T0 + timedelta(hours=1))

        rows = claims_by_source(graph, source.id).rows

        assert rows[0].statement_summary == "Rashford's Villa move is off"

    def test_a_statement_is_never_abridged(self, graph):
        """A truncated claim loses its qualifying clause first."""
        source = wire(graph)
        statement = "Rashford is expected to join Villa, " + ("subject to a medical, " * 20)
        claim = claim_of(graph, statement)
        report(graph, source, claim)

        rows = claims_by_source(graph, source.id).rows

        assert rows[0].statement_summary == statement.strip()

    def test_an_inherited_assertion_never_credits_another_correction(self, graph):
        """A successor inherits its predecessor's assertions.

        Counting the inherited copies would credit this source once per
        correction somebody else made.
        """
        source = wire(graph)
        claim = claim_of(graph)
        report(graph, source, claim)
        graph.supersede(
            claim.id, claim.with_status(TruthStatus.SINGLE_SOURCE_REPORT), T0 + timedelta(hours=1)
        )

        assert len(claims_by_source(graph, source.id).rows) == 1

    def test_only_this_source_appears(self, graph):
        mine, theirs = wire(graph, "Mine"), wire(graph, "Theirs")
        report(graph, mine, claim_of(graph, "one"))
        report(graph, theirs, claim_of(graph, "two"))

        rows = claims_by_source(graph, mine.id).rows

        assert [r.statement_summary for r in rows] == ["one"]
        assert all(r.source_id == mine.id for r in rows)


class TestOriginatingVersusDerivative:
    def test_evidence_deriving_from_nothing_is_originating(self, graph):
        source = wire(graph)
        report(graph, source, claim_of(graph))

        assert claims_by_source(graph, source.id).rows[0].origin_role is OriginRole.ORIGINATOR

    def test_evidence_deriving_from_another_outlet_is_derivative(self, graph):
        breaker, republisher = wire(graph, "Breaker"), wire(graph, "Republisher")
        claim = claim_of(graph)
        original = report(graph, breaker, claim)
        report(graph, republisher, claim, derived_from=(original.id,))

        rows = claims_by_source(graph, republisher.id).rows

        assert rows[0].origin_role is OriginRole.DERIVATIVE
        assert claims_by_source(graph, breaker.id).rows[0].origin_role is OriginRole.ORIGINATOR

    def test_evidence_citing_only_an_unreachable_source_is_flagged_as_such(self, graph):
        """Structurally support, evidentially a citation nobody can follow."""
        source = wire(graph, "Aggregator", directness=SourceDirectness.AGGREGATOR)
        stub = graph.add_stub(
            ProvenanceStub(external_reference="https://example.invalid/gone", first_observed_at=T0)
        )
        claim = claim_of(graph)
        cited = graph.add_evidence(
            Evidence(
                kind=EvidenceKind.PUBLISHED_REPORT,
                source_id=source.id,
                summary="a report resting entirely on a citation we cannot follow",
                cites_stubs=(stub.id,),
                obtained_at=T0,
                created_at=T0,
            )
        )
        attach(graph, claim, cited)

        row = claims_by_source(graph, source.id).rows[0]

        assert row.origin_role is OriginRole.UNVERIFIABLE_ANCESTRY
        assert row.rests_on_unverifiable_support_only
        assert any("cannot reach" in w for w in row.warnings)

    def test_the_two_lineage_counts_are_reported_separately(self, graph):
        breaker, republisher = wire(graph, "Breaker"), wire(graph, "Republisher")
        claim = claim_of(graph)
        original = report(graph, breaker, claim)
        report(graph, republisher, claim, derived_from=(original.id,))

        row = claims_by_source(graph, republisher.id).rows[0]

        assert row.independent_lineages == 1
        assert row.verifiable_independent_lineages == 1


class TestWhatBecameOfIt:
    def test_a_contradicted_claim_is_warned_about(self, graph):
        reporter, denier = wire(graph, "Reporter"), wire(graph, "Denier")
        claim = claim_of(graph)
        report(graph, reporter, claim)
        report(graph, denier, claim, stance=Stance.REFUTES)

        row = claims_by_source(graph, reporter.id).rows[0]

        assert any("points against" in w for w in row.warnings)

    def test_a_source_reversing_itself_shows_its_earliest_stance_and_warns(self, graph):
        source = wire(graph)
        claim = claim_of(graph)
        report(graph, source, claim, at=T0)
        report(graph, source, claim, at=T0 + timedelta(days=1), stance=Stance.REFUTES)

        row = claims_by_source(graph, source.id).rows[0]

        assert row.stance is Stance.SUPPORTS
        assert any("both supported and refuted" in w for w in row.warnings)

    def test_a_claim_that_reached_confirmation_carries_that_status(self, graph):
        press = wire(graph, "Club press office", directness=SourceDirectness.DIRECT)
        claim = claim_of(graph)
        report(graph, press, claim, kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT)
        graph.transition_claim(claim.id, TruthStatus.CONFIRMED_FACT, T0 + timedelta(hours=2))

        assert claims_by_source(graph, press.id).rows[0].status is TruthStatus.CONFIRMED_FACT

    def test_the_two_clocks_are_reported_separately(self, graph):
        source = wire(graph)
        claim = claim_of(graph)
        report(graph, source, claim, at=T0 - timedelta(days=3))

        row = claims_by_source(graph, source.id).rows[0]

        assert row.first_published_at == T0 - timedelta(days=3)
        assert row.first_asserted_at >= row.first_published_at


class TestFiltersAreEchoed:
    def test_contested_claims_are_present_with_no_filter(self, graph):
        source = wire(graph)
        claim = claim_of(graph)
        report(graph, source, claim)
        report(graph, source, claim, stance=Stance.REFUTES, at=T0 + timedelta(hours=1))
        graph.transition_claim(claim.id, TruthStatus.DISPUTED, T0 + timedelta(hours=2))

        result = claims_by_source(graph, source.id)

        assert [r.status for r in result.rows] == [TruthStatus.DISPUTED]
        assert any("no filter applied" in line for line in result.filters.describe())

    def test_a_status_filter_is_named_on_the_result(self, graph):
        source = wire(graph)
        report(graph, source, claim_of(graph))

        result = claims_by_source(graph, source.id, statuses=(TruthStatus.CONFIRMED_FACT,))

        assert result.rows == ()
        assert any("confirmed" in line for line in result.filters.describe())

    def test_a_publication_window_excludes_and_is_echoed(self, graph):
        source = wire(graph)
        report(graph, source, claim_of(graph, "old"), at=T0 - timedelta(days=10))
        report(graph, source, claim_of(graph, "new"), at=T0)

        result = claims_by_source(graph, source.id, published_from=T0 - timedelta(days=1))

        assert [r.statement_summary for r in result.rows] == ["new"]
        assert any("publication clock" in line for line in result.filters.describe())

    def test_a_stance_filter_excludes_and_is_echoed(self, graph):
        source = wire(graph)
        report(graph, source, claim_of(graph, "for"))
        report(graph, source, claim_of(graph, "against"), stance=Stance.REFUTES)

        result = claims_by_source(graph, source.id, stance=Stance.REFUTES)

        assert [r.statement_summary for r in result.rows] == ["against"]
        assert any("stance" in line for line in result.filters.describe())

    def test_the_coverage_says_no_score_is_being_shown(self, graph):
        source = wire(graph)
        report(graph, source, claim_of(graph))

        result = claims_by_source(graph, source.id)

        assert REPUTATION_NOT_IMPLEMENTED in " ".join(result.coverage.describe())


class TestTheProfileIsNotARating:
    def test_no_withheld_field_is_on_the_record(self):
        actual = {f.name for f in fields(SourceProfile)}
        assert actual == PROFILE_FIELDS
        assert not (actual & WITHHELD_PROFILE_FIELDS)
        assert WITHHELD_PROFILE_FIELDS, "the withheld set is empty; this asserts nothing"

    def test_the_reliability_prior_never_reaches_a_profile(self, graph):
        """It is a prior, not an earned score, and 0.5 means no track record.

        On a page headed with a source's publication history a reader has no way
        to tell those apart.
        """
        source = wire(graph, "Outlet", reliability_prior=0.93)
        report(graph, source, claim_of(graph))

        rendered = repr(source_profile(graph, source.id))

        assert "0.93" not in rendered
        assert "reliability" not in rendered.lower()

    def test_the_profile_carries_no_source_name(self, graph):
        """Redaction lives at serialisation; this record has nothing to redact."""
        source = wire(graph, "Confidential Contact", protected=True)
        report(graph, source, claim_of(graph))

        rendered = repr(source_profile(graph, source.id))

        assert "Confidential Contact" not in rendered
        assert source_profile(graph, source.id).protected is True

    def test_the_disclaimer_travels_on_the_record(self, graph):
        source = wire(graph)
        report(graph, source, claim_of(graph))

        profile = source_profile(graph, source.id)

        assert profile.reputation_note == REPUTATION_NOT_IMPLEMENTED
        assert REPUTATION_NOT_IMPLEMENTED in profile_warnings(profile)

    def test_the_counts_describe_reporting_rather_than_grade_it(self, graph):
        breaker, republisher = wire(graph, "Breaker"), wire(graph, "Republisher")
        claim = claim_of(graph)
        original = report(graph, breaker, claim)
        report(graph, republisher, claim, derived_from=(original.id,))

        theirs = source_profile(graph, republisher.id)
        ours = source_profile(graph, breaker.id)

        assert (theirs.originating_count, theirs.derivative_count) == (0, 1)
        assert (ours.originating_count, ours.derivative_count) == (1, 0)

    def test_a_retraction_is_counted_and_not_scored(self, graph):
        source = wire(graph)
        claim = claim_of(graph)
        published = report(graph, source, claim)
        graph.retract_evidence(
            published.id,
            make_evidence(source, summary="we withdraw this"),
            T0 + timedelta(days=1),
        )

        profile = source_profile(graph, source.id)

        assert profile.retracted_evidence_count == 1
        assert profile.reputation_note == REPUTATION_NOT_IMPLEMENTED

    def test_a_source_with_nothing_recorded_uses_open_world_language(self, graph):
        source = wire(graph, "Quiet")

        profile = source_profile(graph, source.id)

        assert profile.evidence_count == 0
        assert profile.first_published_at is None
        assert any("not evidence that" in w for w in profile_warnings(profile))

    def test_corrections_are_counted_per_lineage(self, graph):
        source = wire(graph)
        claim = claim_of(graph)
        report(graph, source, claim)
        graph.supersede(
            claim.id, claim.with_status(TruthStatus.SINGLE_SOURCE_REPORT), T0 + timedelta(hours=1)
        )

        profile = source_profile(graph, source.id)

        assert profile.claim_lineage_count == 1
        assert profile.corrected_lineage_count == 1


class TestPagination:
    def test_paging_returns_every_lineage_exactly_once(self, graph):
        source = wire(graph)
        for index in range(5):
            report(graph, source, claim_of(graph, f"claim {index}"), at=T0 + timedelta(hours=index))

        seen: list[str] = []
        cursor = None
        for _ in range(5):
            page = claims_by_source(graph, source.id, limit=2, after=cursor)
            seen.extend(r.claim_lineage_id for r in page.rows)
            if not page.page.has_more:
                break
            cursor = page.page.cursor

        assert len(seen) == len(set(seen)) == 5

    def test_a_claim_added_mid_page_never_duplicates_an_earlier_row(self, graph):
        source = wire(graph)
        for index in range(4):
            report(graph, source, claim_of(graph, f"claim {index}"), at=T0 + timedelta(hours=index))

        first = claims_by_source(graph, source.id, limit=2)
        report(graph, source, claim_of(graph, "breaking"), at=T0 + timedelta(hours=9))
        second = claims_by_source(graph, source.id, limit=10, after=first.page.cursor)

        first_ids = [r.claim_lineage_id for r in first.rows]
        second_ids = [r.claim_lineage_id for r in second.rows]
        assert not set(first_ids) & set(second_ids)

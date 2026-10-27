"""First-assertion attribution: who said it, rather than who repeated it.

The failure this family exists to avoid is naming a real journalist as the
originator of work that was someone else's. Every test below is a way of getting
that wrong.
"""

from __future__ import annotations

from datetime import timedelta

import pytest

from nqfin.domain.enums import EvidenceKind, SourceDirectness, TruthStatus
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import EvidenceId
from nqfin.domain.models import Evidence
from nqfin.queries.provenance import CLOCK, first_assertion, first_assertions
from nqfin.queries.results import Clock, OriginCertainty
from tests.conftest import T0, attach, make_claim, make_evidence, make_source


@pytest.fixture
def graph() -> ProvenanceGraph:
    return ProvenanceGraph()


def _wire(graph: ProvenanceGraph, at=T0):
    source = graph.add_source(make_source("Wire desk", directness=SourceDirectness.DIRECT))
    return graph.add_evidence(
        make_evidence(source, kind=EvidenceKind.PUBLISHED_REPORT, obtained_at=at)
    )


def _rewrite(graph: ProvenanceGraph, parent: Evidence, name: str, at):
    outlet = graph.add_source(make_source(name, directness=SourceDirectness.AGGREGATOR))
    return graph.add_evidence(
        make_evidence(
            outlet,
            kind=EvidenceKind.PUBLISHED_REPORT,
            derived_from=(parent.id,),
            obtained_at=at,
        )
    )


class TestOriginatorVersusRepublisher:
    def test_four_outlets_rewriting_one_wire_story_credit_the_wire(self, graph):
        """The scoop attribution that must not go to the fastest rewriter.

        Every rewrite is published later and every one of them would look like
        an independent report to a query that read rows rather than chains.
        """
        origin = _wire(graph)
        claim = graph.add_claim(make_claim("Player signs"))
        attach(graph, claim, origin)
        for index in range(4):
            rewrite = _rewrite(graph, origin, f"Outlet {index}", T0 + timedelta(hours=index + 1))
            attach(graph, claim, rewrite)

        answer = first_assertion(graph, claim.id)
        assert answer is not None
        assert answer.origin_evidence_id == origin.id
        assert answer.origin_source_id == origin.source_id
        assert answer.published_at == T0
        assert answer.republisher_count == 4

    def test_the_credited_time_is_the_origins_not_the_earliest_rows(self, graph):
        """A rewrite ingested first must not move the publication date."""
        origin = _wire(graph, at=T0)
        late_rewrite = _rewrite(graph, origin, "Fast outlet", T0 + timedelta(days=1))
        claim = graph.add_claim(make_claim("Player signs"))
        attach(graph, claim, late_rewrite)
        attach(graph, claim, origin)

        answer = first_assertion(graph, claim.id)
        assert answer is not None
        assert answer.published_at == T0

    def test_two_genuinely_independent_reports_credit_the_earlier(self, graph):
        first = _wire(graph, at=T0)
        second_source = graph.add_source(make_source("Rival", directness=SourceDirectness.DIRECT))
        second = graph.add_evidence(
            make_evidence(
                second_source,
                kind=EvidenceKind.PUBLISHED_REPORT,
                obtained_at=T0 + timedelta(hours=2),
            )
        )
        claim = graph.add_claim(make_claim("Player signs"))
        attach(graph, claim, first)
        attach(graph, claim, second)

        answer = first_assertion(graph, claim.id)
        assert answer is not None
        assert answer.origin_evidence_id == first.id


def _cite_uningested_evidence(graph: ProvenanceGraph, claim) -> None:
    """Attach evidence citing a parent the graph does not hold.

    **This bypasses the public API deliberately, and the bypass is the finding.**
    ``ProvenanceGraph.add_evidence`` refuses evidence whose ``derived_from``
    names an unknown parent, so the state below cannot be reached by any caller.

    Yet two other places anticipate it. ``independence.origin_keys`` handles a
    derivation pointing outside the known graph explicitly - "an unverifiable
    origin... never silently disappears either" - and ADR-0013 requires the
    query layer to declare a stub origin, "an item cited but never ingested".

    So a real journalistic situation - a report citing a paywalled or offline
    source - is anticipated by an ADR and by the independence engine, and
    forbidden by the graph. Until that is reconciled the stub branch is
    defensive, and this helper constructs the state directly so the branch is
    still covered rather than untested.
    """
    outlet = graph.add_source(make_source("Outlet", directness=SourceDirectness.AGGREGATOR))
    cited = graph.add_evidence(
        make_evidence(outlet, kind=EvidenceKind.PUBLISHED_REPORT, obtained_at=T0)
    )
    attach(graph, claim, cited)
    derived = Evidence(
        kind=EvidenceKind.PUBLISHED_REPORT,
        source_id=outlet.id,
        summary="cites an item we never took in",
        derived_from=(EvidenceId("evd_never_ingested"),),
        obtained_at=T0 + timedelta(hours=1),
        created_at=T0 + timedelta(hours=1),
    )
    graph._evidence[derived.id] = derived
    graph._assertions_by_claim[claim.id].append(
        graph._assertions[-1].model_copy(update={"evidence_id": derived.id})
    )


class TestStubOrigins:
    def test_the_graph_currently_refuses_to_hold_a_stub_citation(self, graph):
        """Pinned in both directions, because the inconsistency is the point.

        If this refusal is ever relaxed, the stub branch below stops being
        defensive and starts being reachable - and whoever relaxes it should see
        a test here saying so.
        """
        from nqfin.domain.errors import UnknownNodeError

        outlet = graph.add_source(make_source("Outlet", directness=SourceDirectness.AGGREGATOR))
        with pytest.raises(UnknownNodeError, match="unknown parent evidence"):
            graph.add_evidence(
                make_evidence(
                    outlet,
                    kind=EvidenceKind.PUBLISHED_REPORT,
                    derived_from=(EvidenceId("evd_never_ingested"),),
                )
            )

    def test_a_chain_naming_uningested_evidence_is_not_attributed(self, graph):
        """The graph records that something earlier existed and we do not hold it.

        Crediting the earliest thing we *do* hold would name a republisher as
        the originator - a false attribution dressed as a finding.
        """
        claim = graph.add_claim(make_claim("Player signs"))
        _cite_uningested_evidence(graph, claim)

        answer = first_assertion(graph, claim.id)
        assert answer is not None
        assert answer.certainty is OriginCertainty.STUB
        assert answer.origin_source_id is None
        assert answer.origin_evidence_id is None
        assert not answer.is_attributable

    def test_a_stub_says_why_in_its_explanation(self, graph):
        claim = graph.add_claim(make_claim("Player signs"))
        _cite_uningested_evidence(graph, claim)
        answer = first_assertion(graph, claim.id)
        assert answer is not None
        assert "never ingested" in " ".join(answer.explanation.render())

    def test_no_support_is_not_the_same_as_a_stub(self, graph):
        """Nothing supports it, versus something supports it and we cannot say who."""
        claim = graph.add_claim(make_claim("unsupported"))
        assert first_assertion(graph, claim.id) is None


class TestRetractionAndCorrection:
    def test_retracted_evidence_does_not_originate_anything(self, graph):
        origin = _wire(graph, at=T0)
        later_source = graph.add_source(make_source("Other", directness=SourceDirectness.DIRECT))
        later = graph.add_evidence(
            make_evidence(
                later_source, kind=EvidenceKind.PUBLISHED_REPORT, obtained_at=T0 + timedelta(days=1)
            )
        )
        claim = graph.add_claim(make_claim("Player signs"))
        attach(graph, claim, origin)
        attach(graph, claim, later)

        notice = make_evidence(later_source, kind=EvidenceKind.RETRACTION_NOTICE)
        graph.retract_evidence(origin.id, notice, T0 + timedelta(days=2))

        answer = first_assertion(graph, claim.id)
        assert answer is not None
        assert answer.origin_evidence_id == later.id

    def test_one_row_per_claim_lineage_not_one_per_revision(self, graph):
        """A claim corrected three times is one piece of journalism, not four."""
        origin = _wire(graph)
        claim = graph.add_claim(make_claim("Player signs"))
        attach(graph, claim, origin)
        current = claim.id
        for index in range(3):
            current = graph.transition_claim(
                current,
                TruthStatus.SINGLE_SOURCE_REPORT if index % 2 == 0 else TruthStatus.UNRESOLVED,
                T0 + timedelta(days=index + 1),
            ).id

        result = first_assertions(graph)
        assert len(result.rows) == 1
        assert result.rows[0].claim_id == current


class TestResultSemantics:
    def test_the_result_names_its_clock(self, graph):
        """An ordering with an unspecified clock is rejected in review."""
        result = first_assertions(graph)
        assert result.page.ordered_by is Clock.PUBLICATION
        assert CLOCK is Clock.PUBLICATION
        assert "publication_time" in " ".join(result.summary())

    def test_contested_claims_are_not_filtered_by_default(self, graph):
        """Hiding them would let volume of reporting decide what we show."""
        origin = _wire(graph)
        refuting_source = graph.add_source(
            make_source("Denier", directness=SourceDirectness.DIRECT)
        )
        refuting = graph.add_evidence(
            make_evidence(refuting_source, kind=EvidenceKind.ON_RECORD_STATEMENT)
        )
        claim = graph.add_claim(make_claim("Player signs"))
        attach(graph, claim, origin)
        from nqfin.domain.enums import Stance

        attach(graph, claim, refuting, stance=Stance.REFUTES)
        disputed = graph.transition_claim(claim.id, TruthStatus.DISPUTED, T0 + timedelta(hours=1))

        result = first_assertions(graph)
        assert disputed.id in {row.claim_id for row in result.rows}
        assert not result.filters.filters_contested_claims
        assert "no filter applied" in " ".join(result.filters.describe())

    def test_every_row_carries_its_explanation(self, graph):
        origin = _wire(graph)
        claim = graph.add_claim(make_claim("Player signs"))
        attach(graph, claim, origin)
        row = first_assertions(graph).rows[0]
        assert row.explanation.steps
        assert any(step.kind == "source" for step in row.explanation.steps)


class TestDeterminismAndPagination:
    def _many(self, graph: ProvenanceGraph, count: int) -> None:
        source = graph.add_source(make_source("Desk", directness=SourceDirectness.DIRECT))
        for index in range(count):
            evidence = graph.add_evidence(
                make_evidence(
                    source,
                    kind=EvidenceKind.PUBLISHED_REPORT,
                    obtained_at=T0 + timedelta(minutes=index),
                )
            )
            claim = graph.add_claim(make_claim(f"claim {index}"))
            attach(graph, claim, evidence)

    def test_identical_queries_return_identical_results(self, graph):
        self._many(graph, 5)
        first = [row.claim_id for row in first_assertions(graph).rows]
        second = [row.claim_id for row in first_assertions(graph).rows]
        assert first == second

    def test_pagination_is_keyset_and_loses_no_rows(self, graph):
        self._many(graph, 7)
        seen: list[str] = []
        cursor = None
        for _ in range(10):
            page = first_assertions(graph, after=cursor, limit=3).page
            seen.extend(row.claim_id for row in page.rows)
            cursor = page.cursor
            if not page.has_more:
                break
        assert len(seen) == 7
        assert len(set(seen)) == 7

    def test_a_row_appended_mid_pagination_does_not_shift_earlier_pages(self, graph):
        """The defect offset pagination has over an append-only graph."""
        self._many(graph, 4)
        first_page = first_assertions(graph, limit=2).page
        seen = [row.claim_id for row in first_page.rows]

        source = graph.add_source(make_source("Late", directness=SourceDirectness.DIRECT))
        late = graph.add_evidence(
            make_evidence(source, kind=EvidenceKind.PUBLISHED_REPORT, obtained_at=T0)
        )
        late_claim = graph.add_claim(make_claim("inserted"))
        attach(graph, late_claim, late)

        second_page = first_assertions(graph, after=first_page.cursor, limit=10).page
        assert not set(seen) & {row.claim_id for row in second_page.rows}

    def test_ordering_is_total_when_timestamps_collide(self, graph):
        """Two items published in the same instant must still order stably."""
        source = graph.add_source(make_source("Desk", directness=SourceDirectness.DIRECT))
        for index in range(3):
            evidence = graph.add_evidence(
                make_evidence(source, kind=EvidenceKind.PUBLISHED_REPORT, obtained_at=T0)
            )
            claim = graph.add_claim(make_claim(f"same instant {index}"))
            attach(graph, claim, evidence)

        ordered = [row.claim_id for row in first_assertions(graph).rows]
        assert ordered == sorted(ordered)


class TestAsOf:
    def test_as_of_excludes_what_had_not_been_published(self, graph):
        source = graph.add_source(make_source("Desk", directness=SourceDirectness.DIRECT))
        early = graph.add_evidence(
            make_evidence(source, kind=EvidenceKind.PUBLISHED_REPORT, obtained_at=T0)
        )
        late = graph.add_evidence(
            make_evidence(
                source, kind=EvidenceKind.PUBLISHED_REPORT, obtained_at=T0 + timedelta(days=10)
            )
        )
        for evidence, name in ((early, "early"), (late, "late")):
            claim = graph.add_claim(make_claim(name))
            attach(graph, claim, evidence)

        result = first_assertions(graph, as_of=T0 + timedelta(days=1))
        assert len(result.rows) == 1
        assert result.as_of == T0 + timedelta(days=1)
        assert "as of" in " ".join(result.summary())

    def test_the_same_as_of_returns_the_same_answer(self, graph):
        source = graph.add_source(make_source("Desk", directness=SourceDirectness.DIRECT))
        evidence = graph.add_evidence(
            make_evidence(source, kind=EvidenceKind.PUBLISHED_REPORT, obtained_at=T0)
        )
        claim = graph.add_claim(make_claim("x"))
        attach(graph, claim, evidence)
        moment = T0 + timedelta(days=1)
        assert [r.claim_id for r in first_assertions(graph, as_of=moment).rows] == [
            r.claim_id for r in first_assertions(graph, as_of=moment).rows
        ]

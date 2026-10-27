"""Confidence folds over independent lineages, not over claim rows.

ADR-0003's failure mode arriving at the projection layer, where nobody would
think to look for it. Claim-level independence already collapses shared roots
before a claim is confirmed. What it cannot see is *several confirmed claims*
whose evidence looks independent one claim at a time and shares an upstream
artefact — a club announcement and a federation record both written from one
press release are two documentary records and one lineage.

The edge publishes both numbers. A reader given only the claim count would read
three claims from one press release as three-way corroboration.
"""

from __future__ import annotations

from datetime import timedelta

import pytest

from nqfin.domain.enums import EvidenceKind, SourceDirectness, TruthStatus
from nqfin.domain.models import Evidence
from tests.conftest import T0, attach, make_evidence, make_source
from tests.conftest_propositions import World


@pytest.fixture
def w() -> World:
    return World()


def _confirm_with(world: World, evidence: Evidence, statement: str) -> str:
    """A claim carrying the standard proposition, confirmed on given evidence."""
    claim = world.claim(statement, proposition=world.proposition())
    attach(world.graph, claim, evidence)
    return world.graph.transition_claim(
        claim.id, TruthStatus.CONFIRMED_FACT, T0 + timedelta(hours=2)
    ).id


def _wire(world: World) -> Evidence:
    """One press release, from a direct source."""
    return world.graph.add_evidence(
        make_evidence(world.press, kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT, summary="press release")
    )


def _derived_from(world: World, parent: Evidence, name: str) -> Evidence:
    """A separate outlet's documentary record written from ``parent``."""
    outlet = world.graph.add_source(make_source(name, directness=SourceDirectness.AGGREGATOR))
    return world.graph.add_evidence(
        make_evidence(
            outlet,
            kind=EvidenceKind.REGISTRATION_RECORD,
            summary=f"{name} record",
            derived_from=(parent.id,),
        )
    )


def _independent(world: World, name: str) -> Evidence:
    """A documentary record from a source with no shared ancestry."""
    source = world.graph.add_source(make_source(name, directness=SourceDirectness.DIRECT))
    return world.graph.add_evidence(
        make_evidence(source, kind=EvidenceKind.PRIMARY_DOCUMENT, summary=f"{name} document")
    )


class TestLineageGrouping:
    def test_two_claims_on_the_same_evidence_are_one_lineage(self, w):
        shared = _wire(w)
        _confirm_with(w, shared, "club announces")
        _confirm_with(w, shared, "restated")
        edge = w.build().edges[0]
        assert len(edge.justifying_claim_ids) == 2
        assert edge.independent_lineages == 1

    def test_different_evidence_sharing_an_upstream_artefact_is_one_lineage(self, w):
        """The case claim-level independence cannot see.

        Two documentary records, two sources, two claims — and one press
        release behind both of them.
        """
        release = _wire(w)
        _confirm_with(w, _derived_from(w, release, "Club site"), "club record")
        _confirm_with(w, _derived_from(w, release, "Federation"), "federation record")
        edge = w.build().edges[0]
        assert len(edge.justifying_claim_ids) == 2
        assert edge.independent_lineages == 1

    def test_two_genuinely_independent_records_are_two_lineages(self, w):
        _confirm_with(w, _independent(w, "Registry"), "registry record")
        _confirm_with(w, _independent(w, "Ministry"), "ministry record")
        edge = w.build().edges[0]
        assert edge.independent_lineages == 2

    def test_a_lineage_with_derivatives_plus_an_independent_one_counts_two(self, w):
        release = _wire(w)
        _confirm_with(w, _derived_from(w, release, "Club site"), "a")
        _confirm_with(w, _derived_from(w, release, "Federation"), "b")
        _confirm_with(w, _independent(w, "Registry"), "c")
        edge = w.build().edges[0]
        assert len(edge.justifying_claim_ids) == 3
        assert edge.independent_lineages == 2


class TestConfidenceProperties:
    def test_repeating_a_lineage_does_not_increase_confidence(self, w):
        """The property the whole increment exists for."""
        release = _wire(w)
        _confirm_with(w, release, "first")
        one = w.build().edges[0].confidence

        _confirm_with(w, _derived_from(w, release, "Club site"), "second")
        _confirm_with(w, _derived_from(w, release, "Federation"), "third")
        many = w.build().edges[0]

        assert many.independent_lineages == 1
        assert many.confidence <= one

    def test_a_genuinely_independent_lineage_may_change_confidence(self, w):
        _confirm_with(w, _wire(w), "announcement")
        before = w.build().edges[0]
        _confirm_with(w, _independent(w, "Registry"), "registry")
        after = w.build().edges[0]
        assert after.independent_lineages > before.independent_lineages

    def test_edge_existence_is_unaffected_by_lineage_grouping(self, w):
        """Existence semantics are untouched: one confirmed claim is still enough."""
        _confirm_with(w, _wire(w), "only")
        assert len(w.build().edges) == 1

    def test_all_supporting_claims_stay_listed_even_when_they_collapse(self, w):
        """Explainability survives the collapse.

        The reader must be able to see every claim behind the edge *and* that
        they are not independent. Publishing only the surviving lineage would
        hide the corroboration that was offered and rejected.
        """
        release = _wire(w)
        first = _confirm_with(w, release, "a")
        second = _confirm_with(w, _derived_from(w, release, "Club site"), "b")
        edge = w.build().edges[0]
        assert set(edge.justifying_claim_ids) == {first, second}
        assert edge.independent_lineages == 1


class TestDeterminismAndExclusion:
    def test_lineage_grouping_is_deterministic(self, w):
        release = _wire(w)
        _confirm_with(w, _derived_from(w, release, "Club site"), "a")
        _confirm_with(w, _independent(w, "Registry"), "b")
        assert w.build().content_hash == w.build().content_hash
        assert w.build().edges[0].independent_lineages == 2

    def test_superseded_claims_are_excluded_before_grouping(self, w):
        """A corrected claim contributes no lineage, not a collapsed one."""
        release = _wire(w)
        corrected = _confirm_with(w, release, "a")
        _confirm_with(w, _independent(w, "Registry"), "b")
        w.graph.transition_claim(corrected, TruthStatus.UNRESOLVED, T0 + timedelta(days=2))
        edge = w.build().edges[0]
        assert len(edge.justifying_claim_ids) == 1
        assert edge.independent_lineages == 1

    def test_the_lineage_count_is_part_of_the_content_hash(self, w):
        """It is a finding about the evidence, not build metadata."""
        _confirm_with(w, _wire(w), "a")
        before = w.build().content_hash
        _confirm_with(w, _independent(w, "Registry"), "b")
        assert w.build().content_hash != before

    def test_the_builder_version_moved(self):
        from nqfin.relationships.projection import BUILDER_VERSION

        assert BUILDER_VERSION == "relationship-projection/3"

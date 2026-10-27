"""Independence and circular-reporting tests.

If any single test file in this repository must not be weakened, it is this one.
Every credibility guarantee the platform makes is downstream of these cases.
"""

from __future__ import annotations

import pytest
from hypothesis import given
from hypothesis import strategies as st

from nqfin.domain.enums import SourceDirectness
from nqfin.domain.errors import CyclicProvenanceError, UnknownNodeError
from nqfin.domain.independence import (
    count_independent,
    independent_groups,
    origin_keys,
    resolve_source_root,
)
from tests.conftest import make_evidence, make_source


def _index(*evidence):  # type: ignore[no-untyped-def]
    return {e.id: e for e in evidence}


def _sources(*sources):  # type: ignore[no-untyped-def]
    return {s.id: s for s in sources}


class TestSourceRoot:
    def test_standalone_source_is_its_own_root(self):
        s = make_source("Independent reporter")
        assert resolve_source_root(s.id, _sources(s)) == f"src:{s.id}"

    def test_colleagues_share_an_organisation_root(self):
        a = make_source("Reporter A", organisation_id="outlet-x")
        b = make_source("Reporter B", organisation_id="outlet-x")
        registry = _sources(a, b)
        assert resolve_source_root(a.id, registry) == resolve_source_root(b.id, registry)

    def test_relay_chain_resolves_to_the_head(self):
        origin = make_source("Origin")
        relay = make_source("Relay", root_source_id=origin.id)
        far_relay = make_source("Far relay", root_source_id=relay.id)
        registry = _sources(origin, relay, far_relay)
        assert resolve_source_root(far_relay.id, registry) == f"src:{origin.id}"

    def test_looping_relay_chain_is_rejected(self):
        a = make_source("A")
        b = make_source("B", root_source_id=a.id)
        looped = a.model_copy(update={"root_source_id": b.id})
        with pytest.raises(CyclicProvenanceError):
            resolve_source_root(looped.id, _sources(looped, b))

    def test_unknown_source_raises(self):
        s = make_source("Ghost")
        with pytest.raises(UnknownNodeError):
            resolve_source_root(s.id, {})


class TestCircularReporting:
    """The scenario the whole system exists to get right."""

    def test_four_outlets_rewriting_one_wire_story_count_once(self):
        wire = make_source("Wire desk", directness=SourceDirectness.DIRECT)
        wire_story = make_evidence(wire, summary="original wire copy")

        aggregators = [
            make_source(f"Aggregator {i}", directness=SourceDirectness.AGGREGATOR) for i in range(4)
        ]
        rewrites = [
            make_evidence(agg, summary="rewrite", derived_from=(wire_story.id,))
            for agg in aggregators
        ]

        index = _index(wire_story, *rewrites)
        registry = _sources(wire, *aggregators)

        assert count_independent(rewrites, index, registry) == 1

    def test_genuinely_separate_reporting_counts_separately(self):
        a = make_source("Reporter A", organisation_id="outlet-a")
        b = make_source("Reporter B", organisation_id="outlet-b")
        ev_a = make_evidence(a)
        ev_b = make_evidence(b)
        index = _index(ev_a, ev_b)
        assert count_independent([ev_a, ev_b], index, _sources(a, b)) == 2

    def test_two_reporters_at_one_outlet_count_once(self):
        a = make_source("Reporter A", organisation_id="outlet-a")
        b = make_source("Reporter B", organisation_id="outlet-a")
        ev_a, ev_b = make_evidence(a), make_evidence(b)
        index = _index(ev_a, ev_b)
        assert count_independent([ev_a, ev_b], index, _sources(a, b)) == 1

    def test_non_aggregator_adds_its_own_origin_when_it_derives(self):
        """A reporter who advances a story contributes knowledge; a wire desk
        that reprints it does not. The directness flag is what separates them."""
        origin_src = make_source("Origin", directness=SourceDirectness.DIRECT)
        origin = make_evidence(origin_src)

        reporter = make_source("Reporter who checked it", directness=SourceDirectness.INDIRECT)
        followup = make_evidence(reporter, derived_from=(origin.id,))

        aggregator = make_source("Aggregator", directness=SourceDirectness.AGGREGATOR)
        reprint = make_evidence(aggregator, derived_from=(origin.id,))

        index = _index(origin, followup, reprint)
        registry = _sources(origin_src, reporter, aggregator)

        assert origin_keys(reprint, index, registry) == origin_keys(origin, index, registry)
        assert origin_keys(followup, index, registry) > origin_keys(origin, index, registry)
        # Still one group: both trace back through the shared origin.
        assert count_independent([followup, reprint], index, registry) == 1

    def test_derivation_from_outside_the_graph_never_corroborates(self):
        """Two reports each citing an unrecorded source must not be treated as
        independent confirmation just because we cannot see their origins."""
        agg_a = make_source("Aggregator A", directness=SourceDirectness.AGGREGATOR)
        agg_b = make_source("Aggregator B", directness=SourceDirectness.AGGREGATOR)
        missing = make_evidence(make_source("Untracked"))
        ev_a = make_evidence(agg_a, derived_from=(missing.id,))
        ev_b = make_evidence(agg_b, derived_from=(missing.id,))
        index = _index(ev_a, ev_b)  # `missing` deliberately absent
        assert count_independent([ev_a, ev_b], index, _sources(agg_a, agg_b)) == 1

    def test_diamond_derivation_collapses_to_one_origin(self):
        root_src = make_source("Root", directness=SourceDirectness.DIRECT)
        root = make_evidence(root_src)
        left_src = make_source("Left", directness=SourceDirectness.AGGREGATOR)
        right_src = make_source("Right", directness=SourceDirectness.AGGREGATOR)
        left = make_evidence(left_src, derived_from=(root.id,))
        right = make_evidence(right_src, derived_from=(root.id,))
        merge_src = make_source("Merger", directness=SourceDirectness.AGGREGATOR)
        merged = make_evidence(merge_src, derived_from=(left.id, right.id))
        index = _index(root, left, right, merged)
        registry = _sources(root_src, left_src, right_src, merge_src)
        assert count_independent([merged, left, right], index, registry) == 1


class TestIndependenceProperties:
    @given(n=st.integers(min_value=1, max_value=12))
    def test_count_never_exceeds_evidence_count(self, n: int):
        sources = [make_source(f"S{i}", organisation_id=f"org-{i}") for i in range(n)]
        evidence = [make_evidence(s) for s in sources]
        index = _index(*evidence)
        assert count_independent(evidence, index, _sources(*sources)) <= n

    @given(n=st.integers(min_value=1, max_value=12))
    def test_distinct_organisations_are_fully_independent(self, n: int):
        sources = [make_source(f"S{i}", organisation_id=f"org-{i}") for i in range(n)]
        evidence = [make_evidence(s) for s in sources]
        index = _index(*evidence)
        assert count_independent(evidence, index, _sources(*sources)) == n

    @given(n=st.integers(min_value=2, max_value=12))
    def test_shared_origin_always_collapses_to_one(self, n: int):
        origin_src = make_source("Origin", directness=SourceDirectness.DIRECT)
        origin = make_evidence(origin_src)
        aggs = [make_source(f"Agg{i}", directness=SourceDirectness.AGGREGATOR) for i in range(n)]
        derived = [make_evidence(a, derived_from=(origin.id,)) for a in aggs]
        index = _index(origin, *derived)
        assert count_independent(derived, index, _sources(origin_src, *aggs)) == 1

    @given(n=st.integers(min_value=0, max_value=8))
    def test_groups_are_disjoint_and_deterministic(self, n: int):
        sources = [make_source(f"S{i}", organisation_id=f"org-{i % 3}") for i in range(n)]
        evidence = [make_evidence(s) for s in sources]
        index = _index(*evidence)
        registry = _sources(*sources)
        groups = independent_groups(evidence, index, registry)
        assert groups == independent_groups(evidence, index, registry)
        seen: set[str] = set()
        for group in groups:
            assert not (seen & set(group))
            seen |= set(group)

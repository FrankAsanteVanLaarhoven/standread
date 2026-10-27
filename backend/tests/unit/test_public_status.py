"""Projection from the internal ladder to the reader-facing vocabulary."""

from __future__ import annotations

from hypothesis import given
from hypothesis import strategies as st

from nqfin.domain.enums import EvidenceKind, PublicStatus, SourceDirectness, TruthStatus
from nqfin.domain.public_status import ESTABLISHED_PUBLIC_STATUSES, project
from nqfin.domain.truth_status import build_evidence_view
from tests.conftest import make_evidence, make_source


def _view(
    kind=EvidenceKind.PUBLISHED_REPORT,
    *,
    directness=SourceDirectness.INDIRECT,
    retracted=False,
    refuting=False,
):
    src = make_source("S", directness=directness, organisation_id="org")
    ev = make_evidence(src, kind=kind)
    sources = {src.id: src}
    index = {ev.id: ev}
    refutes = []
    if refuting:
        other = make_source("R", organisation_id="r")
        ref_ev = make_evidence(other)
        sources[other.id] = other
        index[ref_ev.id] = ref_ev
        refutes = [ref_ev]
    return build_evidence_view(
        [ev],
        refutes,
        index,
        sources,
        retracted_evidence_ids=frozenset({ev.id}) if retracted else frozenset(),
    )


class TestProjection:
    def test_confirmed_by_club_announcement_reads_as_official(self):
        view = _view(EvidenceKind.OFFICIAL_ANNOUNCEMENT, directness=SourceDirectness.DIRECT)
        assert project(TruthStatus.CONFIRMED_FACT, view) is PublicStatus.OFFICIAL

    def test_confirmed_by_licensed_feed_alone_reads_as_data_confirmed(self):
        """The distinction readers care about: the party said so, versus a
        contracted provider recorded it. The internal ladder does not encode
        this, so the projection reads the evidence."""
        view = _view(EvidenceKind.LICENSED_FEED_RECORD)
        assert project(TruthStatus.CONFIRMED_FACT, view) is PublicStatus.DATA_CONFIRMED

    def test_unstood_up_reporting_reads_as_signal(self):
        view = _view()
        for status in (
            TruthStatus.SINGLE_SOURCE_REPORT,
            TruthStatus.INFORMED_INFERENCE,
            TruthStatus.UNRESOLVED,
        ):
            assert project(status, view) is PublicStatus.SIGNAL

    def test_corroboration_reads_as_corroborated(self):
        view = _view()
        assert project(TruthStatus.INDEPENDENTLY_CORROBORATED, view) is PublicStatus.CORROBORATED

    def test_a_direct_official_statement_reads_as_official(self):
        view = _view(EvidenceKind.OFFICIAL_ANNOUNCEMENT, directness=SourceDirectness.DIRECT)
        assert project(TruthStatus.DIRECT_SOURCE_STATEMENT, view) is PublicStatus.OFFICIAL

    def test_a_direct_but_unofficial_statement_is_not_official(self):
        view = _view(EvidenceKind.ON_RECORD_STATEMENT, directness=SourceDirectness.DIRECT)
        assert project(TruthStatus.DIRECT_SOURCE_STATEMENT, view) is PublicStatus.CORROBORATED

    def test_adverse_statuses_map_across(self):
        view = _view(refuting=True)
        assert project(TruthStatus.DISPUTED, view) is PublicStatus.DISPUTED
        assert project(TruthStatus.FALSE_OR_MANIPULATED, view) is PublicStatus.FALSE_OR_MISLEADING

    def test_forecast_is_never_dressed_as_fact(self):
        view = _view()
        assert project(TruthStatus.FORECAST, view) is PublicStatus.FORECAST


class TestRetraction:
    @given(status=st.sampled_from(list(TruthStatus)))
    def test_fully_retracted_support_reads_as_retracted_whatever_the_ladder_says(
        self, status: TruthStatus
    ):
        """Retraction is orthogonal to the ladder and must win, otherwise a
        withdrawn story keeps its old badge until someone reruns the machine."""
        view = _view(EvidenceKind.OFFICIAL_ANNOUNCEMENT, retracted=True)
        assert project(status, view) is PublicStatus.RETRACTED


class TestSafety:
    @given(status=st.sampled_from(list(TruthStatus)))
    def test_only_confirmed_facts_can_read_as_established(self, status: TruthStatus):
        """Nothing below CONFIRMED_FACT may ever present as settled."""
        for kind in EvidenceKind:
            view = _view(kind, directness=SourceDirectness.DIRECT)
            public = project(status, view)
            if public in ESTABLISHED_PUBLIC_STATUSES:
                assert status is TruthStatus.CONFIRMED_FACT or (
                    status is TruthStatus.DIRECT_SOURCE_STATEMENT
                    and kind is EvidenceKind.OFFICIAL_ANNOUNCEMENT
                )

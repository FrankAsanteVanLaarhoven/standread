"""Transfer lifecycle tests."""

from __future__ import annotations

import pytest
from hypothesis import given
from hypothesis import strategies as st

from nqfin.domain.enums import TransferState as S
from nqfin.domain.errors import IllegalTransitionError
from nqfin.domain.transfer import (
    LEGAL_PREDECESSORS,
    TERMINAL_STATES,
    assert_legal_transition,
    is_legal_transition,
    reachable_from,
    validate_sequence,
)


class TestLifecycle:
    def test_a_deal_starts_at_signal_detection(self):
        assert is_legal_transition(None, S.TRANSFER_SIGNAL_DETECTED)
        assert not is_legal_transition(None, S.MEDICAL_COMPLETED)

    def test_the_canonical_happy_path_validates(self):
        validate_sequence(
            [
                S.TRANSFER_SIGNAL_DETECTED,
                S.TRANSFER_NEGOTIATIONS_ACTIVE,
                S.VERBAL_AGREEMENT_REACHED,
                S.PERSONAL_TERMS_AGREED,
                S.CLUB_AGREEMENT_REACHED,
                S.MEDICAL_SCHEDULED,
                S.MEDICAL_COMPLETED,
                S.DOCUMENTS_SIGNED,
                S.REGISTRATION_ACCEPTED,
                S.OFFICIALLY_ANNOUNCED,
            ]
        )

    def test_personal_terms_and_club_agreement_are_order_independent(self):
        """Both orders happen in reality, so both must validate."""
        validate_sequence(
            [S.TRANSFER_SIGNAL_DETECTED, S.PERSONAL_TERMS_AGREED, S.CLUB_AGREEMENT_REACHED]
        )
        validate_sequence(
            [S.TRANSFER_SIGNAL_DETECTED, S.CLUB_AGREEMENT_REACHED, S.PERSONAL_TERMS_AGREED]
        )

    def test_a_medical_reported_only_once_completed_is_accepted(self):
        validate_sequence(
            [S.TRANSFER_SIGNAL_DETECTED, S.CLUB_AGREEMENT_REACHED, S.MEDICAL_COMPLETED]
        )

    def test_registration_cannot_precede_signing(self):
        with pytest.raises(IllegalTransitionError):
            validate_sequence([S.TRANSFER_SIGNAL_DETECTED, S.REGISTRATION_ACCEPTED])

    def test_announcement_cannot_precede_documents(self):
        with pytest.raises(IllegalTransitionError):
            validate_sequence([S.TRANSFER_SIGNAL_DETECTED, S.OFFICIALLY_ANNOUNCED])


class TestCollapse:
    @given(state=st.sampled_from([s for s in S if s is not S.DEAL_COLLAPSED]))
    def test_collapse_is_reachable_from_every_other_state(self, state: S):
        assert is_legal_transition(state, S.DEAL_COLLAPSED)

    def test_a_deal_can_collapse_after_announcement(self):
        """Announced deals do fail at registration. The model must be able to
        record that rather than forcing it to be logged as a data error."""
        validate_sequence(
            [
                S.TRANSFER_SIGNAL_DETECTED,
                S.CLUB_AGREEMENT_REACHED,
                S.DOCUMENTS_SIGNED,
                S.OFFICIALLY_ANNOUNCED,
                S.DEAL_COLLAPSED,
            ]
        )

    def test_collapse_is_terminal(self):
        assert {S.DEAL_COLLAPSED} == TERMINAL_STATES
        assert reachable_from(S.DEAL_COLLAPSED) == frozenset()
        with pytest.raises(IllegalTransitionError):
            assert_legal_transition(S.DEAL_COLLAPSED, S.TRANSFER_SIGNAL_DETECTED)


class TestTableProperties:
    def test_every_state_has_a_predecessor_entry(self):
        assert set(LEGAL_PREDECESSORS) == set(S)

    @given(state=st.sampled_from(list(S)))
    def test_no_state_is_its_own_predecessor_in_practice(self, state: S):
        assert not is_legal_transition(state, state)

    @given(state=st.sampled_from(list(S)))
    def test_reachable_from_agrees_with_is_legal(self, state: S):
        assert reachable_from(state) == frozenset(s for s in S if is_legal_transition(state, s))

    def test_every_non_terminal_state_leads_somewhere(self):
        for state in S:
            if state in TERMINAL_STATES:
                continue
            assert reachable_from(state), f"{state} is a dead end"

"""Transfer deal lifecycle.

A deal is not a linear pipeline. Personal terms and club agreement genuinely
happen in either order; a medical can be scheduled before or after documents are
drafted; a signal can be detected at any point, including after a deal is
already advanced. The model therefore records legal *predecessors* per state
rather than a single chain, and skips are permitted where they occur in reality.

Collapse is reachable from every non-terminal state, and from
OFFICIALLY_ANNOUNCED as well: announced deals do occasionally fail at
registration. Treating announcement as an absorbing state would force those
cases to be recorded as data errors rather than as what they are.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from types import MappingProxyType

from nqfin.domain.enums import TransferState
from nqfin.domain.errors import IllegalTransitionError

S = TransferState

#: States from which each state may be entered. A state absent from another's
#: predecessor set cannot be reached from it, in one step or by skipping.
LEGAL_PREDECESSORS: Mapping[TransferState, frozenset[TransferState]] = MappingProxyType(
    {
        S.TRANSFER_SIGNAL_DETECTED: frozenset(),
        S.TRANSFER_NEGOTIATIONS_ACTIVE: frozenset({S.TRANSFER_SIGNAL_DETECTED}),
        S.VERBAL_AGREEMENT_REACHED: frozenset(
            {S.TRANSFER_SIGNAL_DETECTED, S.TRANSFER_NEGOTIATIONS_ACTIVE}
        ),
        # Personal terms and club agreement are independent negotiations run in
        # parallel, so each accepts the other as a predecessor.
        S.PERSONAL_TERMS_AGREED: frozenset(
            {
                S.TRANSFER_SIGNAL_DETECTED,
                S.TRANSFER_NEGOTIATIONS_ACTIVE,
                S.VERBAL_AGREEMENT_REACHED,
                S.CLUB_AGREEMENT_REACHED,
            }
        ),
        S.CLUB_AGREEMENT_REACHED: frozenset(
            {
                S.TRANSFER_SIGNAL_DETECTED,
                S.TRANSFER_NEGOTIATIONS_ACTIVE,
                S.VERBAL_AGREEMENT_REACHED,
                S.PERSONAL_TERMS_AGREED,
            }
        ),
        S.MEDICAL_SCHEDULED: frozenset(
            {S.VERBAL_AGREEMENT_REACHED, S.PERSONAL_TERMS_AGREED, S.CLUB_AGREEMENT_REACHED}
        ),
        S.MEDICAL_COMPLETED: frozenset(
            {
                S.MEDICAL_SCHEDULED,
                # Medicals are sometimes only reported once already completed.
                S.PERSONAL_TERMS_AGREED,
                S.CLUB_AGREEMENT_REACHED,
            }
        ),
        S.DOCUMENTS_SIGNED: frozenset(
            {
                S.MEDICAL_COMPLETED,
                S.MEDICAL_SCHEDULED,
                S.CLUB_AGREEMENT_REACHED,
                S.PERSONAL_TERMS_AGREED,
            }
        ),
        S.REGISTRATION_ACCEPTED: frozenset({S.DOCUMENTS_SIGNED}),
        S.OFFICIALLY_ANNOUNCED: frozenset({S.DOCUMENTS_SIGNED, S.REGISTRATION_ACCEPTED}),
        # Collapse is filled in below: reachable from everywhere except itself.
        S.DEAL_COLLAPSED: frozenset(set(TransferState) - {S.DEAL_COLLAPSED}),
    }
)

#: The only state with no outgoing transitions.
TERMINAL_STATES: frozenset[TransferState] = frozenset({S.DEAL_COLLAPSED})


def is_legal_transition(current: TransferState | None, target: TransferState) -> bool:
    """Whether ``target`` may be entered from ``current``.

    ``current`` is None for the first event on a deal, which may only be
    TRANSFER_SIGNAL_DETECTED or a state that accepts no predecessor.
    """
    if current is None:
        return not LEGAL_PREDECESSORS[target] or target is S.TRANSFER_SIGNAL_DETECTED
    if current in TERMINAL_STATES:
        return False
    if current == target:
        return False
    return current in LEGAL_PREDECESSORS[target]


def assert_legal_transition(current: TransferState | None, target: TransferState) -> None:
    """Raise :class:`IllegalTransitionError` if the transition is not permitted."""
    if not is_legal_transition(current, target):
        origin = current.value if current is not None else "<new deal>"
        raise IllegalTransitionError(f"transfer transition {origin} -> {target.value} is not legal")


def validate_sequence(states: Sequence[TransferState]) -> None:
    """Validate a whole observed sequence, e.g. when replaying a deal history."""
    previous: TransferState | None = None
    for state in states:
        assert_legal_transition(previous, state)
        previous = state


def reachable_from(current: TransferState | None) -> frozenset[TransferState]:
    """Every state legally enterable in one step from ``current``."""
    return frozenset(s for s in TransferState if is_legal_transition(current, s))

"""Transfer lifecycle endpoints."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends

from nqfin.api.schemas import TransferSequenceRequest, TransferSequenceResponse
from nqfin.auth.dependencies import requires
from nqfin.auth.policy import Operation
from nqfin.auth.principal import Principal
from nqfin.domain.enums import TransferState
from nqfin.domain.errors import IllegalTransitionError
from nqfin.domain.transfer import reachable_from, validate_sequence

router = APIRouter()

ReadDep = Annotated[Principal, Depends(requires(Operation.READ))]


@router.get("/transfers/states", response_model=list[TransferState])
def list_states(_principal: ReadDep) -> list[TransferState]:
    return list(TransferState)


@router.get("/transfers/states/{state}/next", response_model=list[TransferState])
def next_states(state: TransferState, _principal: ReadDep) -> list[TransferState]:
    return sorted(reachable_from(state))


@router.post("/transfers/validate", response_model=TransferSequenceResponse)
def validate(payload: TransferSequenceRequest, _principal: ReadDep) -> TransferSequenceResponse:
    """Validate an observed deal history.

    Returns a structured answer rather than an error status: an invalid
    sequence is a normal editorial finding, not a client fault.
    """
    try:
        validate_sequence(list(payload.states))
    except IllegalTransitionError as exc:
        return TransferSequenceResponse(valid=False, error=str(exc))
    last = payload.states[-1] if payload.states else None
    return TransferSequenceResponse(
        valid=True, next_legal_states=tuple(sorted(reachable_from(last)))
    )

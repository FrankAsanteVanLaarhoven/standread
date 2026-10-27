"""FastAPI authentication and authorisation wiring.

Authentication resolves the bearer credential into a `Principal`. Authorisation
is applied per route with an explicit `Operation`, so reading a route signature
tells you what it is permitted to do without tracing into the handler.

The credential type is chosen by *shape*, not by a header the caller controls:
values beginning ``nqf_`` are service keys, everything else is treated as a
JWT. Letting a caller declare its own credential type is an invitation to
confuse the two.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from nqfin.auth.audit import AuditLog, AuditOutcome
from nqfin.auth.keys import AuthenticationError, authenticate_key, looks_like_api_key
from nqfin.auth.oidc import verify_token
from nqfin.auth.policy import AuthorizationError, Operation, authorize
from nqfin.auth.principal import Principal
from nqfin.domain.enums import TruthStatus
from nqfin.persistence.unit_of_work import PersistenceUnavailableError

#: auto_error=False so a missing header produces our own 401 shape rather than
#: FastAPI's, keeping every error response in this service consistent.
_bearer = HTTPBearer(auto_error=False, scheme_name="ServiceKeyOrOIDC")


def authenticate(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> Principal:
    """Resolve the bearer credential into a principal.

    Raises:
        AuthenticationError: when absent, malformed, unknown, or expired.
    """
    if credentials is None or not credentials.credentials:
        raise AuthenticationError("missing credential")

    state = request.app.state.nqfin
    now: datetime = state.clock()
    presented = credentials.credentials

    if looks_like_api_key(presented):
        return authenticate_key(presented, state.api_keys, now)

    if state.oidc is None:
        raise AuthenticationError("invalid credential")
    return verify_token(presented, state.oidc)


PrincipalDep = Depends(authenticate)


def requires(
    operation: Operation,
    *,
    subject_param: str | None = None,
) -> Callable[..., Principal]:
    """Build a dependency enforcing ``operation`` and writing an audit record.

    ``subject_param`` names a path parameter to record as the subject of the
    act, so an audit entry points at the claim or evidence it concerned.

    Status-graded operations (transitions) are authorised inside the handler,
    where the target status is known; this dependency still enforces the base
    requirement, so a caller without TRANSITION never reaches the handler.
    """

    def dependency(request: Request, principal: Principal = PrincipalDep) -> Principal:
        state = request.app.state.nqfin
        audit: AuditLog = state.audit
        subject = request.path_params.get(subject_param) if subject_param else None
        try:
            authorize(principal, operation)
        except AuthorizationError as exc:
            audit.record(
                principal,
                operation,
                AuditOutcome.DENIED,
                state.clock(),
                subject_id=str(subject) if subject is not None else None,
                detail=str(exc),
            )
            raise
        if operation is not Operation.READ and state.engine is None:
            # Authorisation first, configuration second. A caller who may not
            # perform this act at all should be told that and nothing else — the
            # deployment's storage arrangement is not their business, and a 503
            # here would answer "are you configured?" for anyone who asked.
            #
            # Checked before the handler runs, so a write is refused rather than
            # applied to memory and then found to be unpersistable.
            raise PersistenceUnavailableError(
                "no durable store is configured; this deployment cannot accept a write it "
                "would not survive a restart"
            )
        return principal

    return dependency


def authorize_transition(
    request: Request, principal: Principal, target: TruthStatus, subject_id: str
) -> None:
    """Authorise a status change once the target is known, and audit it.

    Separate from `requires` because the scope needed depends on where the
    claim is going: promoting to CONFIRMED_FACT or FALSE_OR_MANIPULATED demands
    editorial authority that an ordinary transition does not.
    """
    state = request.app.state.nqfin
    audit: AuditLog = state.audit
    try:
        authorize(principal, Operation.TRANSITION_CLAIM, target)
    except AuthorizationError as exc:
        audit.record(
            principal,
            Operation.TRANSITION_CLAIM,
            AuditOutcome.DENIED,
            state.clock(),
            subject_id=subject_id,
            detail=str(exc),
        )
        raise


def record_success(
    request: Request,
    principal: Principal,
    operation: Operation,
    subject_id: str | None,
    detail: str = "",
) -> None:
    """Write the permitted-outcome audit record for a completed act.

    **In-memory only.** Every write route now persists its own rows and its own
    audit row in one transaction (:mod:`nqfin.api.persistence`), so nothing here
    touches storage. This remains for the paths that record an outcome without
    creating a durable act of their own.

    It briefly did persist, as a full-state sync after each request — correct,
    and the wrong shape: the cost of recording one source grew with the size of
    the graph. `tests/invariants/test_write_boundary.py` asserts no route can
    reach a full-state dump again.
    """
    state = request.app.state.nqfin
    audit: AuditLog = state.audit
    audit.record(principal, operation, AuditOutcome.PERMITTED, state.clock(), subject_id, detail)

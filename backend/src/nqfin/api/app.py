"""FastAPI application.

Domain, authentication and authorisation errors are translated to HTTP here and
nowhere else. Handlers stay free of status codes and the mapping is auditable in
one place, which matters because the distinctions carry meaning clients act on:

* **401** — we do not know who you are.
* **403** — we know who you are and you may not do this.
* **409** — that is not a legal move.
* **422** — that move is legal but the evidence has not earned it.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy import Engine

from nqfin import __version__
from nqfin.api.deps import AppState
from nqfin.api.idempotency import IdempotencyStore
from nqfin.api.routers import (
    customer_intelligence,
    customers,
    graph_router,
    ingestion,
    intelligence,
    match,
    transfers,
)
from nqfin.api.routers import entities as entities_router
from nqfin.api.schemas import ErrorOut
from nqfin.auth.audit import AuditLog
from nqfin.auth.keys import ApiKeyStore, AuthenticationError
from nqfin.auth.oidc import OidcConfig
from nqfin.auth.policy import AuthorizationError
from nqfin.customers.delivery import EmailDelivery
from nqfin.domain.errors import (
    AppendOnlyViolationError,
    CyclicProvenanceError,
    EvidenceRequirementError,
    IdentityDecisionError,
    IllegalTransitionError,
    NQFinError,
    UnknownNodeError,
)
from nqfin.domain.graph import ProvenanceGraph
from nqfin.entities.registry import EntityRegistry
from nqfin.persistence.unit_of_work import PersistenceUnavailableError
from nqfin.relationships.projection import ProjectionBuild

#: Domain error to HTTP status. Anything unlisted is a 500, deliberately: an
#: unmapped domain error is a gap in this table, not a client problem.
_STATUS_BY_ERROR: dict[type[NQFinError], int] = {
    AuthenticationError: 401,
    AuthorizationError: 403,
    UnknownNodeError: 404,
    AppendOnlyViolationError: 409,
    IllegalTransitionError: 409,
    CyclicProvenanceError: 409,
    IdentityDecisionError: 409,
    EvidenceRequirementError: 422,
}


def create_app(
    graph: ProvenanceGraph | None = None,
    clock: Callable[[], datetime] | None = None,
    api_keys: ApiKeyStore | None = None,
    oidc: OidcConfig | None = None,
    audit: AuditLog | None = None,
    entities: EntityRegistry | None = None,
    projection: ProjectionBuild | None = None,
    idempotency: IdempotencyStore | None = None,
    engine: Engine | None = None,
    customer_secret: bytes | None = None,
    email_delivery: EmailDelivery | None = None,
    secure_cookies: bool = False,
) -> FastAPI:
    app = FastAPI(
        title="NQ-FIN Evidence API",
        version=__version__,
        description=(
            "Provenance and truth-status core of the NavaQuant Football "
            "Intelligence Network. Every claim carries the evidence chain that "
            "produced it and the reasons it does or does not qualify for "
            "promotion. Every write is attributed to an authenticated actor."
        ),
    )
    app.state.nqfin = AppState(
        graph=graph,
        clock=clock,
        api_keys=api_keys,
        oidc=oidc,
        audit=audit,
        entities=entities,
        projection=projection,
        idempotency=idempotency,
        engine=engine,
        customer_secret=customer_secret,
        email_delivery=email_delivery,
        secure_cookies=secure_cookies,
    )

    @app.exception_handler(PersistenceUnavailableError)
    async def _no_store(_request: Request, exc: PersistenceUnavailableError) -> JSONResponse:
        """503, not 500. The deployment is misconfigured, not broken.

        A client that retries against a correctly configured instance succeeds,
        and one that does not should learn the difference from the status code.
        """
        return JSONResponse(
            status_code=503,
            content={"detail": {"code": "PERSISTENCE_UNAVAILABLE", "detail": str(exc)}},
        )

    @app.exception_handler(NQFinError)
    async def _domain_error_handler(_request: Request, exc: NQFinError) -> JSONResponse:
        status_code = next(
            (code for kind, code in _STATUS_BY_ERROR.items() if isinstance(exc, kind)), 500
        )
        reasons = tuple(getattr(exc, "reasons", ()) or ())
        payload = ErrorOut(error=type(exc).__name__, detail=str(exc), reasons=reasons)
        headers = (
            # Required by RFC 9110 for a 401; without it a client cannot tell
            # what kind of credential to present.
            {"WWW-Authenticate": 'Bearer realm="nqfin"'} if status_code == 401 else None
        )
        return JSONResponse(status_code=status_code, content=payload.model_dump(), headers=headers)

    @app.get("/health", tags=["ops"])
    async def health() -> dict[str, str]:
        """Unauthenticated by design: a liveness probe that needs a credential
        fails for the wrong reasons during an incident."""
        return {"status": "ok", "version": __version__}

    app.include_router(graph_router.router, tags=["evidence"])
    app.include_router(transfers.router, tags=["transfers"])
    app.include_router(entities_router.router, tags=["entities"])
    app.include_router(intelligence.router)
    app.include_router(ingestion.router)
    app.include_router(customers.router)
    app.include_router(customer_intelligence.router)
    app.include_router(match.router)
    return app


app = create_app()

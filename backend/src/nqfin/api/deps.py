"""Application wiring.

Held in a container rather than module-level globals so tests get a clean
instance per app and a future multi-tenant deployment has an obvious seam.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy import Engine

from nqfin.api.idempotency import IdempotencyStore
from nqfin.auth.audit import AuditLog
from nqfin.auth.keys import ApiKeyStore
from nqfin.auth.oidc import OidcConfig
from nqfin.customers.delivery import EmailDelivery, RecordingDelivery
from nqfin.customers.providers import TokenVault
from nqfin.customers.security import new_secret
from nqfin.domain.graph import ProvenanceGraph
from nqfin.entities.registry import EntityRegistry
from nqfin.relationships.projection import ProjectionBuild


class AppState:
    """Objects a request handler needs.

    ``clock`` is injected so tests get deterministic timestamps and confidence
    scoring never reads a hidden global clock.

    ``oidc`` is optional. A deployment serving only machine callers has no
    identity provider, and in that configuration a JWT is simply not a valid
    credential rather than a half-checked one.
    """

    def __init__(
        self,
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
        token_vault: TokenVault | None = None,
        email_delivery: EmailDelivery | None = None,
        secure_cookies: bool = False,
    ) -> None:
        self.graph = graph if graph is not None else ProvenanceGraph()
        self.clock = clock if clock is not None else (lambda: datetime.now(UTC))
        self.api_keys = api_keys if api_keys is not None else ApiKeyStore()
        self.oidc = oidc
        self.audit = audit if audit is not None else AuditLog()
        self.entities = entities if entities is not None else EntityRegistry()
        self.customer_secret = customer_secret if customer_secret is not None else new_secret()
        """Server secret for deriving CSRF tokens from session tokens.

        From configuration in a deployment, generated per process otherwise —
        which means a restart invalidates in-flight CSRF tokens rather than
        accepting one minted by a process that is gone. That is the safe
        direction to be wrong in."""

        self.token_vault: TokenVault = (
            token_vault if token_vault is not None else TokenVault(TokenVault.generate_key())
        )
        """Encrypts delegated provider tokens at rest. A generated key means a
        restart cannot read what the previous process sealed — correct for a
        test, and the reason a deployment must supply one."""

        self.email_delivery: EmailDelivery = (
            email_delivery if email_delivery is not None else RecordingDelivery()
        )
        """Where verification and reset links go. The only component ever handed
        a raw token — never a log, never an audit row, never a response."""

        self.secure_cookies = secure_cookies
        """Whether session cookies carry `Secure`. False only for local HTTP
        development; a deployment sets it, and the flag exists so that choice is
        explicit rather than inferred from a hostname."""

        self.engine = engine
        """The durable store. ``None`` only in a deployment that has none.

        The database is the source of durable state; this graph and registry are
        a reconstructable operational representation of it, and the projection is
        a disposable materialisation of both. Structured writes refuse rather
        than proceed when this is absent — a server that accepted them and held
        them nowhere would answer exactly like a working one until the next
        restart."""

        self.idempotency = idempotency if idempotency is not None else IdempotencyStore()
        """Completed writes, keyed by client-supplied idempotency key.

        In memory, so it does not survive a restart and is not shared between
        processes. A retry crossing either boundary falls through to a normal
        write; that limit is a property of the reference store rather than of
        the contract, and is recorded rather than papered over."""

        self.projection = projection
        """The materialised relationship projection a read request serves from.

        ``None`` until a build has been supplied. Requests that need one fail
        with ``PROJECTION_SNAPSHOT_UNAVAILABLE`` rather than building one:
        rebuilding inside a request would make the answer depend on resolution
        state and wall-clock decay at read time, so two readers a second apart
        would get different edges with nothing in either response saying why."""


def get_state(request: Request) -> AppState:
    state: AppState = request.app.state.nqfin
    return state


def get_graph(request: Request) -> ProvenanceGraph:
    return get_state(request).graph

"""The deployable application, resolved from configuration.

``create_app()`` takes its collaborators as arguments, which is right for tests
and wrong for a deployment: it produces a server with no credentials, so every
write returns 401 and nothing can issue the first key. That gap is what
``nqfin admin bootstrap`` closes, and this module is the other half — the server
reading the same store the command wrote to.

One configuration source, ``NQFIN_DATABASE_URL``, shared with the CLI and with
Alembic. A bootstrap that landed in one store while the API served from another
would look like a broken credential rather than a misconfiguration.

**Startup either reconstructs the deployment or refuses to start.** There is no
third behaviour, and the reason is that the third behaviour is the dangerous
one: a server that failed to read its store and started anyway is
indistinguishable from a genuinely empty deployment. It answers every read with
"nothing recorded", which this product renders as *absence of a record is not
evidence that none exists* — a sentence that is true of an empty graph and a lie
about a graph that failed to load. Then the first write commits into a database
whose contents the process does not know about.

The relationship projection is built **once at startup** and held. Requests
never build one: rebuilding inside a read would make the answer depend on
resolution state and wall-clock decay at read time.
"""

from __future__ import annotations

import os
from datetime import UTC, datetime
from typing import Any

from fastapi import FastAPI
from sqlalchemy import create_engine, event, inspect
from sqlalchemy.engine import Engine
from sqlalchemy.exc import SQLAlchemyError

from nqfin.api.app import create_app
from nqfin.customers.delivery import EmailDelivery, RecordingDelivery, SmtpDelivery, SmtpSettings
from nqfin.persistence.auth_store import load_api_keys, load_audit
from nqfin.persistence.entity_store import load_registry
from nqfin.persistence.store import load_graph
from nqfin.persistence.tables import claims_table, entity_mentions_table
from nqfin.relationships.projection import build_relationship_projection

DATABASE_URL_ENV = "NQFIN_DATABASE_URL"

#: SMTP configuration. All-or-nothing: a partially configured transport is a
#: deployment that believes it sends email and does not.
SMTP_HOST_ENV = "NQFIN_SMTP_HOST"
SMTP_PORT_ENV = "NQFIN_SMTP_PORT"
SMTP_SENDER_ENV = "NQFIN_SMTP_SENDER"
SMTP_USERNAME_ENV = "NQFIN_SMTP_USERNAME"
SMTP_PASSWORD_ENV = "NQFIN_SMTP_PASSWORD"  # noqa: S105 — the variable name, not a secret
SMTP_STARTTLS_ENV = "NQFIN_SMTP_STARTTLS"
#: Where a member follows a verification or reset link back to.
PUBLIC_BASE_URL_ENV = "NQFIN_PUBLIC_BASE_URL"


def _delivery_from_env() -> EmailDelivery:
    """The email transport, or an honest recorder.

    Returns a real transport only when the host, sender and public base URL are
    all present. A half-configured deployment gets the recorder rather than a
    transport that fails on every send, because the recorder reports
    ``reaches_a_real_inbox is False`` and the product then tells members the
    truth instead of directing them to an inbox nothing was sent to.

    Deliberately not fatal. A deployment that can serve the graph but cannot yet
    send email is a real intermediate state; refusing to start would be worse
    than starting and saying so.
    """
    host = os.environ.get(SMTP_HOST_ENV)
    sender = os.environ.get(SMTP_SENDER_ENV)
    base_url = os.environ.get(PUBLIC_BASE_URL_ENV)
    if not (host and sender and base_url):
        return RecordingDelivery()

    return SmtpDelivery(
        SmtpSettings(
            host=host,
            port=int(os.environ.get(SMTP_PORT_ENV, "587")),
            sender=sender,
            base_url=base_url,
            username=os.environ.get(SMTP_USERNAME_ENV),
            password=os.environ.get(SMTP_PASSWORD_ENV),
            start_tls=os.environ.get(SMTP_STARTTLS_ENV, "true").lower() != "false",
        )
    )


class ConfigurationError(RuntimeError):
    """Raised when the deployment is not configured. Never guessed around."""


class StateLoadError(RuntimeError):
    """Raised when the store exists but could not be reconstructed.

    Distinct from :class:`ConfigurationError` because the operator response
    differs: one is a missing environment variable, the other is a database that
    is present, reachable, and not what this version of the code can read.
    Starting anyway is not an option — see the module docstring.
    """


def _engine_for(url: str) -> Engine:
    engine = create_engine(url)

    if engine.dialect.name == "sqlite":
        # SQLite ignores foreign keys unless asked, per connection. Every
        # constraint protecting a proposition endpoint from pointing at a
        # mention nobody stored would otherwise be decorative — and the failure
        # it prevents is silent, which is why it is worth a connect hook.
        @event.listens_for(engine, "connect")
        def _enable_foreign_keys(dbapi_connection: Any, _record: Any) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


def create() -> FastAPI:
    """Build the application from the configured store.

    Fails loudly on missing configuration, on an unmigrated store, and on a
    store that will not load. Falling back to an in-memory graph would produce a
    server that starts, answers, and silently holds none of the deployment's
    data — the worst of the available outcomes.
    """
    url = os.environ.get(DATABASE_URL_ENV)
    if not url:
        raise ConfigurationError(
            f"{DATABASE_URL_ENV} is not set. Run `nqfin admin bootstrap --database-url ...` "
            "first, then start the server against the same store."
        )

    engine = _engine_for(url)

    inspector = inspect(engine)
    missing = {claims_table.name, entity_mentions_table.name} - set(inspector.get_table_names())
    if missing:
        # An unmigrated database is empty in exactly the way a new deployment is
        # empty, and the two need different actions. Naming the tables tells an
        # operator which it is.
        raise StateLoadError(
            f"the store at this URL is missing {sorted(missing)}. Run `alembic upgrade head` "
            "against it before starting the server; an unmigrated database and an empty "
            "deployment look identical from inside the application."
        )

    try:
        with engine.connect() as conn:
            graph = load_graph(conn)
            registry = load_registry(conn)
            api_keys = load_api_keys(conn)
            audit = load_audit(conn)
    except (SQLAlchemyError, ValueError) as error:
        raise StateLoadError(
            f"the store at this URL could not be reconstructed: {error}. Refusing to start "
            "with an empty graph — a server that failed to load and started anyway answers "
            "every read as though the deployment held nothing."
        ) from error

    projection = build_relationship_projection(
        graph, resolutions=registry.canonical_by_mention(), now=datetime.now(UTC)
    )
    return create_app(
        graph=graph,
        api_keys=api_keys,
        audit=audit,
        entities=registry,
        projection=projection,
        engine=engine,
        email_delivery=_delivery_from_env(),
    )

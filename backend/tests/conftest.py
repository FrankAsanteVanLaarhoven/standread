"""Shared builders.

Tests construct domain objects through these helpers so that adding a required
field to a model breaks one file rather than forty.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import Engine, create_engine, event
from sqlalchemy.pool import StaticPool

from nqfin.api.app import create_app
from nqfin.auth.audit import AuditLog
from nqfin.auth.keys import ApiKeyStore, issue_key
from nqfin.auth.scopes import Role
from nqfin.domain.enums import (
    EvidenceKind,
    PublicationPermission,
    SourceDirectness,
    Stance,
    TruthStatus,
)
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import EvidenceId, OrganisationId, PrincipalId, SourceId
from nqfin.domain.models import Assertion, Claim, Evidence, Source
from nqfin.persistence.store import create_schema

T0 = datetime(2026, 1, 15, 12, 0, tzinfo=UTC)


def make_source(
    name: str = "Source",
    *,
    directness: SourceDirectness = SourceDirectness.INDIRECT,
    organisation_id: str | None = None,
    root_source_id: SourceId | None = None,
    reliability_prior: float = 0.5,
    protected: bool = False,
) -> Source:
    return Source(
        display_name=name,
        directness=directness,
        organisation_id=OrganisationId(organisation_id) if organisation_id else None,
        root_source_id=root_source_id,
        reliability_prior=reliability_prior,
        protected=protected,
        created_at=T0,
    )


def make_evidence(
    source: Source,
    *,
    kind: EvidenceKind = EvidenceKind.PUBLISHED_REPORT,
    summary: str = "evidence",
    derived_from: tuple[EvidenceId, ...] = (),
    permission: PublicationPermission = PublicationPermission.PUBLISHABLE,
    obtained_at: datetime | None = None,
) -> Evidence:
    return Evidence(
        kind=kind,
        source_id=source.id,
        summary=summary,
        derived_from=derived_from,
        permission=permission,
        obtained_at=obtained_at or T0,
        created_at=obtained_at or T0,
    )


def make_claim(statement: str = "a claim", status: TruthStatus = TruthStatus.UNRESOLVED) -> Claim:
    return Claim(statement=statement, status=status, created_at=T0)


def attach(
    graph: ProvenanceGraph,
    claim: Claim,
    evidence: Evidence,
    stance: Stance = Stance.SUPPORTS,
    at: datetime | None = None,
) -> Assertion:
    return graph.add_assertion(
        Assertion(
            claim_id=claim.id,
            evidence_id=evidence.id,
            stance=stance,
            asserted_at=at or T0,
        )
    )


@pytest.fixture
def graph() -> ProvenanceGraph:
    return ProvenanceGraph()


@pytest.fixture
def now() -> datetime:
    return T0 + timedelta(hours=1)


@dataclass
class AuthEnv:
    """An app wired with one API key per role, its audit log, and its store."""

    app: object
    api_keys: ApiKeyStore
    audit: AuditLog
    tokens: dict[Role, str]
    engine: Engine

    def headers(self, role: Role) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.tokens[role]}"}


def memory_engine() -> Engine:
    """A real database that happens to live in memory.

    ``StaticPool`` keeps every connection on the same SQLite instance; without
    it each ``engine.begin()`` would open a fresh, empty database and every
    durability assertion would pass by writing to nothing.

    Foreign keys are enabled explicitly. SQLite ignores them by default, so a
    proposition endpoint pointing at a mention that was never stored would
    insert cleanly — and the constraint that catches a write-ordering bug would
    be decorative.
    """
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def _enable_foreign_keys(dbapi_connection, _record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    create_schema(engine)
    return engine


def build_auth_env(clock_at: datetime | None = None, *, engine: Engine | None = None) -> AuthEnv:
    """Build an app with a working credential for every role, over a real store.

    The store is real rather than mocked. Structured writes refuse without one,
    which is the point: a deployment that accepted them and held them nowhere
    would answer exactly like a working one until the next restart.
    """
    now = clock_at or (T0 + timedelta(hours=1))
    store = ApiKeyStore()
    audit = AuditLog()
    tokens: dict[Role, str] = {}
    for role in Role:
        issued = issue_key(
            actor_id=PrincipalId(f"svc:{role.value}"),
            display_name=f"{role.value} service",
            roles=frozenset({role}),
            now=now,
        )
        store.add(issued.record)
        tokens[role] = issued.plaintext
    engine = engine if engine is not None else memory_engine()
    app = create_app(clock=lambda: now, api_keys=store, audit=audit, engine=engine)
    return AuthEnv(app=app, api_keys=store, audit=audit, tokens=tokens, engine=engine)

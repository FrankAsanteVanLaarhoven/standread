"""Round-trip for credentials and the audit log."""

from __future__ import annotations

from datetime import timedelta

import pytest
from sqlalchemy import create_engine

from nqfin.auth.audit import AuditLog, AuditOutcome
from nqfin.auth.keys import ApiKeyStore, AuthenticationError, authenticate_key, issue_key
from nqfin.auth.policy import Operation
from nqfin.auth.principal import Principal, PrincipalKind
from nqfin.auth.scopes import Role
from nqfin.domain.ids import PrincipalId
from nqfin.persistence.auth_store import (
    dump_api_keys,
    dump_audit,
    load_api_keys,
    load_audit,
)
from nqfin.persistence.store import create_schema
from tests.conftest import T0


@pytest.fixture
def engine():  # type: ignore[no-untyped-def]
    engine = create_engine("sqlite+pysqlite:///:memory:")
    create_schema(engine)
    return engine


class TestKeyPersistence:
    def test_a_reloaded_key_still_authenticates(self, engine):
        store = ApiKeyStore()
        issued = issue_key(PrincipalId("svc:a"), "adapter", frozenset({Role.INGESTOR}), T0)
        store.add(issued.record)

        with engine.begin() as conn:
            dump_api_keys(store, conn)
        with engine.connect() as conn:
            restored = load_api_keys(conn)

        principal = authenticate_key(issued.plaintext, restored, T0)
        assert principal.actor_id == "svc:a"
        assert principal.roles == {Role.INGESTOR}

    def test_revocation_survives_a_reload(self, engine):
        """The failure this guards against: a revoked credential coming back
        to life after a restart."""
        store = ApiKeyStore()
        issued = issue_key(PrincipalId("svc:a"), "adapter", frozenset({Role.EDITOR}), T0)
        store.add(issued.record)
        store.revoke(issued.record.key_id, T0 + timedelta(minutes=5))

        with engine.begin() as conn:
            dump_api_keys(store, conn)
        with engine.connect() as conn:
            restored = load_api_keys(conn)

        with pytest.raises(AuthenticationError):
            authenticate_key(issued.plaintext, restored, T0 + timedelta(hours=1))

    def test_expiry_survives_a_reload(self, engine):
        store = ApiKeyStore()
        issued = issue_key(
            PrincipalId("svc:a"),
            "adapter",
            frozenset({Role.READER}),
            T0,
            expires_at=T0 + timedelta(days=1),
        )
        store.add(issued.record)

        with engine.begin() as conn:
            dump_api_keys(store, conn)
        with engine.connect() as conn:
            restored = load_api_keys(conn)

        assert authenticate_key(issued.plaintext, restored, T0)
        with pytest.raises(AuthenticationError):
            authenticate_key(issued.plaintext, restored, T0 + timedelta(days=2))

    def test_dumping_twice_is_idempotent(self, engine):
        store = ApiKeyStore()
        issued = issue_key(PrincipalId("svc:a"), "adapter", frozenset({Role.READER}), T0)
        store.add(issued.record)
        with engine.begin() as conn:
            dump_api_keys(store, conn)
        with engine.begin() as conn:
            dump_api_keys(store, conn)
        with engine.connect() as conn:
            assert len(load_api_keys(conn).all_records()) == 1


class TestAuditPersistence:
    def test_events_round_trip_with_outcomes_intact(self, engine):
        log = AuditLog()
        principal = Principal(
            actor_id=PrincipalId("svc:editor"),
            kind=PrincipalKind.SERVICE,
            display_name="editor",
            roles=frozenset({Role.EDITOR}),
            credential_id="key-1",
        )
        log.record(principal, Operation.CREATE_CLAIM, AuditOutcome.PERMITTED, T0, "clm_1")
        log.record(
            principal,
            Operation.TRANSITION_CLAIM,
            AuditOutcome.DENIED,
            T0 + timedelta(seconds=1),
            "clm_1",
            "not permitted",
        )

        with engine.begin() as conn:
            dump_audit(log, conn)
        with engine.connect() as conn:
            restored = load_audit(conn)

        assert len(restored.events()) == 2
        assert len(restored.denials()) == 1
        assert restored.for_subject("clm_1")[0].operation is Operation.CREATE_CLAIM
        assert restored.for_actor(PrincipalId("svc:editor"))

    def test_appending_twice_does_not_duplicate(self, engine):
        log = AuditLog()
        principal = Principal(
            actor_id=PrincipalId("svc:a"),
            kind=PrincipalKind.SERVICE,
            display_name="a",
            roles=frozenset({Role.READER}),
            credential_id="key-1",
        )
        log.record(principal, Operation.READ, AuditOutcome.PERMITTED, T0)
        with engine.begin() as conn:
            dump_audit(log, conn)
        with engine.begin() as conn:
            dump_audit(log, conn)
        with engine.connect() as conn:
            assert len(load_audit(conn).events()) == 1

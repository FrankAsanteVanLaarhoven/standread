"""Creating the first administrator: once, atomically, without leaking the key.

Until this existed the shipped server had no usable credential and no way to
get one — every write returned 401 and the only working path was a test
fixture. The danger in fixing that is a command that mints administrators more
than once, or leaves the secret somewhere it can be recovered.
"""

from __future__ import annotations

import json
import logging
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, insert, select
from sqlalchemy.exc import IntegrityError

from nqfin.admin.bootstrap import (
    BOOTSTRAP_ROLE,
    BootstrapError,
    BootstrapRefusedError,
    already_bootstrapped,
    bootstrap_admin,
)
from nqfin.admin.cli import main
from nqfin.api.app import create_app
from nqfin.auth.keys import KEY_PREFIX, hash_secret, parse_key
from nqfin.auth.scopes import Role, Scope, scopes_for
from nqfin.persistence.auth_store import load_api_keys, load_audit
from nqfin.persistence.store import create_schema
from nqfin.persistence.tables import admin_bootstrap_table, api_keys_table, audit_events_table

NOW = datetime(2026, 8, 4, 12, 0, tzinfo=UTC)


@pytest.fixture
def engine():
    engine = create_engine("sqlite+pysqlite:///:memory:")
    create_schema(engine)
    return engine


def _bootstrap(engine, **kwargs):
    defaults = {
        "principal_id": "svc:admin",
        "display_name": "NQ-FIN Administrator",
        "now": NOW,
    }
    defaults.update(kwargs)
    with engine.begin() as conn:
        return bootstrap_admin(conn, **defaults)


class TestTheHappyPath:
    def test_a_fresh_store_bootstraps(self, engine):
        result = _bootstrap(engine)
        assert result.principal_id == "svc:admin"
        assert result.api_key.startswith(KEY_PREFIX)

    def test_the_plaintext_is_never_persisted(self, engine):
        """A key recoverable from storage is a key an attacker recovers."""
        result = _bootstrap(engine)
        _, secret = parse_key(result.api_key)
        with engine.connect() as conn:
            stored = list(conn.execute(select(api_keys_table)))
            blob = " ".join(str(value) for row in stored for value in row)
        assert secret not in blob
        assert result.api_key not in blob

    def test_only_the_verifier_is_stored(self, engine):
        result = _bootstrap(engine)
        _, secret = parse_key(result.api_key)
        with engine.connect() as conn:
            row = conn.execute(select(api_keys_table)).mappings().one()
        assert row["secret_hash"] == hash_secret(secret)

    def test_the_first_administrator_gets_read_and_credential_management_only(self, engine):
        """Not editorial authority, not source protection, not publication.

        A bootstrap credential exists to create the credentials that carry
        those; granting them here would make the one key nobody chose the most
        powerful key in the system.
        """
        _bootstrap(engine)
        with engine.connect() as conn:
            roles = {Role(v) for v in conn.execute(select(api_keys_table.c.roles)).scalar_one()}
        assert roles == {BOOTSTRAP_ROLE}
        granted = scopes_for(roles)
        assert Scope.READ in granted
        assert Scope.ADMIN in granted
        assert Scope.EDITOR not in granted
        assert Scope.TRANSITION not in granted

    def test_the_audit_event_records_the_act_without_the_secret(self, engine):
        result = _bootstrap(engine)
        _, secret = parse_key(result.api_key)
        with engine.connect() as conn:
            row = conn.execute(select(audit_events_table)).mappings().one()
        assert row["operation"] == "bootstrap_admin"
        assert "INITIAL_ADMIN_BOOTSTRAP" in row["detail"]
        assert row["subject_id"] == result.key_id
        assert secret not in " ".join(str(v) for v in row.values())

    def test_the_audit_event_survives_a_reload(self, engine):
        _bootstrap(engine)
        with engine.connect() as conn:
            assert any(e.operation == "bootstrap_admin" for e in load_audit(conn).events())


class TestItRunsOnce:
    def test_a_second_bootstrap_is_refused(self, engine):
        _bootstrap(engine)
        with pytest.raises(BootstrapRefusedError) as raised:
            _bootstrap(engine, principal_id="svc:other")
        assert raised.value.code is BootstrapError.ALREADY_COMPLETED
        assert "recovery procedure" in str(raised.value)

    def test_an_existing_admin_key_counts_even_without_a_marker(self, engine):
        """A deployment predating this command already has administrators.

        Inferring freshness from one empty table while another holds admin
        credentials is how a second first-administrator gets created on a live
        system.
        """
        with engine.begin() as conn:
            conn.execute(
                insert(api_keys_table),
                [
                    {
                        "key_id": "legacy",
                        "actor_id": "svc:legacy-admin",
                        "display_name": "issued before bootstrap existed",
                        "roles": [Role.ADMIN.value],
                        "secret_hash": "x",
                        "created_at": NOW,
                        "expires_at": None,
                    }
                ],
            )
        with engine.connect() as conn:
            assert already_bootstrapped(conn)
        with pytest.raises(BootstrapRefusedError) as raised:
            _bootstrap(engine)
        assert raised.value.code is BootstrapError.ALREADY_COMPLETED

    def test_a_non_admin_key_does_not_count_as_bootstrapped(self, engine):
        """An ingestion credential is not an administrator."""
        with engine.begin() as conn:
            conn.execute(
                insert(api_keys_table),
                [
                    {
                        "key_id": "ingest",
                        "actor_id": "svc:adapter",
                        "display_name": "adapter",
                        "roles": [Role.INGESTOR.value],
                        "secret_hash": "x",
                        "created_at": NOW,
                        "expires_at": None,
                    }
                ],
            )
        with engine.connect() as conn:
            assert not already_bootstrapped(conn)
        assert _bootstrap(engine).api_key

    def test_the_marker_is_a_single_row_by_construction(self, engine):
        """The race is settled at the storage tier, not by a process flag."""
        _bootstrap(engine)
        with engine.begin() as conn, pytest.raises(IntegrityError, match=r"UNIQUE|PRIMARY"):
            conn.execute(
                insert(admin_bootstrap_table),
                [
                    {
                        "id": "singleton",
                        "principal_id": "svc:second",
                        "key_id": "k2",
                        "command_version": "bootstrap/1",
                        "recorded_at": NOW,
                    }
                ],
            )


class TestAtomicity:
    """A partial bootstrap is worse than a failed one.

    A key without an audit trail is an unaccountable credential; an audit trail
    without a key is a false record.
    """

    def _fail_at(self, engine, monkeypatch, target: str) -> None:
        import nqfin.admin.bootstrap as module

        real = module.insert
        calls = {"n": 0}

        def exploding(table):
            calls["n"] += 1
            if table.name == target:
                raise RuntimeError(f"injected failure writing {target}")
            return real(table)

        monkeypatch.setattr(module, "insert", exploding)

    @pytest.mark.parametrize("stage", ["api_keys", "audit_events"])
    def test_a_failure_after_the_marker_rolls_everything_back(self, engine, monkeypatch, stage):
        self._fail_at(engine, monkeypatch, stage)
        with pytest.raises(RuntimeError, match="injected failure"), engine.begin() as conn:
            bootstrap_admin(conn, principal_id="svc:admin", display_name="Admin", now=NOW)
        with engine.connect() as conn:
            assert conn.execute(select(admin_bootstrap_table)).first() is None
            assert conn.execute(select(api_keys_table)).first() is None
            assert conn.execute(select(audit_events_table)).first() is None

    def test_a_rolled_back_attempt_leaves_the_store_bootstrappable(self, engine, monkeypatch):
        """The failure must not poison the deployment."""
        self._fail_at(engine, monkeypatch, "audit_events")
        with pytest.raises(RuntimeError), engine.begin() as conn:
            bootstrap_admin(conn, principal_id="svc:admin", display_name="Admin", now=NOW)
        monkeypatch.undo()
        assert _bootstrap(engine).api_key


class TestValidation:
    def test_an_unqualified_principal_is_refused(self, engine):
        with pytest.raises(BootstrapRefusedError) as raised:
            _bootstrap(engine, principal_id="admin")
        assert raised.value.code is BootstrapError.INVALID_PRINCIPAL_ID

    def test_an_empty_principal_is_refused(self, engine):
        with pytest.raises(BootstrapRefusedError) as raised:
            _bootstrap(engine, principal_id="   ")
        assert raised.value.code is BootstrapError.INVALID_PRINCIPAL_ID

    def test_an_empty_display_name_is_refused(self, engine):
        with pytest.raises(BootstrapRefusedError) as raised:
            _bootstrap(engine, display_name=" ")
        assert raised.value.code is BootstrapError.INVALID_CONFIGURATION


class TestTheCredentialWorksAgainstTheLiveApp:
    def test_the_issued_key_authenticates_an_intelligence_read(self, engine):
        """The end the whole increment exists for: CLI writes, server accepts."""
        result = _bootstrap(engine)
        with engine.connect() as conn:
            store = load_api_keys(conn)
        app = create_app(api_keys=store)
        client = TestClient(app, headers={"Authorization": f"Bearer {result.api_key}"})
        assert client.get("/v1/intelligence/mentions/pending").status_code == 200

    def test_an_unrelated_key_still_fails(self, engine):
        _bootstrap(engine)
        with engine.connect() as conn:
            store = load_api_keys(conn)
        client = TestClient(create_app(api_keys=store), headers={"Authorization": "Bearer nope"})
        assert client.get("/v1/intelligence/mentions/pending").status_code == 401

    def test_the_bootstrap_principal_cannot_write_evidence(self, engine):
        """Read and credential management only. Not an editorial credential."""
        result = _bootstrap(engine)
        with engine.connect() as conn:
            store = load_api_keys(conn)
        client = TestClient(
            create_app(api_keys=store), headers={"Authorization": f"Bearer {result.api_key}"}
        )
        response = client.post("/sources", json={"display_name": "x", "directness": "direct"})
        assert response.status_code == 403


class TestTheCli:
    def _url(self, tmp_path) -> str:
        return f"sqlite+pysqlite:///{tmp_path / 'nqfin.db'}"

    def _prepare(self, url: str) -> None:
        create_schema(create_engine(url))

    def test_it_prints_the_key_once_and_says_so(self, tmp_path, capsys):
        url = self._url(tmp_path)
        self._prepare(url)
        assert main(["admin", "bootstrap", "--database-url", url]) == 0
        out = capsys.readouterr().out
        assert KEY_PREFIX in out
        assert "will not be shown again" in out

    def test_json_output_carries_only_permitted_fields(self, tmp_path, capsys):
        url = self._url(tmp_path)
        self._prepare(url)
        main(["admin", "bootstrap", "--database-url", url, "--output", "json"])
        payload = json.loads(capsys.readouterr().out)
        assert set(payload) == {"principal_id", "api_key", "shown_once"}
        assert payload["shown_once"] is True

    def test_a_second_run_exits_non_zero_with_the_code(self, tmp_path, capsys):
        url = self._url(tmp_path)
        self._prepare(url)
        main(["admin", "bootstrap", "--database-url", url])
        capsys.readouterr()
        assert main(["admin", "bootstrap", "--database-url", url]) == 1
        assert "BOOTSTRAP_ALREADY_COMPLETED" in capsys.readouterr().err

    def test_a_missing_database_url_is_a_configuration_error(self, capsys, monkeypatch):
        monkeypatch.delenv("NQFIN_DATABASE_URL", raising=False)
        assert main(["admin", "bootstrap"]) == 2
        assert "INVALID_CONFIGURATION" in capsys.readouterr().err

    def test_nothing_is_logged(self, tmp_path, caplog):
        """The secret must not reach ordinary application logging."""
        url = self._url(tmp_path)
        self._prepare(url)
        with caplog.at_level(logging.DEBUG):
            main(["admin", "bootstrap", "--database-url", url])
        assert KEY_PREFIX not in caplog.text

    def test_an_expiry_can_be_supplied(self, tmp_path, capsys):
        url = self._url(tmp_path)
        self._prepare(url)
        expires = (NOW + timedelta(days=30)).isoformat()
        assert main(["admin", "bootstrap", "--database-url", url, "--expires-at", expires]) == 0
        with create_engine(url).connect() as conn:
            assert conn.execute(select(api_keys_table.c.expires_at)).scalar_one() is not None


def test_there_is_no_http_bootstrap_route():
    """An endpoint minting an administrator without a credential mints one for
    anyone who reaches it."""
    paths = create_app().openapi()["paths"]
    assert not [p for p in paths if "bootstrap" in p.lower()]

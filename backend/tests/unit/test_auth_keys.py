"""Service credential tests."""

from __future__ import annotations

from datetime import timedelta

import pytest

from nqfin.auth.keys import (
    KEY_PREFIX,
    ApiKeyStore,
    AuthenticationError,
    authenticate_key,
    hash_secret,
    issue_key,
    looks_like_api_key,
    parse_key,
)
from nqfin.auth.principal import PrincipalKind
from nqfin.auth.scopes import Role, Scope
from nqfin.domain.ids import PrincipalId
from tests.conftest import T0


def _issue(store: ApiKeyStore, *roles: Role, expires_at=None):  # type: ignore[no-untyped-def]
    issued = issue_key(
        PrincipalId("svc:test"), "test service", frozenset(roles), T0, expires_at=expires_at
    )
    store.add(issued.record)
    return issued


class TestIssuance:
    def test_a_key_is_prefixed_for_secret_scanners(self):
        issued = _issue(ApiKeyStore(), Role.INGESTOR)
        assert issued.plaintext.startswith(KEY_PREFIX)
        assert looks_like_api_key(issued.plaintext)

    def test_the_secret_is_never_stored(self):
        issued = _issue(ApiKeyStore(), Role.INGESTOR)
        _, secret = parse_key(issued.plaintext)
        assert secret not in issued.record.secret_hash
        assert issued.record.secret_hash == hash_secret(secret)

    def test_every_key_is_unique(self):
        store = ApiKeyStore()
        keys = {_issue(store, Role.READER).plaintext for _ in range(50)}
        assert len(keys) == 50

    def test_key_id_is_a_public_handle(self):
        issued = _issue(ApiKeyStore(), Role.READER)
        key_id, _ = parse_key(issued.plaintext)
        assert key_id == issued.record.key_id


class TestParsing:
    @pytest.mark.parametrize(
        "value",
        ["", "nope", "nqf_", "nqf_abc", "nqf_.secret", "nqf_abc.", "Bearer nqf_a.b"],
    )
    def test_malformed_keys_are_rejected(self, value: str):
        with pytest.raises(AuthenticationError):
            parse_key(value)

    def test_a_jwt_is_not_mistaken_for_a_key(self):
        assert not looks_like_api_key("eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.sig")


class TestAuthentication:
    def test_a_valid_key_yields_its_principal(self):
        store = ApiKeyStore()
        issued = _issue(store, Role.EDITOR)
        principal = authenticate_key(issued.plaintext, store, T0)
        assert principal.actor_id == "svc:test"
        assert principal.kind is PrincipalKind.SERVICE
        assert principal.credential_id == issued.record.key_id
        assert principal.has(Scope.EDITOR)

    def test_an_unknown_key_id_is_refused(self):
        store = ApiKeyStore()
        with pytest.raises(AuthenticationError):
            authenticate_key(f"{KEY_PREFIX}deadbeef.whatever", store, T0)

    def test_a_wrong_secret_is_refused(self):
        store = ApiKeyStore()
        issued = _issue(store, Role.READER)
        key_id, _ = parse_key(issued.plaintext)
        with pytest.raises(AuthenticationError):
            authenticate_key(f"{KEY_PREFIX}{key_id}.wrong-secret", store, T0)

    def test_unknown_key_and_wrong_secret_are_indistinguishable(self):
        """Different messages would tell an attacker which half of a guess
        was right."""
        store = ApiKeyStore()
        issued = _issue(store, Role.READER)
        key_id, _ = parse_key(issued.plaintext)

        with pytest.raises(AuthenticationError) as unknown:
            authenticate_key(f"{KEY_PREFIX}deadbeef.x", store, T0)
        with pytest.raises(AuthenticationError) as wrong:
            authenticate_key(f"{KEY_PREFIX}{key_id}.x", store, T0)
        assert str(unknown.value) == str(wrong.value)


class TestLifecycle:
    def test_a_revoked_key_stops_working_immediately(self):
        store = ApiKeyStore()
        issued = _issue(store, Role.EDITOR)
        assert authenticate_key(issued.plaintext, store, T0)

        store.revoke(issued.record.key_id, T0)
        with pytest.raises(AuthenticationError, match="expired or revoked"):
            authenticate_key(issued.plaintext, store, T0)

    def test_an_expired_key_is_refused(self):
        store = ApiKeyStore()
        issued = _issue(store, Role.READER, expires_at=T0 + timedelta(days=1))
        assert authenticate_key(issued.plaintext, store, T0)
        with pytest.raises(AuthenticationError, match="expired or revoked"):
            authenticate_key(issued.plaintext, store, T0 + timedelta(days=2))

    def test_expiry_is_inclusive_at_the_boundary(self):
        store = ApiKeyStore()
        expiry = T0 + timedelta(days=1)
        issued = _issue(store, Role.READER, expires_at=expiry)
        with pytest.raises(AuthenticationError):
            authenticate_key(issued.plaintext, store, expiry)

    def test_revoking_an_unknown_key_is_refused(self):
        with pytest.raises(AuthenticationError):
            ApiKeyStore().revoke("nope", T0)

    def test_revocation_preserves_the_record_for_audit(self):
        """A revoked credential is still needed to interpret past audit
        entries, so revocation marks rather than deletes."""
        store = ApiKeyStore()
        issued = _issue(store, Role.EDITOR)
        store.revoke(issued.record.key_id, T0)
        record = store.get(issued.record.key_id)
        assert record is not None
        assert record.revoked_at == T0
        assert record.actor_id == issued.record.actor_id

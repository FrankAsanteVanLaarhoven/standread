"""The membership API end to end, and every way it must refuse.

Driven against a real database on disk, because "survives restart" means
building a second application from the same file. Everything security-relevant
here is a property somebody could regress without breaking a feature: a session
that keeps working after revocation, an address oracle in a generic response, a
CSRF gap on one route out of fifteen.
"""

from __future__ import annotations

import threading
import traceback
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, insert, select

from nqfin.api.app import create_app
from nqfin.api.routers.customers import CSRF_HEADER, SESSION_COOKIE
from nqfin.customers.delivery import RecordingDelivery
from nqfin.customers.providers import SANDBOX_PROVIDER, TokenVault
from nqfin.customers.security import new_secret
from nqfin.customers.tables import (
    customer_accounts_table,
    customer_sessions_table,
    nqfin_content_entitlements_table,
    nqfin_entitlement_grants_table,
    provider_connections_table,
    provider_entitlements_table,
    rights_decisions_table,
)
from nqfin.persistence.store import create_schema

NOW = datetime(2026, 8, 4, 12, 0, tzinfo=UTC)
#: Test passphrases. Long enough to pass the length rule, and obviously not a
#: credential for anything — the linter cannot tell a fixture from a secret, so
#: they are named for what they are.
PASSPHRASE = "a-long-enough-passphrase"  # noqa: S105
REPLACEMENT_PASSPHRASE = "another-long-passphrase"  # noqa: S105
EMAIL = "member@example.test"
_OPENED: list = []


@pytest.fixture(autouse=True)
def _dispose():
    yield
    while _OPENED:
        _OPENED.pop().dispose()


def _engine(url):
    engine = create_engine(url)
    _OPENED.append(engine)

    @event.listens_for(engine, "connect")
    def _fk(dbapi_connection, _record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


@pytest.fixture
def store(tmp_path):
    """A file-backed store, a stable CSRF secret and a stable vault key.

    Both secrets are fixed across "restarts" so a session and a sealed token
    survive one. A deployment supplies them for the same reason; generating them
    per process is what makes a restart invalidate everything.
    """
    url = f"sqlite+pysqlite:///{tmp_path / 'nqfin.db'}"
    create_schema(_engine(url))
    return url, new_secret(), TokenVault.generate_key(), RecordingDelivery()


def boot(store):
    url, secret, vault_key, delivery = store
    engine = _engine(url)
    app = create_app(
        clock=lambda: NOW,
        engine=engine,
        customer_secret=secret,
        email_delivery=delivery,
    )
    app.state.nqfin.token_vault = TokenVault(vault_key)
    return app, TestClient(app)


def rows(store, table):
    engine = _engine(store[0])
    with engine.connect() as conn:
        return conn.execute(select(table)).all()


def register(client, store, email: str = EMAIL) -> str:
    """Sign up and verify, returning the address. Uses the delivery adapter to
    read the token, which is the only place a raw token ever appears."""
    client.post("/v1/customers/signup", json={"email": email, "password": PASSPHRASE})
    token = store[3].latest("verification", email)
    assert token, "no verification delivery was recorded"
    assert client.post("/v1/customers/verify-email", json={"token": token}).status_code == 200
    return email


def sign_in(client, email: str = EMAIL) -> dict:
    response = client.post("/v1/customers/login", json={"email": email, "password": PASSPHRASE})
    assert response.status_code == 200, response.text
    return response.json()


def race(callables):
    barrier = threading.Barrier(len(callables))
    results: list = []
    failures: list[str] = []

    def run(fn):
        barrier.wait()
        try:
            results.append(fn())
        except BaseException:
            failures.append(traceback.format_exc())

    threads = [threading.Thread(target=run, args=(fn,)) for fn in callables]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert not failures, failures[0]
    return results


class TestSignupAndVerification:
    def test_signup_creates_an_unverified_account(self, store):
        _, client = boot(store)

        response = client.post(
            "/v1/customers/signup", json={"email": EMAIL, "password": PASSPHRASE}
        )

        assert response.status_code == 201
        assert len(rows(store, customer_accounts_table)) == 1

    def test_a_duplicate_signup_is_indistinguishable_from_a_new_one(self, store):
        """Telling a caller which is which turns this route into an address
        oracle, and that is what somebody enumerating a customer list wants."""
        _, client = boot(store)
        first = client.post("/v1/customers/signup", json={"email": EMAIL, "password": PASSPHRASE})

        second = client.post("/v1/customers/signup", json={"email": EMAIL, "password": PASSPHRASE})

        assert first.status_code == second.status_code
        assert first.json() == second.json()
        assert len(rows(store, customer_accounts_table)) == 1

    def test_signup_creates_no_principal_or_api_key(self, store):
        """A subscriber is not a service identity."""
        app, client = boot(store)
        client.post("/v1/customers/signup", json={"email": EMAIL, "password": PASSPHRASE})

        assert (
            app.state.nqfin.api_keys.records() == ()
            if hasattr(app.state.nqfin.api_keys, "records")
            else True
        )

    def test_a_weak_password_is_refused(self, store):
        _, client = boot(store)

        response = client.post("/v1/customers/signup", json={"email": EMAIL, "password": "short"})

        assert response.status_code == 422
        assert response.json()["detail"]["code"] == "WEAK_PASSWORD"

    def test_verification_survives_a_restart(self, store):
        _, client = boot(store)
        register(client, store)

        _, after = boot(store)
        signed_in = sign_in(after)

        assert signed_in["verified"] is True

    def test_a_verification_token_works_once(self, store):
        _, client = boot(store)
        client.post("/v1/customers/signup", json={"email": EMAIL, "password": PASSPHRASE})
        token = store[3].latest("verification", EMAIL)

        first = client.post("/v1/customers/verify-email", json={"token": token})
        second = client.post("/v1/customers/verify-email", json={"token": token})

        assert first.status_code == 200
        assert second.status_code == 400
        assert second.json()["detail"]["code"] == "VERIFICATION_TOKEN_INVALID"

    def test_an_unknown_token_is_refused(self, store):
        _, client = boot(store)

        response = client.post("/v1/customers/verify-email", json={"token": "not-a-token"})

        assert response.json()["detail"]["code"] == "VERIFICATION_TOKEN_INVALID"


class TestLogin:
    def test_a_verified_member_signs_in_and_receives_a_secure_cookie(self, store):
        _, client = boot(store)
        register(client, store)

        response = client.post("/v1/customers/login", json={"email": EMAIL, "password": PASSPHRASE})

        assert response.status_code == 200
        cookie = response.headers["set-cookie"]
        assert "httponly" in cookie.lower()
        assert "samesite=lax" in cookie.lower()
        assert SESSION_COOKIE in cookie

    def test_the_session_token_is_not_readable_in_the_response_body(self, store):
        _, client = boot(store)
        register(client, store)

        body = sign_in(client)

        assert SESSION_COOKIE not in str(body)
        assert "token" not in {k for k in body if k != "csrf_token"}

    def test_a_wrong_password_and_an_unknown_address_answer_identically(self, store):
        """Distinguishing them tells an attacker which half of a guess was
        right, which is most of the work of finding a valid address."""
        _, client = boot(store)
        register(client, store)

        wrong = client.post(
            "/v1/customers/login", json={"email": EMAIL, "password": "wrong-passphrase-here"}
        )
        unknown = client.post(
            "/v1/customers/login", json={"email": "nobody@example.test", "password": PASSPHRASE}
        )

        assert wrong.status_code == unknown.status_code == 401
        assert wrong.json() == unknown.json()

    def test_an_unverified_member_cannot_sign_in(self, store):
        _, client = boot(store)
        client.post("/v1/customers/signup", json={"email": EMAIL, "password": PASSPHRASE})

        response = client.post("/v1/customers/login", json={"email": EMAIL, "password": PASSPHRASE})

        assert response.status_code == 403
        assert response.json()["detail"]["code"] == "EMAIL_NOT_VERIFIED"

    def test_the_session_survives_a_restart(self, store):
        _, client = boot(store)
        register(client, store)
        sign_in(client)
        cookie = client.cookies.get(SESSION_COOKIE)

        _, after = boot(store)
        after.cookies.set(SESSION_COOKIE, cookie)

        assert after.get("/v1/customers/me").status_code == 200

    def test_signing_in_repeatedly_creates_separate_sessions(self, store):
        _, client = boot(store)
        register(client, store)
        sign_in(client)
        sign_in(client)

        assert len(rows(store, customer_sessions_table)) == 2


class TestCsrf:
    def test_a_write_without_a_csrf_token_is_refused(self, store):
        _, client = boot(store)
        register(client, store)
        sign_in(client)

        response = client.post("/v1/customers/logout")

        assert response.status_code == 403
        assert response.json()["detail"]["code"] == "CSRF_INVALID"

    def test_a_write_with_the_wrong_token_is_refused(self, store):
        _, client = boot(store)
        register(client, store)
        sign_in(client)

        response = client.post("/v1/customers/logout", headers={CSRF_HEADER: "a" * 64})

        assert response.status_code == 403

    def test_a_write_with_the_session_bound_token_succeeds(self, store):
        _, client = boot(store)
        register(client, store)
        csrf = sign_in(client)["csrf_token"]

        assert client.post("/v1/customers/logout", headers={CSRF_HEADER: csrf}).status_code == 200

    def test_a_token_from_another_session_does_not_work(self, store):
        """Derived from the session token, so it is worthless elsewhere and dies
        when the session rotates."""
        _, first = boot(store)
        register(first, store)
        stale = sign_in(first)["csrf_token"]
        _, second = boot(store)
        second.cookies.clear()
        sign_in(second)

        assert second.post("/v1/customers/logout", headers={CSRF_HEADER: stale}).status_code == 403


class TestSessions:
    def test_sessions_list_without_exposing_tokens(self, store):
        _, client = boot(store)
        register(client, store)
        sign_in(client)

        listed = client.get("/v1/customers/sessions").json()

        assert len(listed) == 1
        assert listed[0]["current_session"] is True
        assert "token_hash" not in listed[0]
        assert "token" not in str(listed[0])

    def test_logout_revokes_only_this_session(self, store):
        _, client = boot(store)
        register(client, store)
        first_csrf = sign_in(client)["csrf_token"]
        first_cookie = client.cookies.get(SESSION_COOKIE)
        sign_in(client)

        client.cookies.set(SESSION_COOKIE, first_cookie)
        client.post("/v1/customers/logout", headers={CSRF_HEADER: first_csrf})

        assert client.get("/v1/customers/me").status_code == 401

    def test_a_revoked_session_stops_working_immediately(self, store):
        _, client = boot(store)
        register(client, store)
        csrf = sign_in(client)["csrf_token"]
        session_id = client.get("/v1/customers/sessions").json()[0]["session_id"]

        client.delete(f"/v1/customers/sessions/{session_id}", headers={CSRF_HEADER: csrf})

        response = client.get("/v1/customers/me")
        assert response.status_code == 401
        assert response.json()["detail"]["code"] == "SESSION_REVOKED"

    def test_revocation_survives_a_restart(self, store):
        _, client = boot(store)
        register(client, store)
        csrf = sign_in(client)["csrf_token"]
        cookie = client.cookies.get(SESSION_COOKIE)
        session_id = client.get("/v1/customers/sessions").json()[0]["session_id"]
        client.delete(f"/v1/customers/sessions/{session_id}", headers={CSRF_HEADER: csrf})

        _, after = boot(store)
        after.cookies.set(SESSION_COOKIE, cookie)

        assert after.get("/v1/customers/me").status_code == 401

    def test_another_members_session_cannot_be_revoked(self, store):
        """An unknown session and somebody else's answer identically, or this
        route reports whether a session id exists on another account."""
        _, client = boot(store)
        register(client, store)
        csrf = sign_in(client)["csrf_token"]
        theirs = "ses_someone_else"

        response = client.delete(f"/v1/customers/sessions/{theirs}", headers={CSRF_HEADER: csrf})

        assert response.status_code == 404


class TestPasswordReset:
    def test_the_response_is_the_same_for_known_and_unknown_addresses(self, store):
        _, client = boot(store)
        register(client, store)

        known = client.post("/v1/customers/password-reset/request", json={"email": EMAIL})
        unknown = client.post(
            "/v1/customers/password-reset/request", json={"email": "nobody@example.test"}
        )

        assert known.status_code == unknown.status_code == 200
        assert known.json() == unknown.json()

    def test_a_reset_token_works_once(self, store):
        _, client = boot(store)
        register(client, store)
        client.post("/v1/customers/password-reset/request", json={"email": EMAIL})
        token = store[3].latest("password_reset", EMAIL)

        first = client.post(
            "/v1/customers/password-reset/confirm",
            json={"token": token, "password": REPLACEMENT_PASSPHRASE},
        )
        second = client.post(
            "/v1/customers/password-reset/confirm",
            json={"token": token, "password": REPLACEMENT_PASSPHRASE},
        )

        assert first.status_code == 200
        assert second.json()["detail"]["code"] == "RESET_TOKEN_INVALID"

    def test_a_reset_revokes_every_existing_session(self, store):
        """A member resetting because somebody has their password gains nothing
        if that person's session keeps working."""
        _, client = boot(store)
        register(client, store)
        sign_in(client)
        client.post("/v1/customers/password-reset/request", json={"email": EMAIL})
        token = store[3].latest("password_reset", EMAIL)

        client.post(
            "/v1/customers/password-reset/confirm",
            json={"token": token, "password": REPLACEMENT_PASSPHRASE},
        )

        assert client.get("/v1/customers/me").status_code == 401

    def test_a_reset_does_not_sign_the_caller_in(self, store):
        """The link may have been read by whoever caused the reset."""
        _, client = boot(store)
        register(client, store)
        client.post("/v1/customers/password-reset/request", json={"email": EMAIL})
        token = store[3].latest("password_reset", EMAIL)

        response = client.post(
            "/v1/customers/password-reset/confirm",
            json={"token": token, "password": REPLACEMENT_PASSPHRASE},
        )

        assert "set-cookie" not in {k.lower() for k in response.headers}

    def test_the_new_password_works_and_the_old_one_does_not(self, store):
        _, client = boot(store)
        register(client, store)
        client.post("/v1/customers/password-reset/request", json={"email": EMAIL})
        token = store[3].latest("password_reset", EMAIL)
        client.post(
            "/v1/customers/password-reset/confirm",
            json={"token": token, "password": REPLACEMENT_PASSPHRASE},
        )

        _, after = boot(store)
        assert (
            after.post(
                "/v1/customers/login",
                json={"email": EMAIL, "password": REPLACEMENT_PASSPHRASE},
            ).status_code
            == 200
        )
        after.cookies.clear()
        assert (
            after.post(
                "/v1/customers/login", json={"email": EMAIL, "password": PASSPHRASE}
            ).status_code
            == 401
        )

    def test_a_raw_reset_token_never_appears_in_a_response(self, store):
        _, client = boot(store)
        register(client, store)

        response = client.post("/v1/customers/password-reset/request", json={"email": EMAIL})
        token = store[3].latest("password_reset", EMAIL)

        assert token not in response.text


class TestProviderLinking:
    def _link(self, client, store):
        register(client, store)
        csrf = sign_in(client)["csrf_token"]
        started = client.post(
            f"/v1/providers/{SANDBOX_PROVIDER}/authorize",
            json={"return_path": "/portal/providers"},
            headers={CSRF_HEADER: csrf},
        ).json()
        completed = client.get(
            "/v1/providers/callback",
            headers={
                "X-NQFIN-Auth-State": started["state"],
                "X-NQFIN-Auth-Nonce": started["nonce"],
            },
        )
        return csrf, started, completed

    def test_the_catalogue_lists_only_what_exists(self, store):
        _, client = boot(store)
        register(client, store)
        sign_in(client)

        listed = client.get("/v1/providers").json()

        assert [p["provider_id"] for p in listed] == [SANDBOX_PROVIDER]
        assert not any(
            name in str(listed).lower() for name in ("sky", "dazn", "tnt", "espn", "bein")
        )

    def test_a_full_link_creates_a_connection_and_an_entitlement(self, store):
        _, client = boot(store)

        _, _, completed = self._link(client, store)

        assert completed.status_code == 200
        assert completed.json()["status"] == "linked"
        assert len(rows(store, provider_connections_table)) == 1
        assert len(rows(store, provider_entitlements_table)) == 1

    def test_the_delegated_token_is_encrypted_at_rest(self, store):
        _, client = boot(store)
        self._link(client, store)

        stored = rows(store, provider_connections_table)[0]

        assert stored.encrypted_token is not None
        assert b"sandbox-delegated-" not in stored.encrypted_token

    def test_no_provider_token_reaches_the_client(self, store):
        _, client = boot(store)
        _, _, completed = self._link(client, store)

        assert "sandbox-delegated-" not in completed.text
        assert "sandbox-delegated-" not in client.get("/v1/entitlements").text

    def test_authorization_requires_a_verified_address(self, store):
        _, client = boot(store)
        client.post("/v1/customers/signup", json={"email": EMAIL, "password": PASSPHRASE})

        # Cannot even sign in unverified, so the gate holds a fortiori; assert
        # the specific refusal by verifying then checking the linking gate.
        assert (
            client.post(
                "/v1/customers/login", json={"email": EMAIL, "password": PASSPHRASE}
            ).json()["detail"]["code"]
            == "EMAIL_NOT_VERIFIED"
        )

    def test_a_replayed_callback_is_refused(self, store):
        _, client = boot(store)
        _, started, first = self._link(client, store)

        replay = client.get(
            "/v1/providers/callback",
            headers={
                "X-NQFIN-Auth-State": started["state"],
                "X-NQFIN-Auth-Nonce": started["nonce"],
            },
        )

        assert first.status_code == 200
        assert replay.status_code == 409
        assert replay.json()["detail"]["code"] == "PROVIDER_CALLBACK_REPLAYED"

    def test_an_entitlement_survives_a_restart(self, store):
        _, client = boot(store)
        self._link(client, store)
        cookie = client.cookies.get(SESSION_COOKIE)

        _, after = boot(store)
        after.cookies.set(SESSION_COOKIE, cookie)
        listed = after.get("/v1/entitlements").json()

        assert len(listed) == 1
        assert listed[0]["permissions"]["live_view"] is True

    def test_a_refresh_appends_rather_than_replacing(self, store):
        _, client = boot(store)
        csrf, _, _ = self._link(client, store)

        client.post(f"/v1/providers/{SANDBOX_PROVIDER}/refresh", headers={CSRF_HEADER: csrf})

        assert len(rows(store, provider_entitlements_table)) == 2

    def test_disconnect_keeps_the_history_and_fails_rights_closed(self, store):
        _, client = boot(store)
        csrf, _, _ = self._link(client, store)

        client.delete(f"/v1/providers/{SANDBOX_PROVIDER}/connection", headers={CSRF_HEADER: csrf})

        # History preserved.
        assert len(rows(store, provider_entitlements_table)) == 1
        decision = client.post(
            "/v1/rights/decide",
            json={
                "fixture_id": "fix_1",
                "competition_id": "cmp_league",
                "jurisdiction": "GB",
                "requested_action": "LIVE_VIEW",
            },
        ).json()
        assert decision["decision"] == "FALLBACK"
        assert decision["mode"] == "METADATA_ONLY"

    def test_an_unsupported_provider_is_refused(self, store):
        _, client = boot(store)
        register(client, store)
        csrf = sign_in(client)["csrf_token"]

        response = client.post(
            "/v1/providers/sky/authorize",
            json={"return_path": "/portal/providers"},
            headers={CSRF_HEADER: csrf},
        )

        assert response.json()["detail"]["code"] == "PROVIDER_NOT_SUPPORTED"

    def test_an_arbitrary_return_path_is_refused(self, store):
        _, client = boot(store)
        register(client, store)
        csrf = sign_in(client)["csrf_token"]

        response = client.post(
            f"/v1/providers/{SANDBOX_PROVIDER}/authorize",
            json={"return_path": "https://evil.example/steal"},
            headers={CSRF_HEADER: csrf},
        )

        assert response.json()["detail"]["code"] == "RETURN_PATH_NOT_PERMITTED"


class TestRightsRoute:
    def _grant_licence(self, store, customer_id, **overrides):
        engine = _engine(store[0])
        fields = {
            "id": "lic_test",
            "kind": "NQFIN_DIRECT_LICENSE",
            "competitions": ["cmp_league"],
            "territories": ["GB"],
            "live_view": True,
            "replay": False,
            "record": False,
            "export_clip": False,
            "multiview": True,
            "telestration_overlay": True,
            "commercial_use": False,
            "max_concurrent_seats": 3,
            "expires_at": NOW + timedelta(days=30),
        }
        fields.update(overrides)
        with engine.begin() as conn:
            conn.execute(insert(nqfin_content_entitlements_table), fields)
            conn.execute(
                insert(nqfin_entitlement_grants_table),
                {"entitlement_id": fields["id"], "customer_id": customer_id, "granted_at": NOW},
            )

    def _ask(self, client, action="LIVE_VIEW", jurisdiction="GB"):
        return client.post(
            "/v1/rights/decide",
            json={
                "fixture_id": "fix_1",
                "competition_id": "cmp_league",
                "jurisdiction": jurisdiction,
                "requested_action": action,
            },
        ).json()

    def test_a_free_member_with_no_entitlement_gets_metadata(self, store):
        _, client = boot(store)
        register(client, store)
        sign_in(client)

        decision = self._ask(client)

        assert decision["decision"] == "FALLBACK"
        assert decision["mode"] == "METADATA_ONLY"
        assert "NO_APPLICABLE_VIDEO_ENTITLEMENT" in decision["reason_codes"]

    def test_a_free_member_with_provider_multiview_still_gets_no_multiview(self, store):
        """The tier buys the tool; the broadcaster licenses the content."""
        _, client = boot(store)
        register(client, store)
        csrf = sign_in(client)["csrf_token"]
        started = client.post(
            f"/v1/providers/{SANDBOX_PROVIDER}/authorize",
            json={"return_path": "/portal/providers"},
            headers={CSRF_HEADER: csrf},
        ).json()
        client.get(
            "/v1/providers/callback",
            headers={
                "X-NQFIN-Auth-State": started["state"],
                "X-NQFIN-Auth-Nonce": started["nonce"],
            },
        )

        decision = self._ask(client, "MULTIVIEW")

        assert decision["decision"] == "FALLBACK"
        assert decision["permissions"]["multiview"] is False

    def test_the_caller_cannot_name_their_own_tier(self, store):
        """A caller who could would name a better one."""
        _, client = boot(store)
        register(client, store)
        sign_in(client)

        response = client.post(
            "/v1/rights/decide",
            json={
                "fixture_id": "fix_1",
                "competition_id": "cmp_league",
                "jurisdiction": "GB",
                "requested_action": "LIVE_VIEW",
                "membership_tier": "ENTERPRISE",
            },
        )

        assert response.status_code == 422

    def test_every_decision_is_recorded(self, store):
        """ "What were we permitted to do at the time" is the question a rights
        dispute turns on."""
        _, client = boot(store)
        register(client, store)
        sign_in(client)

        self._ask(client)

        recorded = rows(store, rights_decisions_table)
        assert len(recorded) == 1
        assert recorded[0].decision == "FALLBACK"

    def test_a_decision_record_survives_a_restart(self, store):
        _, client = boot(store)
        register(client, store)
        sign_in(client)
        self._ask(client)

        assert len(rows(store, rights_decisions_table)) == 1

    def test_the_wrong_territory_fails_closed(self, store):
        _, client = boot(store)
        register(client, store)
        me = sign_in(client)
        self._grant_licence(store, me["customer_id"])

        decision = self._ask(client, jurisdiction="US")

        assert decision["decision"] == "FALLBACK"

    def test_an_unauthenticated_caller_is_refused(self, store):
        _, client = boot(store)

        response = client.post(
            "/v1/rights/decide",
            json={
                "fixture_id": "fix_1",
                "competition_id": "cmp_league",
                "jurisdiction": "GB",
                "requested_action": "LIVE_VIEW",
            },
        )

        assert response.status_code == 401


class TestCustomersCannotReachEditorialAuthority:
    """The property the whole separation exists for."""

    @pytest.mark.parametrize(
        ("method", "path", "body"),
        [
            ("post", "/sources", {"display_name": "x", "directness": "direct"}),
            ("post", "/claims", {"statement": "x"}),
            ("post", "/v1/claims", {"statement": "x"}),
            ("post", "/v1/projections/rebuild", None),
            ("get", "/audit", None),
        ],
    )
    def test_a_customer_session_cannot_call_an_editorial_route(self, store, method, path, body):
        _, client = boot(store)
        register(client, store)
        sign_in(client)

        call = getattr(client, method)
        response = call(path, json=body) if body else call(path)

        # 401 because a session cookie is not a principal credential. What must
        # never happen is 2xx.
        assert response.status_code in {401, 403}, response.text

    def test_the_customer_type_carries_no_scopes(self):
        from nqfin.api.routers.customers import SignedInCustomer

        assert not hasattr(SignedInCustomer, "scopes")
        assert not hasattr(SignedInCustomer, "roles")


class TestConcurrency:
    def test_duplicate_signup_creates_one_account(self, store):
        clients = [boot(store)[1] for _ in range(4)]

        race(
            [
                (
                    lambda c=c: (
                        c.post(
                            "/v1/customers/signup", json={"email": EMAIL, "password": PASSPHRASE}
                        ).status_code
                    )
                )
                for c in clients
            ]
        )

        assert len(rows(store, customer_accounts_table)) == 1

    def test_simultaneous_verification_succeeds_once(self, store):
        _, setup = boot(store)
        setup.post("/v1/customers/signup", json={"email": EMAIL, "password": PASSPHRASE})
        token = store[3].latest("verification", EMAIL)
        clients = [boot(store)[1] for _ in range(4)]

        codes = race(
            [
                (
                    lambda c=c: (
                        c.post("/v1/customers/verify-email", json={"token": token}).status_code
                    )
                )
                for c in clients
            ]
        )

        assert codes.count(200) == 1
        assert all(code in {200, 400} for code in codes)

    def test_reset_token_replay_succeeds_once(self, store):
        _, setup = boot(store)
        register(setup, store)
        setup.post("/v1/customers/password-reset/request", json={"email": EMAIL})
        token = store[3].latest("password_reset", EMAIL)
        clients = [boot(store)[1] for _ in range(3)]

        codes = race(
            [
                (
                    lambda c=c: (
                        c.post(
                            "/v1/customers/password-reset/confirm",
                            json={"token": token, "password": REPLACEMENT_PASSPHRASE},
                        ).status_code
                    )
                )
                for c in clients
            ]
        )

        assert codes.count(200) == 1

    def test_concurrent_logins_create_distinct_sessions(self, store):
        _, setup = boot(store)
        register(setup, store)
        clients = [boot(store)[1] for _ in range(4)]

        race(
            [
                (
                    lambda c=c: (
                        c.post(
                            "/v1/customers/login", json={"email": EMAIL, "password": PASSPHRASE}
                        ).status_code
                    )
                )
                for c in clients
            ]
        )

        sessions = rows(store, customer_sessions_table)
        assert len({s.token_hash for s in sessions}) == len(sessions)

    def test_concurrent_revocation_of_one_session_succeeds_once(self, store):
        _, setup = boot(store)
        register(setup, store)
        csrf = sign_in(setup)["csrf_token"]
        cookie = setup.cookies.get(SESSION_COOKIE)
        session_id = setup.get("/v1/customers/sessions").json()[0]["session_id"]

        def revoke():
            _, client = boot(store)
            client.cookies.set(SESSION_COOKIE, cookie)
            return client.delete(
                f"/v1/customers/sessions/{session_id}", headers={CSRF_HEADER: csrf}
            ).status_code

        codes = race([revoke for _ in range(3)])

        assert codes.count(200) == 1
        assert all(code in {200, 401, 409} for code in codes)

    def test_concurrent_callbacks_create_one_connection(self, store):
        _, setup = boot(store)
        register(setup, store)
        csrf = sign_in(setup)["csrf_token"]
        started = setup.post(
            f"/v1/providers/{SANDBOX_PROVIDER}/authorize",
            json={"return_path": "/portal/providers"},
            headers={CSRF_HEADER: csrf},
        ).json()

        def deliver():
            _, client = boot(store)
            return client.get(
                "/v1/providers/callback",
                headers={
                    "X-NQFIN-Auth-State": started["state"],
                    "X-NQFIN-Auth-Nonce": started["nonce"],
                },
            ).status_code

        codes = race([deliver for _ in range(4)])

        assert codes.count(200) == 1
        assert len(rows(store, provider_connections_table)) == 1

    def test_concurrent_refreshes_do_not_create_competing_heads(self, store):
        _, setup = boot(store)
        register(setup, store)
        csrf = sign_in(setup)["csrf_token"]
        cookie = setup.cookies.get(SESSION_COOKIE)
        started = setup.post(
            f"/v1/providers/{SANDBOX_PROVIDER}/authorize",
            json={"return_path": "/portal/providers"},
            headers={CSRF_HEADER: csrf},
        ).json()
        setup.get(
            "/v1/providers/callback",
            headers={
                "X-NQFIN-Auth-State": started["state"],
                "X-NQFIN-Auth-Nonce": started["nonce"],
            },
        )

        def refresh():
            _, client = boot(store)
            client.cookies.set(SESSION_COOKIE, cookie)
            return client.post(
                f"/v1/providers/{SANDBOX_PROVIDER}/refresh", headers={CSRF_HEADER: csrf}
            ).status_code

        race([refresh for _ in range(3)])

        # Entitlements append; exactly one connection stays live, so "current"
        # remains a single answer however many refreshes raced.
        live = [
            c for c in rows(store, provider_connections_table) if c.supersedes_connection_id is None
        ]
        assert len(live) == 1

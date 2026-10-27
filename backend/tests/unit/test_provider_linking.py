"""Linking a broadcaster account, and every way that goes wrong.

The single property under test: **NQ-FIN never sees a provider credential.** A
member authenticates at the provider and returns with a delegated grant. There
is no code path, request model or schema field anywhere that accepts a password,
and one of these tests asserts that structurally rather than trusting the review
that noticed.

The rest is the callback, because a delegated-authorisation callback is where
state, nonce, expiry, single use and open redirect are classically all missed at
once.
"""

from __future__ import annotations

import ast
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from nqfin.customers.models import CustomerId, ProviderConnectionState, ProviderId
from nqfin.customers.providers import (
    PERMITTED_RETURN_PATHS,
    SANDBOX_PROVIDER,
    ProviderLinkError,
    ProviderLinkRefusedError,
    TokenVault,
    begin_authorization,
    initial_state,
    sandbox_grant,
    verify_callback,
)

NOW = datetime(2026, 8, 4, 15, 0, tzinfo=UTC)
CUSTOMER = CustomerId("cus_test")
SRC = Path(__file__).resolve().parents[2] / "src" / "nqfin"


def start(return_path: str = "/portal/providers"):
    return begin_authorization(
        customer_id=CUSTOMER,
        provider_id=SANDBOX_PROVIDER,
        return_path=return_path,
        now=NOW,
        authorization_id="pau_1",
    )


def grant(started, **overrides):
    return sandbox_grant(
        started.state,
        started.nonce,
        now=NOW,
        competitions=frozenset({"cmp_league"}),
        territories=frozenset({"GB"}),
        **overrides,
    )


class TestNoCredentialEverReachesNqfin:
    def test_no_module_defines_a_provider_password_field(self):
        """Structural, not a review note.

        A field that accepted a broadcaster password would make NQ-FIN a
        credential store for accounts it does not own, breach every provider's
        terms, and turn one database compromise into thousands of compromised
        broadcaster accounts. The shape that permits it must not exist.
        """
        offenders: dict[str, list[str]] = {}
        for path in sorted(SRC.rglob("*.py")):
            tree = ast.parse(path.read_text(encoding="utf-8"))
            found = [
                node.target.id
                for node in ast.walk(tree)
                if isinstance(node, ast.AnnAssign)
                and isinstance(node.target, ast.Name)
                and any(
                    word in node.target.id.lower()
                    for word in ("provider_password", "broadcaster_password", "provider_secret")
                )
            ]
            if found:
                offenders[path.name] = found
        assert not offenders, offenders

    def test_the_grant_carries_a_delegated_token_and_nothing_typed(self):
        started = start()

        received = grant(started)

        assert received.delegated_token.startswith("sandbox-delegated-")
        # Nothing a member typed. The token is opaque to NQ-FIN — the provider's
        # to interpret and the provider's to revoke.
        assert not hasattr(received, "password")
        assert not hasattr(received, "username")

    def test_the_redirect_goes_to_the_provider_not_to_a_nqfin_form(self):
        started = start()

        assert started.redirect_url.startswith("https://sandbox.provider.invalid/")
        assert "password" not in started.redirect_url


class TestTheCallbackIsDefended:
    def test_a_valid_callback_passes(self):
        started = start()

        verify_callback(
            grant(started),
            stored_state_hash=started.state_hash,
            stored_nonce_hash=started.nonce_hash,
            expires_at=started.expires_at,
            now=NOW,
        )

    def test_a_forged_state_is_refused(self):
        """Without this, anyone can invoke the callback and have a connection
        created against a session they do not own."""
        started = start()
        forged = grant(started)
        object.__setattr__(forged, "state", "state-i-made-up")

        with pytest.raises(ProviderLinkRefusedError) as raised:
            verify_callback(
                forged,
                stored_state_hash=started.state_hash,
                stored_nonce_hash=started.nonce_hash,
                expires_at=started.expires_at,
                now=NOW,
            )

        assert raised.value.code is ProviderLinkError.AUTHORIZATION_STATE_INVALID

    def test_a_mismatched_nonce_is_refused(self):
        """Binds the provider's response to this authorisation, so a response
        captured from one flow cannot be replayed into another."""
        started, other = start(), start()
        crossed = grant(started)
        object.__setattr__(crossed, "nonce", other.nonce)

        with pytest.raises(ProviderLinkRefusedError) as raised:
            verify_callback(
                crossed,
                stored_state_hash=started.state_hash,
                stored_nonce_hash=started.nonce_hash,
                expires_at=started.expires_at,
                now=NOW,
            )

        assert raised.value.code is ProviderLinkError.AUTHORIZATION_STATE_INVALID

    def test_an_expired_authorization_is_refused(self):
        started = start()

        with pytest.raises(ProviderLinkRefusedError) as raised:
            verify_callback(
                grant(started),
                stored_state_hash=started.state_hash,
                stored_nonce_hash=started.nonce_hash,
                expires_at=started.expires_at,
                now=started.expires_at + timedelta(seconds=1),
            )

        assert raised.value.code is ProviderLinkError.AUTHORIZATION_EXPIRED

    def test_the_window_is_short(self):
        """A state token that lives for hours is one somebody can lift from a
        browser history and use."""
        started = start()

        assert started.expires_at - started.created_at <= timedelta(minutes=15)

    def test_only_state_digests_are_persistable(self):
        """A database that leaks must not let somebody finish a flow that was
        already in progress."""
        started = start()

        assert started.state_hash != started.state
        assert len(started.state_hash) == 64
        assert started.nonce_hash != started.nonce


class TestNoOpenRedirect:
    @pytest.mark.parametrize(
        "path",
        [
            "https://evil.example/steal",
            "//evil.example/steal",
            "/portal/../../etc/passwd",
            "javascript:alert(1)",
            "/anything-not-listed",
        ],
    )
    def test_a_caller_supplied_return_path_is_refused(self, path):
        """An allow-list, not a validation. Every "is this URL safe" check ever
        written has been beaten by a URL somebody had not considered."""
        with pytest.raises(ProviderLinkRefusedError) as raised:
            start(path)

        assert raised.value.code is ProviderLinkError.RETURN_PATH_NOT_PERMITTED

    @pytest.mark.parametrize("path", sorted(PERMITTED_RETURN_PATHS))
    def test_every_permitted_path_is_a_local_path(self, path):
        assert path.startswith("/")
        assert not path.startswith("//")
        assert start(path).return_path == path


class TestUnsupportedProviders:
    @pytest.mark.parametrize("provider", ["sky", "dazn", "tnt-sports", "espn"])
    def test_a_real_broadcaster_is_refused_because_no_agreement_exists(self, provider):
        """A placeholder named `sky` in a codebase is eventually read as
        evidence that an integration exists. There is none."""
        with pytest.raises(ProviderLinkRefusedError) as raised:
            begin_authorization(
                customer_id=CUSTOMER,
                provider_id=ProviderId(provider),
                return_path="/portal/providers",
                now=NOW,
                authorization_id="pau_x",
            )

        assert raised.value.code is ProviderLinkError.PROVIDER_NOT_SUPPORTED

    def test_the_only_supported_provider_is_named_for_what_it_is(self):
        assert SANDBOX_PROVIDER == "sandbox-provider"


class TestTheTokenVault:
    def test_a_sealed_token_does_not_contain_the_token(self):
        vault = TokenVault(TokenVault.generate_key())

        sealed = vault.seal("delegated-abc123")

        assert b"delegated-abc123" not in sealed
        assert vault.open(sealed) == "delegated-abc123"

    def test_a_token_sealed_under_another_key_will_not_open(self):
        """Reported as a decryption failure rather than as "no entitlement".

        The second would surface a rotated key as a support ticket about the
        wrong thing.
        """
        sealed = TokenVault(TokenVault.generate_key()).seal("delegated-abc123")
        other = TokenVault(TokenVault.generate_key())

        with pytest.raises(ProviderLinkRefusedError) as raised:
            other.open(sealed)

        assert raised.value.code is ProviderLinkError.PROVIDER_AUTHORIZATION_FAILED

    def test_two_seals_of_one_token_differ(self):
        vault = TokenVault(TokenVault.generate_key())

        assert vault.seal("same") != vault.seal("same")


class TestGrantsDefaultToRefusal:
    def test_recording_export_and_multiview_are_off_unless_asked_for(self):
        """A fixture that forgets to think about a grant produces a denial."""
        received = grant(start())

        assert received.entitlement.record is False
        assert received.entitlement.export_clip is False
        assert received.entitlement.multiview is False
        assert received.entitlement.embed_permitted is False

    def test_a_link_alone_is_not_an_entitlement(self):
        """`LINKED` means the member authorised us. It does not mean the
        provider said what they may watch."""
        assert initial_state(None) is ProviderConnectionState.LINKED

    def test_a_verified_entitlement_says_so(self):
        received = grant(start())

        assert initial_state(received.entitlement) is ProviderConnectionState.ENTITLEMENT_VERIFIED

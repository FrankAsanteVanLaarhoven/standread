"""OIDC token verification tests.

The algorithm-confusion case is the one that matters. Everything else here is
ordinary claim validation; that one is the vulnerability that has repeatedly
broken real JWT deployments.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
from datetime import UTC, datetime, timedelta

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from nqfin.auth.keys import AuthenticationError
from nqfin.auth.oidc import ALLOWED_ALGORITHMS, OidcConfig, verify_token
from nqfin.auth.principal import PrincipalKind
from nqfin.auth.scopes import Role

ISSUER = "https://idp.navaquant.test/"
AUDIENCE = "nqfin-api"


@pytest.fixture(scope="module")
def keypair():  # type: ignore[no-untyped-def]
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    private_pem = private.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode()
    public_pem = (
        private.public_key()
        .public_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        )
        .decode()
    )
    return private_pem, public_pem


@pytest.fixture
def config(keypair):  # type: ignore[no-untyped-def]
    _, public_pem = keypair
    return OidcConfig(issuer=ISSUER, audience=AUDIENCE, static_keys={"test-key": public_pem})


def _claims(**overrides):  # type: ignore[no-untyped-def]
    now = datetime.now(UTC)
    base = {
        "iss": ISSUER,
        "aud": AUDIENCE,
        "sub": "user-42",
        "iat": now,
        "exp": now + timedelta(minutes=15),
        "name": "A Reporter",
        "roles": ["reporter"],
    }
    base.update(overrides)
    return base


def _token(private_pem: str, algorithm: str = "RS256", **overrides):  # type: ignore[no-untyped-def]
    return jwt.encode(
        _claims(**overrides), private_pem, algorithm=algorithm, headers={"kid": "test-key"}
    )


class TestValidTokens:
    def test_a_valid_token_yields_a_human_principal(self, keypair, config):
        private_pem, _ = keypair
        principal = verify_token(_token(private_pem), config)
        assert principal.kind is PrincipalKind.HUMAN
        assert principal.credential_id == "user-42"
        assert principal.display_name == "A Reporter"
        assert principal.roles == {Role.REPORTER}

    def test_actor_id_is_scoped_to_the_issuer(self, keypair, config):
        """Two providers must not collide on a bare subject like '1234'."""
        private_pem, _ = keypair
        principal = verify_token(_token(private_pem), config)
        assert principal.actor_id == f"oidc:{ISSUER}#user-42"

    def test_display_name_falls_back_to_subject(self, keypair, config):
        private_pem, _ = keypair
        principal = verify_token(_token(private_pem, name=None), config)
        assert principal.display_name == "user-42"

    def test_unknown_roles_do_not_break_authentication(self, keypair, config):
        private_pem, _ = keypair
        principal = verify_token(
            _token(private_pem, roles=["reporter", "salesforce-admin"]), config
        )
        assert principal.roles == {Role.REPORTER}


def _b64(raw: bytes) -> bytes:
    return base64.urlsafe_b64encode(raw).rstrip(b"=")


def _handcrafted_token(alg: str, secret: bytes | None, **overrides) -> str:  # type: ignore[no-untyped-def]
    """Assemble a token byte by byte.

    PyJWT refuses to *encode* HS256 with a PEM key, which is a client-side
    guard rail, not a verifier guarantee. An attacker has no such guard rail,
    so the forgery is built by hand to test what actually matters: that our
    verifier rejects it.
    """
    claims = _claims(**overrides)
    claims["iat"] = int(claims["iat"].timestamp())
    claims["exp"] = int(claims["exp"].timestamp())
    header = _b64(json.dumps({"alg": alg, "typ": "JWT", "kid": "test-key"}).encode())
    payload = _b64(json.dumps(claims).encode())
    signing_input = header + b"." + payload
    if secret is None:
        signature = b""
    else:
        signature = _b64(hmac.new(secret, signing_input, hashlib.sha256).digest())
    return (signing_input + b"." + signature).decode()


class TestAlgorithmConfusion:
    def test_a_token_hmac_signed_with_the_public_key_is_rejected(self, keypair, config):
        """The classic JWT attack: sign with HS256 using the PUBLIC key as the
        HMAC secret. A verifier that trusts the header's `alg` accepts it, and
        the attacker mints themselves an editor role."""
        _, public_pem = keypair
        forged = _handcrafted_token("HS256", public_pem.encode(), roles=["editor"])
        with pytest.raises(AuthenticationError):
            verify_token(forged, config)

    def test_an_unsigned_token_is_rejected(self, config):
        forged = _handcrafted_token("none", None, roles=["editor"])
        with pytest.raises(AuthenticationError):
            verify_token(forged, config)

    def test_only_asymmetric_algorithms_are_permitted(self):
        assert not {a for a in ALLOWED_ALGORITHMS if a.startswith(("HS", "none"))}


class TestClaimValidation:
    def test_a_token_from_another_issuer_is_rejected(self, keypair, config):
        private_pem, _ = keypair
        with pytest.raises(AuthenticationError):
            verify_token(_token(private_pem, iss="https://evil.test/"), config)

    def test_a_token_for_another_audience_is_rejected(self, keypair, config):
        private_pem, _ = keypair
        with pytest.raises(AuthenticationError):
            verify_token(_token(private_pem, aud="some-other-api"), config)

    def test_an_expired_token_is_rejected(self, keypair, config):
        private_pem, _ = keypair
        past = datetime.now(UTC) - timedelta(hours=2)
        with pytest.raises(AuthenticationError):
            verify_token(_token(private_pem, exp=past, iat=past), config)

    def test_a_token_without_an_expiry_is_rejected(self, keypair, config):
        """A JWT with no exp is a permanent credential."""
        private_pem, _ = keypair
        claims = _claims()
        claims.pop("exp")
        token = jwt.encode(claims, private_pem, algorithm="RS256", headers={"kid": "test-key"})
        with pytest.raises(AuthenticationError):
            verify_token(token, config)

    def test_a_token_signed_by_an_unknown_key_is_rejected(self, config):
        other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        pem = other.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.PKCS8,
            encryption_algorithm=serialization.NoEncryption(),
        ).decode()
        with pytest.raises(AuthenticationError):
            verify_token(_token(pem), config)

    def test_garbage_is_rejected(self, config):
        for value in ("", "not-a-token", "a.b.c"):
            with pytest.raises(AuthenticationError):
                verify_token(value, config)


class TestRoleRequirement:
    def test_a_roleless_token_is_admitted_with_no_scopes_by_default(self, keypair, config):
        """Safe: a principal with no scopes can read nothing and write nothing,
        and the resulting 403 is a clearer diagnostic than a 401."""
        private_pem, _ = keypair
        principal = verify_token(_token(private_pem, roles=[]), config)
        assert principal.roles == frozenset()
        assert principal.scopes == frozenset()

    def test_require_roles_rejects_a_roleless_token(self, keypair):
        private_pem, public_pem = keypair
        strict = OidcConfig(
            issuer=ISSUER,
            audience=AUDIENCE,
            static_keys={"test-key": public_pem},
            require_roles=True,
        )
        with pytest.raises(AuthenticationError):
            verify_token(_token(private_pem, roles=[]), strict)

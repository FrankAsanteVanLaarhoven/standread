"""Human identity via OIDC.

Journalists and editors authenticate through the newsroom's existing identity
provider rather than through credentials NQ-FIN issues. That is not only
convenience: when someone leaves, access must end everywhere at once, and an
application-local password store is the thing that quietly outlives an offboard.

Only asymmetric algorithms are accepted. Allowing HS256 alongside RS256 is the
classic JWT vulnerability - an attacker signs a token with the *public* key as
an HMAC secret and the library, trusting the header's `alg`, verifies it.
Algorithms are pinned here and the token header is never consulted for that
decision.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

import jwt
from jwt import PyJWKClient

from nqfin.auth.keys import AuthenticationError
from nqfin.auth.principal import Principal, PrincipalKind
from nqfin.auth.scopes import Role, parse_roles
from nqfin.domain.ids import PrincipalId

#: Asymmetric only. See the module docstring for why this list is closed.
ALLOWED_ALGORITHMS: tuple[str, ...] = ("RS256", "RS384", "RS512", "ES256", "ES384")

#: Tolerance for clock skew between this service and the identity provider.
LEEWAY_SECONDS = 30


@dataclass(frozen=True, slots=True)
class OidcConfig:
    """Everything needed to validate a token from one provider."""

    issuer: str
    audience: str
    role_claim: str = "roles"
    name_claim: str = "name"
    jwks_uri: str | None = None
    """Fetched lazily and cached by PyJWKClient. Omitted in tests, which
    supply a key directly."""

    static_keys: dict[str, Any] = field(default_factory=dict)
    """kid -> public key. Lets the verifier be exercised without a network
    dependency, and supports deployments that pin keys deliberately."""

    require_roles: bool = False
    """When true, a token carrying no recognised role is rejected rather than
    admitted with no scopes. Off by default: a principal with no scopes can
    read nothing and write nothing, so admitting it is already safe and the
    resulting 403 is a clearer diagnostic than a 401."""


class _KeyResolver:
    """Resolves a signing key for a token, from static config or JWKS."""

    def __init__(self, config: OidcConfig) -> None:
        self._config = config
        self._jwk_client = PyJWKClient(config.jwks_uri) if config.jwks_uri else None

    def resolve(self, token: str) -> Any:
        try:
            header = jwt.get_unverified_header(token)
        except jwt.PyJWTError as exc:
            raise AuthenticationError("invalid token") from exc

        kid = header.get("kid")
        if self._config.static_keys:
            if kid is not None and kid in self._config.static_keys:
                return self._config.static_keys[kid]
            if len(self._config.static_keys) == 1:
                return next(iter(self._config.static_keys.values()))
            raise AuthenticationError("invalid token")

        if self._jwk_client is None:
            raise AuthenticationError("no signing key available")
        try:
            return self._jwk_client.get_signing_key_from_jwt(token).key
        except jwt.PyJWTError as exc:
            raise AuthenticationError("invalid token") from exc


def verify_token(
    token: str,
    config: OidcConfig,
    resolver: _KeyResolver | None = None,
    now: datetime | None = None,
) -> Principal:
    """Validate an OIDC token and map it to a principal.

    Raises:
        AuthenticationError: on any validation failure. The message is coarse
            on purpose; the specific reason is useful to an attacker and is
            better placed in a server-side log than in a response body.
    """
    key = (resolver or _KeyResolver(config)).resolve(token)

    try:
        claims = jwt.decode(
            token,
            key=key,
            algorithms=list(ALLOWED_ALGORITHMS),
            audience=config.audience,
            issuer=config.issuer,
            leeway=LEEWAY_SECONDS,
            options={
                "require": ["exp", "iat", "sub", "iss", "aud"],
                "verify_signature": True,
                "verify_exp": True,
                "verify_iat": True,
                "verify_aud": True,
                "verify_iss": True,
            },
        )
    except jwt.PyJWTError as exc:
        raise AuthenticationError("invalid token") from exc

    subject = claims.get("sub")
    if not isinstance(subject, str) or not subject:
        raise AuthenticationError("invalid token")

    roles: frozenset[Role] = parse_roles(claims.get(config.role_claim))
    if config.require_roles and not roles:
        raise AuthenticationError("token carries no recognised role")

    name = claims.get(config.name_claim)
    display_name = name if isinstance(name, str) and name else subject

    return Principal(
        # The actor id is the issuer-scoped subject, so two providers cannot
        # collide on a bare subject like "1234".
        actor_id=PrincipalId(f"oidc:{config.issuer}#{subject}"),
        kind=PrincipalKind.HUMAN,
        display_name=display_name,
        roles=roles,
        credential_id=subject,
    )

"""Service credentials.

API keys authenticate machine callers: ingestion adapters, internal services,
scheduled jobs. They are the credential type that ends up in configuration
files and CI secrets, so the design assumes one will eventually leak and
optimises for detecting and revoking it rather than for preventing that.

Key format is ``nqf_<key_id>.<secret>``:

* The ``nqf_`` prefix makes keys recognisable to secret scanners, which is how
  most leaked credentials are actually caught.
* ``key_id`` is a public lookup handle, so verification is a single indexed
  read rather than a scan over every stored key. It is also what appears in the
  audit log, so a specific credential can be traced without storing the secret.
* ``secret`` is 256 bits from ``secrets.token_urlsafe``.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime

from nqfin.auth.principal import Principal, PrincipalKind
from nqfin.auth.scopes import Role
from nqfin.domain.errors import NQFinError
from nqfin.domain.ids import PrincipalId

KEY_PREFIX = "nqf_"
_SECRET_BYTES = 32
_KEY_ID_BYTES = 8


class AuthenticationError(NQFinError):
    """Raised when a credential is absent, malformed, unknown, or expired.

    Carries a deliberately coarse message. Distinguishing "no such key" from
    "wrong secret" tells an attacker which half of a guess was right.
    """


@dataclass(frozen=True, slots=True)
class ApiKeyRecord:
    """A stored key. The secret itself is never retained."""

    key_id: str
    actor_id: PrincipalId
    display_name: str
    roles: frozenset[Role]
    secret_hash: str
    created_at: datetime
    expires_at: datetime | None = None
    revoked_at: datetime | None = None

    def is_active(self, now: datetime) -> bool:
        if self.revoked_at is not None and self.revoked_at <= now:
            return False
        return not (self.expires_at is not None and self.expires_at <= now)


@dataclass(frozen=True, slots=True)
class IssuedKey:
    """The one and only time the plaintext secret exists.

    Returned to the caller at issue time and never recoverable afterwards. A
    lost key is reissued, not retrieved.
    """

    record: ApiKeyRecord
    plaintext: str


def hash_secret(secret: str) -> str:
    """Hash a key secret.

    A single SHA-256 rather than a slow KDF, deliberately. Password KDFs exist
    because passwords have low entropy and are guessable; a 256-bit random
    secret is not, and a slow hash on every API call would be a self-inflicted
    denial of service. Documented in ADR-0007.
    """
    return hashlib.sha256(secret.encode("utf-8")).hexdigest()


def issue_key(
    actor_id: PrincipalId,
    display_name: str,
    roles: frozenset[Role],
    now: datetime,
    expires_at: datetime | None = None,
) -> IssuedKey:
    """Mint a new API key."""
    key_id = secrets.token_hex(_KEY_ID_BYTES)
    secret = secrets.token_urlsafe(_SECRET_BYTES)
    record = ApiKeyRecord(
        key_id=key_id,
        actor_id=actor_id,
        display_name=display_name,
        roles=roles,
        secret_hash=hash_secret(secret),
        created_at=now,
        expires_at=expires_at,
    )
    return IssuedKey(record=record, plaintext=f"{KEY_PREFIX}{key_id}.{secret}")


def parse_key(presented: str) -> tuple[str, str]:
    """Split a presented key into its id and secret.

    Raises:
        AuthenticationError: if the value is not a well-formed NQ-FIN key.
    """
    if not presented.startswith(KEY_PREFIX):
        raise AuthenticationError("invalid credential")
    body = presented[len(KEY_PREFIX) :]
    key_id, separator, secret = body.partition(".")
    if not separator or not key_id or not secret:
        raise AuthenticationError("invalid credential")
    return key_id, secret


def looks_like_api_key(presented: str) -> bool:
    """Whether a bearer value is an NQ-FIN key rather than a JWT."""
    return presented.startswith(KEY_PREFIX)


@dataclass
class ApiKeyStore:
    """In-memory key store.

    The reference implementation. A deployment backs this with the ``api_keys``
    table; the semantics asserted in the tests are what any backend must match.
    """

    _records: dict[str, ApiKeyRecord] = field(default_factory=dict)

    def add(self, record: ApiKeyRecord) -> ApiKeyRecord:
        self._records[record.key_id] = record
        return record

    def get(self, key_id: str) -> ApiKeyRecord | None:
        return self._records.get(key_id)

    def revoke(self, key_id: str, now: datetime) -> ApiKeyRecord:
        record = self._records.get(key_id)
        if record is None:
            raise AuthenticationError("invalid credential")
        revoked = ApiKeyRecord(
            key_id=record.key_id,
            actor_id=record.actor_id,
            display_name=record.display_name,
            roles=record.roles,
            secret_hash=record.secret_hash,
            created_at=record.created_at,
            expires_at=record.expires_at,
            revoked_at=now,
        )
        self._records[key_id] = revoked
        return revoked

    def all_records(self) -> Mapping[str, ApiKeyRecord]:
        return dict(self._records)


def authenticate_key(presented: str, store: ApiKeyStore, now: datetime) -> Principal:
    """Verify a presented key and return the principal behind it.

    Comparison is constant-time. Unknown key ids are compared against a dummy
    hash so that a miss costs the same as a wrong secret and the two cannot be
    distinguished by timing.
    """
    key_id, secret = parse_key(presented)
    record = store.get(key_id)
    presented_hash = hash_secret(secret)

    if record is None:
        hmac.compare_digest(presented_hash, hash_secret("dummy-value-for-timing"))
        raise AuthenticationError("invalid credential")

    if not hmac.compare_digest(presented_hash, record.secret_hash):
        raise AuthenticationError("invalid credential")

    if not record.is_active(now):
        raise AuthenticationError("credential is expired or revoked")

    return Principal(
        actor_id=record.actor_id,
        kind=PrincipalKind.SERVICE,
        display_name=record.display_name,
        roles=record.roles,
        credential_id=record.key_id,
    )

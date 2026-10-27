"""CSRF and rate limiting for cookie-authenticated routes.

Two protections that a token-header API does not need and a cookie session
cannot do without.

**CSRF.** A cookie is attached by the browser to any request that reaches this
origin, including one a different site caused. Without a second factor the
browser cannot supply on its own, every state-changing route is reachable from
any page a signed-in member visits.

The token is derived rather than stored: ``HMAC(server_secret, session_token)``.
The session cookie is `HttpOnly`, so script on another origin cannot read the
session token and therefore cannot compute the token this expects. That avoids a
column, avoids a second lookup, and — the part that matters — makes the CSRF
token invalid the instant the session rotates, with nothing to remember to
update.

**Rate limiting, in storage.** The deployment runs several workers behind a load
balancer, so a per-process counter divides the real limit by the number of
workers. That is not a weaker limit; it is one an attacker gets around by
retrying until they land on a different worker.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import func, insert, select
from sqlalchemy.engine import Connection

from nqfin.customers.tables import rate_limit_events_table


class CsrfError(Exception):
    """Raised when a state-changing request lacks a valid CSRF token."""


class RateLimitedError(Exception):
    """Raised when a subject has exceeded a bucket's allowance."""

    def __init__(self, bucket: str, retry_after: timedelta) -> None:
        super().__init__(f"too many attempts for {bucket}")
        self.bucket = bucket
        self.retry_after = retry_after


def csrf_token(session_token: str, *, secret: bytes) -> str:
    """The token a client must echo back.

    Derived from the session token, so it is worthless against any other
    session and dies with this one. An attacker who cannot read the `HttpOnly`
    session cookie cannot produce it.
    """
    return hmac.new(secret, session_token.encode("utf-8"), hashlib.sha256).hexdigest()


def check_csrf(presented: str | None, session_token: str, *, secret: bytes) -> None:
    """Constant-time comparison, or raise.

    A verifier that returned early on the first differing byte would leak the
    expected token to anyone who can measure a response.
    """
    if not presented:
        raise CsrfError("this request requires a CSRF token")
    if not hmac.compare_digest(presented, csrf_token(session_token, secret=secret)):
        raise CsrfError("the CSRF token does not match this session")


@dataclass(frozen=True, slots=True)
class Allowance:
    """How many attempts a bucket permits, and over what window."""

    limit: int
    window: timedelta


#: Per-bucket allowances. Deliberately tight on the flows where an attacker
#: learns something from volume rather than from any single response.
#:
#: `login` and `password_reset_request` are the two that matter most: both are
#: how an address is confirmed to exist, and the defence against that is not
#: only a generic response but a low ceiling on how often it can be asked.
ALLOWANCES: dict[str, Allowance] = {
    "signup": Allowance(5, timedelta(hours=1)),
    "login": Allowance(10, timedelta(minutes=15)),
    "verify_email": Allowance(10, timedelta(hours=1)),
    "password_reset_request": Allowance(5, timedelta(hours=1)),
    "password_reset_confirm": Allowance(10, timedelta(hours=1)),
    "provider_authorize": Allowance(20, timedelta(hours=1)),
    "provider_callback": Allowance(20, timedelta(hours=1)),
    "entitlement_refresh": Allowance(30, timedelta(hours=1)),
}


def subject_digest(subject: str) -> str:
    """What is stored instead of the subject.

    These rows record failed sign-ins by email address. A table of "addresses
    somebody tried" is one worth not keeping in plaintext.
    """
    return hashlib.sha256(subject.lower().strip().encode("utf-8")).hexdigest()


def record_attempt(conn: Connection, bucket: str, subject: str, *, now: datetime) -> None:
    """Log one attempt. Called whether or not the attempt succeeded.

    Counting only failures would let an attacker with a valid account of their
    own make unlimited attempts against others by interleaving successes.
    """
    conn.execute(
        insert(rate_limit_events_table),
        {
            "id": f"rl_{uuid.uuid4().hex[:24]}",
            "bucket": bucket,
            "subject_hash": subject_digest(subject),
            "occurred_at": now,
        },
    )


def check_limit(conn: Connection, bucket: str, subject: str, *, now: datetime) -> None:
    """Raise if this subject has exhausted the bucket's allowance."""
    allowance = ALLOWANCES.get(bucket)
    if allowance is None:  # pragma: no cover - every caller uses a declared bucket
        return
    since = now - allowance.window
    used = int(
        conn.execute(
            select(func.count())
            .select_from(rate_limit_events_table)
            .where(
                rate_limit_events_table.c.bucket == bucket,
                rate_limit_events_table.c.subject_hash == subject_digest(subject),
                rate_limit_events_table.c.occurred_at > since,
            )
        ).scalar_one()
    )
    if used >= allowance.limit:
        raise RateLimitedError(bucket, allowance.window)


def new_secret() -> bytes:
    """A server secret for CSRF derivation. From configuration, never storage."""
    return secrets.token_bytes(32)


__all__ = [
    "ALLOWANCES",
    "Allowance",
    "CsrfError",
    "RateLimitedError",
    "check_csrf",
    "check_limit",
    "csrf_token",
    "new_secret",
    "record_attempt",
    "subject_digest",
]

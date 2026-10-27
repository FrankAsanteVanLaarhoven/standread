"""Password hashing and session tokens.

``scrypt`` from the standard library, at parameters that cost real memory. It is
memory-hard, which is the property that matters: an attacker with a GPU farm
gains far less against scrypt than against any number of SHA rounds, because the
bottleneck is RAM per guess rather than arithmetic.

No new dependency. Argon2id would be marginally preferable and would add a
package to a service that already has more supply chain than it needs; scrypt at
these parameters is a defensible choice and the parameters are recorded in the
hash, so raising them later re-hashes on next sign-in rather than invalidating
every account.

**Every comparison is constant-time.** A verifier that returned early on the
first differing byte leaks the hash one byte at a time to anyone who can measure
a response.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets

#: CPU/memory cost. 2**15 blocks at r=8 is roughly 32 MB per hash, which is
#: enough to make large-scale offline cracking expensive and small enough that a
#: sign-in stays well inside a request budget.
_N = 2**15
_R = 8
_P = 1
_SALT_BYTES = 16
_KEY_BYTES = 32


def _maxmem(n: int, r: int) -> int:
    """The memory ceiling to hand OpenSSL for these parameters.

    ``hashlib.scrypt`` defaults to OpenSSL's 32 MB limit, and n=2**15 with r=8
    needs exactly 32 MB plus overhead — so the default rejects the parameters
    chosen here. Found by the first test that hashed anything; it would
    otherwise have surfaced on the first sign-up.

    Computed from n and r rather than fixed, so raising the cost later does not
    require remembering to raise a second constant with it. Doubled for
    headroom: this is a ceiling, not an allocation.
    """
    return 2 * 128 * n * r


#: Minimum length, and deliberately the only composition rule.
#:
#: Character-class requirements push people toward `Password1!` and a
#: predictable substitution pattern. Length is the property that actually costs
#: an attacker something.
MIN_PASSWORD_LENGTH = 12


class WeakPasswordError(ValueError):
    """Raised when a password is too short to be worth hashing."""


def hash_password(password: str) -> str:
    """Hash a password with a fresh salt.

    The parameters travel with the hash — ``scrypt$n$r$p$salt$key`` — so a later
    increase in cost re-hashes accounts as they sign in, rather than locking out
    everyone whose hash predates the change.
    """
    if len(password) < MIN_PASSWORD_LENGTH:
        raise WeakPasswordError(
            f"a password must be at least {MIN_PASSWORD_LENGTH} characters; length is the "
            "property that costs an attacker something, so it is the only rule here"
        )
    salt = secrets.token_bytes(_SALT_BYTES)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=_N,
        r=_R,
        p=_P,
        dklen=_KEY_BYTES,
        maxmem=_maxmem(_N, _R),
    )
    return "$".join(
        [
            "scrypt",
            str(_N),
            str(_R),
            str(_P),
            base64.b64encode(salt).decode("ascii"),
            base64.b64encode(derived).decode("ascii"),
        ]
    )


def verify_password(password: str, stored: str) -> bool:
    """Constant-time check against a stored hash.

    Returns ``False`` for a malformed hash rather than raising. A stored value
    this cannot parse is a corrupt row, and turning that into a 500 during
    sign-in tells an attacker they found one.
    """
    try:
        scheme, n, r, p, salt_b64, key_b64 = stored.split("$")
        if scheme != "scrypt":
            return False
        derived = hashlib.scrypt(
            password.encode("utf-8"),
            salt=base64.b64decode(salt_b64),
            n=int(n),
            r=int(r),
            p=int(p),
            dklen=len(base64.b64decode(key_b64)),
            # From the *stored* parameters, so a hash written at an older cost
            # still verifies after the cost is raised.
            maxmem=_maxmem(int(n), int(r)),
        )
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(derived, base64.b64decode(key_b64))


def needs_rehash(stored: str) -> bool:
    """Whether this hash was made at weaker parameters than today's."""
    try:
        scheme, n, r, p, _salt, _key = stored.split("$")
    except ValueError:
        return True
    return scheme != "scrypt" or (int(n), int(r), int(p)) != (_N, _R, _P)


def new_session_token() -> str:
    """256 bits from the system CSPRNG. Shown to the browser once."""
    return secrets.token_urlsafe(32)


def token_digest(token: str) -> str:
    """What is stored. A session table full of live tokens is a session table
    that hands every account to whoever reads one backup."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_verification_token() -> str:
    return secrets.token_urlsafe(24)


__all__ = [
    "MIN_PASSWORD_LENGTH",
    "WeakPasswordError",
    "hash_password",
    "needs_rehash",
    "new_session_token",
    "new_verification_token",
    "token_digest",
    "verify_password",
]

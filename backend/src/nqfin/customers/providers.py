"""Linking a broadcaster account without ever seeing the password.

The single security property of this module, stated once: **NQ-FIN has no field
anywhere that accepts a provider credential.** Not a form, not a request model,
not an OpenAPI schema, not a log line. A member is redirected to the provider,
authenticates there, and comes back with a delegated grant that the provider
issued and can revoke.

That is not merely good practice. Collecting a Sky or DAZN password would make
NQ-FIN a credential store for accounts it does not own, breach every one of
those providers' terms, and turn a single database compromise into thousands of
compromised broadcaster accounts. There is no version of this product where that
is an acceptable shortcut, so the shape that permits it does not exist in the
code.

Three defences on the callback, because a delegated-authorisation callback is
the classic place all three are missed:

* **State.** The callback must present a value this application minted, stored
  as a digest. Without it, anyone can invoke the callback and have a connection
  created against a session they do not own.
* **Nonce.** Binds the provider's response to the specific authorisation, so a
  response captured from one flow cannot be replayed into another.
* **Single use.** Consumption is a primary-key insert, so a replayed callback
  loses to the original at the storage tier rather than through a check that two
  concurrent requests can both pass.

And one refusal: **the return path is a value this application chose, never one
the caller supplied.** An open redirect through an OAuth callback is how a
delegated token ends up somewhere else entirely.
"""

from __future__ import annotations

import hashlib
import secrets
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from enum import StrEnum, unique

from cryptography.fernet import Fernet, InvalidToken

from nqfin.customers.models import (
    CustomerId,
    ProviderConnectionState,
    ProviderEntitlement,
    ProviderId,
)

#: The only provider this milestone supports.
#:
#: Named for what it is. A partner integration requires a signed agreement, and
#: a placeholder called `sky` or `dazn` in a codebase would eventually be read as
#: evidence that one exists.
SANDBOX_PROVIDER = ProviderId("sandbox-provider")

#: How long an authorisation may stay in flight. Short: the window is the time
#: between a redirect and a return, and a state token that lives for hours is
#: one somebody can capture from a browser history and use.
AUTHORIZATION_TTL = timedelta(minutes=10)

#: Return paths this application will send a member to after linking. An
#: allow-list rather than validation, because every "is this URL safe" check
#: ever written has been beaten by a URL somebody had not considered.
PERMITTED_RETURN_PATHS = frozenset({"/portal/providers", "/portal", "/portal/entitlements"})


@unique
class ProviderLinkError(StrEnum):
    """Stable codes for a link that did not happen."""

    PROVIDER_NOT_SUPPORTED = "PROVIDER_NOT_SUPPORTED"
    PROVIDER_AUTHORIZATION_FAILED = "PROVIDER_AUTHORIZATION_FAILED"
    AUTHORIZATION_STATE_INVALID = "AUTHORIZATION_STATE_INVALID"
    AUTHORIZATION_EXPIRED = "AUTHORIZATION_EXPIRED"
    AUTHORIZATION_ALREADY_USED = "AUTHORIZATION_ALREADY_USED"
    RETURN_PATH_NOT_PERMITTED = "RETURN_PATH_NOT_PERMITTED"
    EMAIL_NOT_VERIFIED = "EMAIL_NOT_VERIFIED"


class ProviderLinkRefusedError(Exception):
    """Raised when a link cannot proceed. Carries the code a client branches on."""

    def __init__(self, code: ProviderLinkError, detail: str) -> None:
        super().__init__(detail)
        self.code = code
        self.detail = detail


@dataclass(frozen=True, slots=True)
class AuthorizationStart:
    """What a member is sent away with, and what is kept behind.

    The plaintext state and nonce exist only in this object and in the redirect.
    Storage holds digests, so a database that leaks does not let somebody
    complete a flow that was already in progress.
    """

    authorization_id: str
    customer_id: CustomerId
    provider_id: ProviderId
    state: str
    nonce: str
    redirect_url: str
    return_path: str
    created_at: datetime
    expires_at: datetime

    @property
    def state_hash(self) -> str:
        return _digest(self.state)

    @property
    def nonce_hash(self) -> str:
        return _digest(self.nonce)


@dataclass(frozen=True, slots=True)
class ProviderGrant:
    """What a provider returned. A delegated token and an entitlement.

    Never a password, never a username, never anything the member typed. The
    token is opaque to NQ-FIN — it is the provider's to interpret and the
    provider's to revoke.
    """

    delegated_token: str
    entitlement: ProviderEntitlement
    state: str
    nonce: str


def _digest(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def begin_authorization(
    *,
    customer_id: CustomerId,
    provider_id: ProviderId,
    return_path: str,
    now: datetime,
    authorization_id: str,
) -> AuthorizationStart:
    """Mint a state and nonce and build the provider redirect.

    Refuses a return path this application did not choose. The check is an
    allow-list rather than a validation, because an open redirect through a
    delegated-authorisation callback sends the member — and whatever the
    provider appends to the URL — somewhere else entirely.
    """
    if provider_id != SANDBOX_PROVIDER:
        raise ProviderLinkRefusedError(
            ProviderLinkError.PROVIDER_NOT_SUPPORTED,
            f"{provider_id} has no integration; a real broadcaster link needs a signed "
            "agreement, and this milestone ships only the sandbox",
        )
    if return_path not in PERMITTED_RETURN_PATHS:
        raise ProviderLinkRefusedError(
            ProviderLinkError.RETURN_PATH_NOT_PERMITTED,
            "the return path must be one this application chose",
        )

    state = secrets.token_urlsafe(32)
    nonce = secrets.token_urlsafe(16)
    return AuthorizationStart(
        authorization_id=authorization_id,
        customer_id=customer_id,
        provider_id=provider_id,
        state=state,
        nonce=nonce,
        # The sandbox stands in for a provider-hosted login page. A real
        # integration replaces this with the partner's authorisation endpoint;
        # nothing else in the flow changes, which is the point of building it
        # against a sandbox first.
        redirect_url=f"https://sandbox.provider.invalid/authorize?state={state}&nonce={nonce}",
        return_path=return_path,
        created_at=now,
        expires_at=now + AUTHORIZATION_TTL,
    )


def verify_callback(
    grant: ProviderGrant,
    *,
    stored_state_hash: str,
    stored_nonce_hash: str,
    expires_at: datetime,
    now: datetime,
) -> None:
    """Check a callback before anything is written. Raises, or returns nothing.

    Single use is *not* checked here. It is enforced by a primary-key insert in
    the same transaction that creates the connection, because a check here and a
    write later is a window two concurrent callbacks both fit through.
    """
    if not secrets.compare_digest(_digest(grant.state), stored_state_hash):
        raise ProviderLinkRefusedError(
            ProviderLinkError.AUTHORIZATION_STATE_INVALID,
            "the callback did not present a state this application issued",
        )
    if not secrets.compare_digest(_digest(grant.nonce), stored_nonce_hash):
        raise ProviderLinkRefusedError(
            ProviderLinkError.AUTHORIZATION_STATE_INVALID,
            "the callback's nonce does not match the authorisation it claims",
        )
    if now >= expires_at:
        raise ProviderLinkRefusedError(
            ProviderLinkError.AUTHORIZATION_EXPIRED,
            "this authorisation has expired; start the link again",
        )


@dataclass
class TokenVault:
    """Encrypts delegated provider tokens at rest.

    A delegated token is not a password and is still worth protecting: it grants
    whatever the provider decided, for as long as the provider allows, and a
    database read that surrendered a thousand of them would be a real incident.

    The key comes from configuration and never from the database. A key stored
    beside the ciphertext protects against nothing.
    """

    key: bytes
    _fernet: Fernet = field(init=False)

    def __post_init__(self) -> None:
        self._fernet = Fernet(self.key)

    @staticmethod
    def generate_key() -> bytes:
        return Fernet.generate_key()

    def seal(self, token: str) -> bytes:
        return self._fernet.encrypt(token.encode("utf-8"))

    def open(self, sealed: bytes) -> str:
        """Decrypt, or raise.

        A token this vault cannot open is a token encrypted under a different
        key — a rotated deployment, or the wrong configuration. Returning
        ``None`` would let that surface as "the member has no entitlement",
        which is a support ticket about the wrong thing.
        """
        try:
            return self._fernet.decrypt(sealed).decode("utf-8")
        except InvalidToken as error:
            raise ProviderLinkRefusedError(
                ProviderLinkError.PROVIDER_AUTHORIZATION_FAILED,
                "the stored provider token could not be decrypted with the configured key",
            ) from error


def sandbox_grant(
    state: str,
    nonce: str,
    *,
    now: datetime,
    competitions: frozenset[str],
    territories: frozenset[str],
    live_view: bool = True,
    replay: bool = False,
    record: bool = False,
    export_clip: bool = False,
    multiview: bool = False,
    telestration_overlay: bool = True,
    embed_permitted: bool = False,
    max_concurrent_devices: int = 2,
    max_concurrent_streams: int | None = None,
) -> ProviderGrant:
    """What the sandbox provider "returns". Test and development only.

    Every permission defaults to the cautious side — recording, export and
    multiview are off unless a caller explicitly turns them on — so a fixture
    that forgets to think about a grant produces a denial rather than a
    permission.

    `max_concurrent_streams` defaults to `None` for the same reason, and `None`
    means *no stream grant was stated*, never "unlimited". A sandbox that
    invented a number here would be the one place in the system where a
    capacity nobody licensed enters the model.
    """
    return ProviderGrant(
        delegated_token=f"sandbox-delegated-{secrets.token_urlsafe(16)}",
        state=state,
        nonce=nonce,
        entitlement=ProviderEntitlement(
            provider_id=SANDBOX_PROVIDER,
            competitions=competitions,
            territories=territories,
            live_view=live_view,
            replay=replay,
            record=record,
            export_clip=export_clip,
            multiview=multiview,
            telestration_overlay=telestration_overlay,
            embed_permitted=embed_permitted,
            max_concurrent_devices=max_concurrent_devices,
            max_concurrent_streams=max_concurrent_streams,
            verified_at=now,
            expires_at=now + timedelta(days=30),
        ),
    )


def initial_state(entitlement: ProviderEntitlement | None) -> ProviderConnectionState:
    """The state a new connection lands in.

    A link is not an entitlement. `LINKED` means the member authorised us;
    `ENTITLEMENT_VERIFIED` means the provider also said what they may watch, and
    only the second grants anything.
    """
    if entitlement is None:
        return ProviderConnectionState.LINKED
    if not entitlement.embed_permitted:
        # The provider permits viewing but not embedding. A real product state:
        # NQ-FIN deep-links to the provider's player and runs as a companion.
        return ProviderConnectionState.ENTITLEMENT_VERIFIED
    return ProviderConnectionState.ENTITLEMENT_VERIFIED


__all__ = [
    "AUTHORIZATION_TTL",
    "PERMITTED_RETURN_PATHS",
    "SANDBOX_PROVIDER",
    "AuthorizationStart",
    "ProviderGrant",
    "ProviderLinkError",
    "ProviderLinkRefusedError",
    "TokenVault",
    "begin_authorization",
    "initial_state",
    "sandbox_grant",
    "verify_callback",
]

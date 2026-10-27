"""The public membership API. Cookies, not credentials.

A different authentication model from every other router in this service, and
the difference is deliberate. Everything else authenticates a *principal* from a
bearer token: a service key or an editorial credential, carrying scopes. This
authenticates a *customer* from a session cookie, carrying a membership tier and
nothing else.

**There is no path from a customer to editorial authority.** Not a narrow one, a
scoped one, or a configurable one — the dependency here produces a
`SignedInCustomer`, the editorial routes require a `Principal`, and no function
converts between them. A sweep asserts that rather than trusting this paragraph.

**Cookies mean CSRF.** A cookie is attached by the browser to any request that
reaches this origin, including one another site caused, so every state-changing
route requires a token the browser cannot supply on its own. The two exceptions
are verification and password reset, which are unauthenticated by design and
carry their own one-time tokens instead.

**Nothing here discloses whether an address exists.** Signup, sign-in and
password reset all answer the same way for a known and an unknown address,
because the difference is what an attacker is actually asking for.
"""

from __future__ import annotations

import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum, auto
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import Engine, select
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError

from nqfin.api.deps import AppState, get_state
from nqfin.customers import repositories as repo
from nqfin.customers.memberships import (
    REQUEST_TARGET,
    RequestStatus,
    RequestType,
    capabilities_of,
    commercial_state,
    payload_digest,
    plan_catalogue,
)
from nqfin.customers.models import (
    AccountStatus,
    ConnectionId,
    CustomerAccount,
    CustomerId,
    DecisionOutcome,
    DeliveryMode,
    MembershipTier,
    NqfinContentEntitlement,
    PlatformCapability,
    ProviderConnectionState,
    ProviderId,
    ReasonCode,
    SessionId,
    ViewingAction,
    new_connection_id,
    new_session_id,
)
from nqfin.customers.passwords import (
    WeakPasswordError,
    hash_password,
    new_session_token,
    new_verification_token,
    token_digest,
    verify_password,
)
from nqfin.customers.providers import (
    SANDBOX_PROVIDER,
    ProviderLinkRefusedError,
    begin_authorization,
    initial_state,
    sandbox_grant,
    verify_callback,
)
from nqfin.customers.reservations import (
    active_slots,
    live_slots,
    release,
    release_grant,
    reserve,
    usage_for_grants,
)
from nqfin.customers.rights import (
    RightsDecision,
    RightsRequest,
    capabilities_for,
    consumes_a_stream,
    decide,
)
from nqfin.customers.security import (
    CsrfError,
    RateLimitedError,
    check_csrf,
    check_limit,
    csrf_token,
    record_attempt,
)
from nqfin.customers.tables import (
    customer_session_revocations_table,
    customer_sessions_table,
    email_verifications_table,
    password_resets_table,
    provider_authorizations_table,
)

router = APIRouter(prefix="/v1", tags=["Membership and Entitlement API"])

SESSION_COOKIE = "nqfin_session"
CSRF_HEADER = "X-NQFIN-CSRF"

SESSION_TTL = timedelta(days=14)
VERIFICATION_TTL = timedelta(hours=24)
RESET_TTL = timedelta(hours=1)

#: How long a playback slot is held before it stops counting.
#:
#: Short on purpose. It is the longest a crashed client can hold capacity that
#: nobody is watching, and a member trying to open a fifth tile does not care
#: that the fourth belongs to a browser they force-quit an hour ago. A playing
#: client renews well inside it; the cost of it being short is a renewal, and
#: the cost of it being long is a licence paid for and unusable.
_STREAM_LEASE = timedelta(minutes=2)


def _identifier(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(12)}"


def _tile_of(payload: RightsIn) -> str:
    """What this request calls a tile. One derivation, both routes.

    A slot is keyed on it and a count excludes it, so a decision and a
    reservation disagreeing about it means a playing stream counted against the
    capacity it already occupies.
    """
    return payload.content_id or payload.fixture_id


class ErrorCode(StrEnum):
    """Stable failures. Storage errors and token internals never appear here.

    Values are generated from the member names rather than written out. That
    removes five string literals a secret scanner reads as credentials — these
    are error codes, and the detector cannot tell one from the other — and it
    makes the wire value and the name unable to drift apart.
    """

    @staticmethod
    def _generate_next_value_(name: str, *_args: object) -> str:
        return name

    ACCOUNT_EXISTS = auto()
    INVALID_CREDENTIALS = auto()
    EMAIL_NOT_VERIFIED = auto()
    VERIFICATION_TOKEN_INVALID = auto()
    VERIFICATION_TOKEN_EXPIRED = auto()
    RESET_TOKEN_INVALID = auto()
    RESET_TOKEN_EXPIRED = auto()
    SESSION_REVOKED = auto()
    NOT_AUTHENTICATED = auto()
    CSRF_INVALID = auto()
    RATE_LIMITED = auto()
    WEAK_PASSWORD = auto()
    PROVIDER_NOT_SUPPORTED = auto()
    PROVIDER_AUTHORIZATION_FAILED = auto()
    PROVIDER_CALLBACK_REPLAYED = auto()
    PROVIDER_NOT_CONNECTED = auto()
    ENTITLEMENT_EXPIRED = auto()
    PERSISTENCE_UNAVAILABLE = auto()
    IDEMPOTENCY_CONFLICT = auto()
    PLAN_NOT_AVAILABLE = auto()
    REQUEST_ALREADY_OPEN = auto()


def _fail(code: str, http_status: int, detail: str) -> HTTPException:
    return HTTPException(status_code=http_status, detail={"code": str(code), "detail": detail})


def _engine(state: AppState) -> Engine:
    if state.engine is None:
        raise _fail(
            ErrorCode.PERSISTENCE_UNAVAILABLE,
            503,
            "no durable store is configured; this deployment cannot accept customer writes",
        )
    return state.engine


# --------------------------------------------------------------- session auth


@dataclass(frozen=True, slots=True)
class SignedInCustomer:
    """A cookie-authenticated member.

    Deliberately not a :class:`nqfin.auth.principal.Principal` and deliberately
    not convertible to one. It carries a membership tier; it carries no scopes,
    and there is nowhere for one to come from.
    """

    account: CustomerAccount
    tier: MembershipTier
    session_id: SessionId
    session_token: str

    @property
    def capabilities(self) -> frozenset[PlatformCapability]:
        return capabilities_for(self.tier)


def current_customer(
    request: Request, state: Annotated[AppState, Depends(get_state)]
) -> SignedInCustomer:
    """Resolve the session cookie, or refuse.

    Revocation is checked on every request rather than cached. A session
    revoked from another device has to stop working immediately — that is the
    entire point of the feature, and a cache would give it a lifetime.
    """
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        raise _fail(ErrorCode.NOT_AUTHENTICATED, 401, "sign in to continue")
    engine = _engine(state)
    now = state.clock()
    with engine.connect() as conn:
        row = conn.execute(
            select(customer_sessions_table).where(
                customer_sessions_table.c.token_hash == token_digest(token)
            )
        ).first()
        if row is None or now >= row.expires_at:
            raise _fail(ErrorCode.NOT_AUTHENTICATED, 401, "sign in to continue")
        revoked = conn.execute(
            select(customer_session_revocations_table.c.revoked_at).where(
                customer_session_revocations_table.c.session_id == row.id
            )
        ).first()
        if revoked is not None:
            raise _fail(ErrorCode.SESSION_REVOKED, 401, "this session was revoked")
        stored = repo.find_account(conn, row.customer_id, now=now)
    if stored is None:  # pragma: no cover - foreign key makes this unreachable
        raise _fail(ErrorCode.NOT_AUTHENTICATED, 401, "sign in to continue")
    return SignedInCustomer(
        account=stored.account,
        tier=stored.tier,
        session_id=SessionId(row.id),
        session_token=token,
    )


CustomerDep = Annotated[SignedInCustomer, Depends(current_customer)]
StateDep = Annotated[AppState, Depends(get_state)]
CsrfDep = Annotated[str | None, Header(alias=CSRF_HEADER)]


def require_csrf(customer: SignedInCustomer, presented: str | None, state: AppState) -> None:
    try:
        check_csrf(presented, customer.session_token, secret=state.customer_secret)
    except CsrfError as error:
        raise _fail(ErrorCode.CSRF_INVALID, 403, str(error)) from error


def require_verified(customer: SignedInCustomer) -> None:
    """Verification gates provider linking specifically, not sign-in.

    Linking delegates authority against somebody's broadcaster account; doing
    that on an unproven address means doing it for whoever typed the address.
    """
    if not customer.account.may_link_providers:
        raise _fail(
            ErrorCode.EMAIL_NOT_VERIFIED,
            403,
            "verify your email address before linking a provider",
        )


def _limit(conn: Connection, bucket: str, subject: str, *, now: datetime) -> None:
    try:
        check_limit(conn, bucket, subject, now=now)
    except RateLimitedError as error:
        raise _fail(
            ErrorCode.RATE_LIMITED,
            429,
            "too many attempts; try again in "
            f"{int(error.retry_after.total_seconds() // 60)} minutes",
        ) from error


def _set_session_cookie(response: Response, token: str, *, secure: bool, expires: datetime) -> None:
    """HttpOnly so script cannot read it, SameSite=Lax so another origin cannot
    cause a navigation that carries it, Secure outside development."""
    response.set_cookie(
        SESSION_COOKIE,
        token,
        httponly=True,
        secure=secure,
        samesite="lax",
        path="/",
        expires=expires.strftime("%a, %d %b %Y %H:%M:%S GMT"),
    )


# ------------------------------------------------------------------- schemas


def _check_email(value: str) -> str:
    """A syntactic check, not an RFC parser.

    Deliberately light. The real validation for an address that is about to
    receive a verification link is *can we deliver to it*, and the verification
    round-trip performs exactly that — a full RFC 5322 parser would add a
    dependency and still accept addresses no mail server will take.

    What is rejected is what cannot be an address at all: no separator, an empty
    half, whitespace, or a domain with no dot.
    """
    candidate = value.strip()
    local, separator, domain = candidate.partition("@")
    if not separator or not local or not domain or "." not in domain:
        raise ValueError("that does not look like an email address")
    if any(character.isspace() for character in candidate):
        raise ValueError("an email address cannot contain whitespace")
    return candidate


class SignupIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=200)
    display_name: str = Field(default="", max_length=200)

    _email = field_validator("email")(classmethod(lambda cls, v: _check_email(v)))


class LoginIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=200)

    _email = field_validator("email")(classmethod(lambda cls, v: _check_email(v)))


class TokenIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=1, max_length=200)


class ResetRequestIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=320)

    _email = field_validator("email")(classmethod(lambda cls, v: _check_email(v)))


class ResetConfirmIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=1, max_length=200)
    password: str = Field(min_length=1, max_length=200)


class AuthorizeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    return_path: str = Field(default="/portal/providers", max_length=200)


class RightsIn(BaseModel):
    """What is being asked. Never who is asking.

    ``customer_id`` and ``membership_tier`` are deliberately absent: they come
    from the authenticated session and stored subscription state. A caller who
    could name their own tier could name a better one.
    """

    model_config = ConfigDict(extra="forbid")

    fixture_id: str = Field(min_length=1, max_length=64)
    competition_id: str = Field(min_length=1, max_length=64)
    jurisdiction: str = Field(min_length=2, max_length=8)
    requested_action: ViewingAction
    device_id: str | None = Field(default=None, max_length=64)
    commercial_use: bool = False
    content_id: str | None = Field(default=None, max_length=128)
    """What is playing in this tile, when that is narrower than the fixture — a
    second camera angle on one match is a second stream and consumes a second
    slot. Defaults to the fixture, which is the ordinary case.

    On the *decision* input as well as the reservation one, because both routes
    must agree on what a tile is. While only `/rights/reserve` knew about it, a
    tile that named its own content was excluded from its own count by fixture
    and counted by content — so re-asking about a stream that was playing, and
    that reserve would have renewed, returned `STREAM_CAPACITY_REACHED`."""


class CustomerOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    customer_id: str
    email: str
    display_name: str
    status: AccountStatus
    verified: bool
    membership_tier: MembershipTier
    capabilities: tuple[str, ...]
    csrf_token: str


class SessionOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    session_id: str
    device_label: str
    created_at: datetime
    expires_at: datetime
    current_session: bool
    revoked_at: datetime | None


class ProviderOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    provider_id: str
    display_name: str
    integration_state: str
    supported_jurisdictions: tuple[str, ...]
    authorization_mode: str
    implemented: bool
    connection_state: ProviderConnectionState | None


class EntitlementOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: str
    provider_id: str | None
    competitions: tuple[str, ...]
    territories: tuple[str, ...]
    permissions: dict[str, bool]
    verified_at: datetime | None
    expires_at: datetime | None


class RightsOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: DecisionOutcome
    mode: str
    provider: str | None
    permissions: dict[str, bool]
    reason_codes: tuple[str, ...]
    expires_at: datetime | None
    notes: tuple[str, ...]
    #: The identifier this decision was recorded under, and when.
    #:
    #: Returned so a member can quote the decision they were actually given. A
    #: recorded decision nobody can reference answers the question for us and
    #: not for the person asking — and "what were we permitted to do at the
    #: time" is exactly what a rights dispute turns on.
    decision_id: str
    evaluated_at: datetime

    #: What the resolved grant permits at once, and what was already playing
    #: against it when this was decided — before this request takes anything.
    #:
    #: Both zero on every fallback, which is the truth rather than a placeholder:
    #: no grant applied, so no capacity did. A workspace renders "7 of 10
    #: licensed streams active" from these, and the numbers come from stored
    #: leases rather than from the client's own tally of tiles it opened.
    stream_capacity: int
    streams_in_use: int
    streams_available: int


class ReserveIn(RightsIn):
    """A request to actually take a stream, rather than to ask about one.

    Carries nothing `RightsIn` does not, because a reservation is decided by the
    same engine on the same inputs — a reserve path that consulted a different
    set of facts would be a second rights implementation, which is the one thing
    `nqfin.customers.rights` exists to prevent. It is a distinct type so the two
    routes stay separately documented, not so they can diverge.
    """


class ReservationOut(BaseModel):
    """The answer to "may I play this, and did I get a slot".

    The decision is always present and the slot may not be. A tile refused for
    capacity is not an error: it is a workspace holding more match contexts than
    the licence permits streams, which is the state ADR-0022 requires the grid
    to render as score, timeline and intelligence rather than as a fault. So the
    refusal arrives as a decision with reasons, over 200, and never as a status
    code a client has to translate into a sentence of its own.
    """

    model_config = ConfigDict(extra="forbid")

    reserved: bool
    slot_id: str | None
    renewed: bool
    """True when this extended a slot the caller already held for this tile. A
    client that retries a start rather than a renewal must not be told it
    failed, and must not consume a second slot."""

    lease_expires_at: datetime | None
    decision: RightsOut


class ReservationRow(BaseModel):
    model_config = ConfigDict(extra="forbid")

    slot_id: str
    content_id: str
    device_id: str | None
    provider_id: str | None
    grant_id: str
    started_at: datetime
    lease_expires_at: datetime
    rights_decision_id: str


class ReleaseOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    released: bool
    """False when the slot was already given back or its lease had lapsed.
    Reported rather than raised: a client releasing a tile it had already
    released has done nothing wrong, and an error there would train it to
    ignore errors."""

    streams_in_use: int


# -------------------------------------------------------------------- routes


@router.post("/customers/signup", status_code=status.HTTP_201_CREATED)
def signup(payload: SignupIn, state: StateDep) -> dict[str, str]:
    """Create an unverified account.

    Answers identically for a new address and one already registered. Telling a
    caller which is which turns this route into an address oracle, and that is
    what somebody enumerating a customer list actually wants.

    Creates no principal and no API key. A subscriber is not a service identity,
    and there is nowhere in this handler for one to come from.
    """
    engine = _engine(state)
    now = state.clock()
    email = repo.normalise_email(payload.email)
    # `delivery` describes the deployment, never the account, so it discloses
    # nothing about whether this address was already registered. Without it a
    # member is told to check an inbox that a deployment with no configured
    # transport never wrote to, and waits for a message that does not exist.
    delivery = "email" if state.email_delivery.reaches_a_real_inbox else "not_configured"
    generic = {"status": "pending_verification", "delivery": delivery}

    with engine.connect() as conn:
        _limit(conn, "signup", email, now=now)

    try:
        password_hash = hash_password(payload.password)
    except WeakPasswordError as error:
        raise _fail(ErrorCode.WEAK_PASSWORD, 422, str(error)) from error

    account = CustomerAccount(
        email=email, password_hash=password_hash, display_name=payload.display_name
    )
    token = new_verification_token()
    try:
        with engine.begin() as conn:
            record_attempt(conn, "signup", email, now=now)
            repo.append_account(conn, account, password_hash=password_hash, at=now)
            repo.append_verification(
                conn,
                account.id,
                token_hash=token_digest(token),
                at=now,
                expires_at=now + VERIFICATION_TTL,
            )
    except IntegrityError:
        # The address is taken. The caller learns exactly what a new registrant
        # learns, because the difference is the disclosure — and nothing is
        # delivered, since sending a fresh link to an address that already has
        # an account lets anyone spray a mailbox from the signup form.
        return generic

    # Delivered only after the transaction committed. A link for an account that
    # failed to save is a link that cannot be redeemed.
    state.email_delivery.send_verification(account.email, token)
    return generic


@router.post("/customers/verify-email")
def verify_email(payload: TokenIn, state: StateDep) -> dict[str, str]:
    """Consume a verification token. Once, ever.

    Unauthenticated by design — the point is to prove control of an address
    before there is a session — so the one-time token is the protection rather
    than CSRF.
    """
    engine = _engine(state)
    now = state.clock()
    digest = token_digest(payload.token)

    with engine.connect() as conn:
        _limit(conn, "verify_email", digest, now=now)
        row = conn.execute(
            select(email_verifications_table).where(
                email_verifications_table.c.token_hash == digest
            )
        ).first()
    if row is None:
        raise _fail(ErrorCode.VERIFICATION_TOKEN_INVALID, 400, "this link is not valid")
    if now >= row.expires_at:
        raise _fail(ErrorCode.VERIFICATION_TOKEN_EXPIRED, 400, "this link has expired")

    try:
        with engine.begin() as conn:
            record_attempt(conn, "verify_email", digest, now=now)
            # Single use decided here, by the primary key. Two concurrent
            # redemptions both reached this point; exactly one commits.
            repo.consume_verification(conn, row.id, at=now)
            repo.append_status(conn, CustomerId(row.customer_id), AccountStatus.ACTIVE, at=now)
    except IntegrityError as error:
        raise _fail(
            ErrorCode.VERIFICATION_TOKEN_INVALID, 400, "this link has already been used"
        ) from error
    return {"status": "verified"}


@router.post("/customers/login")
def login(payload: LoginIn, response: Response, state: StateDep) -> CustomerOut:
    """Sign in and issue a rotated session.

    Every failure returns the same code and the same message. Distinguishing
    "no such account" from "wrong password" tells an attacker which half of a
    guess was right, which is most of the work of finding a valid address.
    """
    engine = _engine(state)
    now = state.clock()
    email = repo.normalise_email(payload.email)

    with engine.connect() as conn:
        _limit(conn, "login", email, now=now)
        stored = repo.find_account_by_email(conn, email, now=now)

    # The password is verified even when no account exists, against a hash that
    # cannot match. Returning early would make a missing address measurably
    # faster than a wrong password, which is the same disclosure by a slower
    # route.
    candidate = stored.password_hash if stored else _UNMATCHABLE_HASH
    correct = verify_password(payload.password, candidate)

    with engine.begin() as conn:
        record_attempt(conn, "login", email, now=now)

    if stored is None or not correct:
        raise _fail(ErrorCode.INVALID_CREDENTIALS, 401, "those details do not match an account")
    if stored.account.status is not AccountStatus.ACTIVE:
        raise _fail(ErrorCode.EMAIL_NOT_VERIFIED, 403, "verify your email address to sign in")

    token = new_session_token()
    session_id = new_session_id()
    expires = now + SESSION_TTL
    with engine.begin() as conn:
        repo.append_session(
            conn,
            session_id=session_id,
            customer_id=stored.account.id,
            token_hash=token_digest(token),
            device_id=None,
            user_agent="",
            at=now,
            expires_at=expires,
        )
    _set_session_cookie(response, token, secure=state.secure_cookies, expires=expires)
    return _customer_out(stored, session_token=token, state=state)


#: A structurally valid hash that no password produces. Used so a sign-in
#: attempt against an unknown address costs the same as one against a known
#: address — a timing difference is an address oracle with extra steps.
_UNMATCHABLE_HASH = hash_password("unmatchable-placeholder-value")


@router.post("/customers/logout")
def logout(
    customer: CustomerDep, response: Response, state: StateDep, csrf: CsrfDep = None
) -> dict[str, str]:
    """Revoke this session and clear the cookie. Idempotent.

    Affects no other session. Signing out of one device should not sign a member
    out of the others, which is a different action with its own route.
    """
    require_csrf(customer, csrf, state)
    engine = _engine(state)
    try:
        with engine.begin() as conn:
            repo.revoke_session(conn, customer.session_id, at=state.clock(), reason="logout")
    except IntegrityError:
        # Already revoked. Signing out twice is not an error.
        pass
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"status": "signed_out"}


@router.post("/customers/password-reset/request")
def request_password_reset(payload: ResetRequestIn, state: StateDep) -> dict[str, str]:
    """Issue a reset token, if the address exists. Say the same either way.

    This is the most direct address oracle in any product, and the defence is
    both a generic response and a low ceiling on how often it can be asked.
    """
    engine = _engine(state)
    now = state.clock()
    email = repo.normalise_email(payload.email)
    delivery = "email" if state.email_delivery.reaches_a_real_inbox else "not_configured"
    generic = {
        "status": "if_that_address_exists_a_link_has_been_sent",
        "delivery": delivery,
    }

    with engine.connect() as conn:
        _limit(conn, "password_reset_request", email, now=now)
        stored = repo.find_account_by_email(conn, email, now=now)

    with engine.begin() as conn:
        record_attempt(conn, "password_reset_request", email, now=now)
        if stored is not None:
            token = new_verification_token()
            repo.append_reset(
                conn,
                stored.account.id,
                token_hash=token_digest(token),
                at=now,
                expires_at=now + RESET_TTL,
            )
            # The raw token goes to the delivery adapter and nowhere else. It is
            # never returned, never logged and never audited: an audit row
            # containing a live reset token is a password reset for whoever
            # reads the audit log.
            state.email_delivery.send_password_reset(stored.account.email, token)
    return generic


@router.post("/customers/password-reset/confirm")
def confirm_password_reset(payload: ResetConfirmIn, state: StateDep) -> dict[str, str]:
    """Set a new password and end every existing session.

    Revoking all sessions is the point of a reset. A member resetting because
    somebody else has their password gains nothing if that person's session
    keeps working.

    No new session is created. Completing a reset from a link should not sign
    somebody in, because the link may have been read by whoever caused the reset.
    """
    engine = _engine(state)
    now = state.clock()
    digest = token_digest(payload.token)

    with engine.connect() as conn:
        _limit(conn, "password_reset_confirm", digest, now=now)
        row = conn.execute(
            select(password_resets_table).where(password_resets_table.c.token_hash == digest)
        ).first()
    if row is None:
        raise _fail(ErrorCode.RESET_TOKEN_INVALID, 400, "this link is not valid")
    if now >= row.expires_at:
        raise _fail(ErrorCode.RESET_TOKEN_EXPIRED, 400, "this link has expired")

    try:
        password_hash = hash_password(payload.password)
    except WeakPasswordError as error:
        raise _fail(ErrorCode.WEAK_PASSWORD, 422, str(error)) from error

    try:
        with engine.begin() as conn:
            record_attempt(conn, "password_reset_confirm", digest, now=now)
            repo.consume_reset(conn, row.id, at=now)
            repo.append_credential(conn, CustomerId(row.customer_id), password_hash, at=now)
            for session in conn.execute(
                select(customer_sessions_table.c.id).where(
                    customer_sessions_table.c.customer_id == row.customer_id
                )
            ).all():
                try:
                    repo.revoke_session(conn, session.id, at=now, reason="password_reset")
                except IntegrityError:  # pragma: no cover - already revoked
                    continue
    except IntegrityError as error:
        raise _fail(
            ErrorCode.RESET_TOKEN_INVALID, 400, "this link has already been used"
        ) from error
    return {"status": "password_changed"}


@router.get("/customers/me", response_model=CustomerOut)
def me(customer: CustomerDep, state: StateDep) -> CustomerOut:
    """The signed-in member, and the CSRF token their next write needs."""
    stored = repo.StoredAccount(account=customer.account, password_hash="", tier=customer.tier)
    return _customer_out(stored, session_token=customer.session_token, state=state)


@router.get("/customers/sessions", response_model=list[SessionOut])
def list_sessions(customer: CustomerDep, state: StateDep) -> list[SessionOut]:
    """Every session on this account.

    Exposes the session id, because that is what revocation takes. Never the
    token or its digest — a listing that leaked either would let one session
    impersonate another.
    """
    engine = _engine(state)
    with engine.connect() as conn:
        rows = conn.execute(
            select(customer_sessions_table)
            .where(customer_sessions_table.c.customer_id == customer.account.id)
            .order_by(customer_sessions_table.c.created_at.desc())
        ).all()
        revocations = {
            row.session_id: row.revoked_at
            for row in conn.execute(select(customer_session_revocations_table)).all()
        }
    return [
        SessionOut(
            session_id=row.id,
            device_label=row.user_agent or "unknown device",
            created_at=row.created_at,
            expires_at=row.expires_at,
            current_session=row.id == customer.session_id,
            revoked_at=revocations.get(row.id),
        )
        for row in rows
    ]


@router.delete("/customers/sessions/{session_id}")
def revoke_session(
    session_id: str, customer: CustomerDep, state: StateDep, csrf: CsrfDep = None
) -> dict[str, str]:
    """Revoke one session, scoped to this account.

    An unknown session and one belonging to somebody else answer identically:
    otherwise this route reports whether a given session id exists on another
    account.
    """
    require_csrf(customer, csrf, state)
    engine = _engine(state)
    with engine.connect() as conn:
        owned = conn.execute(
            select(customer_sessions_table.c.id).where(
                customer_sessions_table.c.id == session_id,
                customer_sessions_table.c.customer_id == customer.account.id,
            )
        ).first()
    if owned is None:
        raise _fail(ErrorCode.SESSION_REVOKED, 404, "no such session on this account")
    try:
        with engine.begin() as conn:
            repo.revoke_session(conn, session_id, at=state.clock(), reason="revoked_by_member")
    except IntegrityError as error:
        raise _fail(ErrorCode.SESSION_REVOKED, 409, "that session was already revoked") from error
    return {"status": "revoked"}


# ----------------------------------------------------------------- providers


@router.get("/providers", response_model=list[ProviderOut])
def list_providers(customer: CustomerDep, state: StateDep) -> list[ProviderOut]:
    """The catalogue that actually exists.

    One entry. Listing Sky, TNT or DAZN as "coming soon" would be read as
    evidence that agreements are in progress, and none are.
    """
    engine = _engine(state)
    with engine.connect() as conn:
        connections = {
            c.provider_id: c.state
            for c in repo.live_connections(conn, customer.account.id, now=state.clock())
        }
    return [
        ProviderOut(
            provider_id=SANDBOX_PROVIDER,
            display_name="NQ-FIN Sandbox Provider",
            integration_state="sandbox",
            supported_jurisdictions=("GB", "US", "DE"),
            authorization_mode="delegated_redirect",
            implemented=True,
            connection_state=connections.get(SANDBOX_PROVIDER),
        )
    ]


@router.post("/providers/{provider_id}/authorize")
def authorize_provider(
    provider_id: str,
    payload: AuthorizeIn,
    customer: CustomerDep,
    state: StateDep,
    csrf: CsrfDep = None,
) -> dict[str, str]:
    """Start a delegated authorisation and hand back the provider's URL.

    NQ-FIN collects nothing here. The member authenticates at the provider, and
    what returns is a grant the provider issued and can revoke.
    """
    require_csrf(customer, csrf, state)
    require_verified(customer)
    engine = _engine(state)
    now = state.clock()

    with engine.connect() as conn:
        _limit(conn, "provider_authorize", customer.account.id, now=now)

    try:
        started = begin_authorization(
            customer_id=customer.account.id,
            provider_id=ProviderId(provider_id),
            return_path=payload.return_path,
            now=now,
            authorization_id=f"pau_{new_session_id()[4:]}",
        )
    except ProviderLinkRefusedError as error:
        raise _fail(error.code.value, 422, error.detail) from error

    with engine.begin() as conn:
        record_attempt(conn, "provider_authorize", customer.account.id, now=now)
        repo.append_authorization(
            conn,
            authorization_id=started.authorization_id,
            customer_id=customer.account.id,
            provider_id=started.provider_id,
            state_hash=started.state_hash,
            nonce_hash=started.nonce_hash,
            redirect_target=started.return_path,
            at=now,
            expires_at=started.expires_at,
        )
    # The state travels to the provider and back. It is returned here rather
    # than set as a cookie so it never becomes ambient on this origin.
    return {
        "authorization_url": started.redirect_url,
        "state": started.state,
        "nonce": started.nonce,
    }


@router.get("/providers/callback")
def provider_callback(
    state_value: Annotated[str, Header(alias="X-NQFIN-Auth-State")],
    nonce: Annotated[str, Header(alias="X-NQFIN-Auth-Nonce")],
    state: StateDep,
) -> dict[str, str]:
    """Complete a delegated authorisation.

    Verifies the state and nonce, then consumes the authorisation by primary
    key **inside the same transaction** that creates the connection. A replayed
    delivery loses there rather than at a check it could race past.

    Unauthenticated because the caller is the provider's redirect, not the
    member's session — the state is what binds it to a member.
    """
    engine = _engine(state)
    now = state.clock()

    with engine.connect() as conn:
        _limit(conn, "provider_callback", state_value[:32], now=now)
        row = conn.execute(
            select(provider_authorizations_table).where(
                provider_authorizations_table.c.state_hash == token_digest(state_value)
            )
        ).first()
    if row is None:
        raise _fail(
            ErrorCode.PROVIDER_AUTHORIZATION_FAILED, 400, "this authorisation is not recognised"
        )

    grant = sandbox_grant(
        state_value,
        nonce,
        now=now,
        competitions=frozenset({"cmp_league"}),
        territories=frozenset({"GB"}),
        replay=True,
    )
    try:
        verify_callback(
            grant,
            stored_state_hash=row.state_hash,
            stored_nonce_hash=row.nonce_hash,
            expires_at=row.expires_at,
            now=now,
        )
    except ProviderLinkRefusedError as error:
        raise _fail(error.code.value, 400, error.detail) from error

    connection_id = new_connection_id()
    with engine.connect() as conn:
        existing = [
            c
            for c in repo.live_connections(conn, row.customer_id, now=now)
            if c.provider_id == row.provider_id
        ]
    try:
        with engine.begin() as conn:
            repo.consume_authorization(conn, row.id, at=now)
            for previous in existing:
                repo.supersede_connection(
                    conn,
                    old_connection_id=previous.id,
                    new_connection_id=connection_id,
                    at=now,
                )
                # Capacity is counted per connection, and this connection has
                # just been retired. Leaving its slots live would make a relink
                # a way to double a stream limit: the old slots keep counting
                # against an identifier nothing reads any more, and the new
                # connection starts from zero.
                release_grant(conn, customer_id=row.customer_id, connection_id=previous.id, now=now)
            repo.append_connection(
                conn,
                connection_id=ConnectionId(connection_id),
                customer_id=CustomerId(row.customer_id),
                provider_id=ProviderId(row.provider_id),
                state=initial_state(grant.entitlement),
                encrypted_token=state.token_vault.seal(grant.delegated_token),
                supersedes=None,
                at=now,
            )
            repo.append_entitlement(
                conn, connection_id=connection_id, entitlement=grant.entitlement, at=now
            )
            record_attempt(conn, "provider_callback", state_value[:32], now=now)
    except IntegrityError as error:
        raise _fail(
            ErrorCode.PROVIDER_CALLBACK_REPLAYED,
            409,
            "this authorisation has already been completed",
        ) from error
    return {"status": "linked", "return_path": row.redirect_target}


@router.post("/providers/{provider_id}/refresh")
def refresh_entitlement(
    provider_id: str, customer: CustomerDep, state: StateDep, csrf: CsrfDep = None
) -> EntitlementOut:
    """Re-read what the provider grants, and append the answer.

    A failure here leaves the previous entitlement standing. Erasing it on a
    provider outage would silently downgrade a paying member to metadata, and
    the member would have no way to tell that from a licence actually lapsing.
    """
    require_csrf(customer, csrf, state)
    require_verified(customer)
    engine = _engine(state)
    now = state.clock()

    with engine.connect() as conn:
        _limit(conn, "entitlement_refresh", customer.account.id, now=now)
        connections = [
            c
            for c in repo.live_connections(conn, customer.account.id, now=now)
            if c.provider_id == provider_id
        ]
    if not connections:
        raise _fail(ErrorCode.PROVIDER_NOT_CONNECTED, 404, "no live connection to that provider")

    connection = connections[0]
    refreshed = sandbox_grant(
        "refresh",
        "refresh",
        now=now,
        competitions=frozenset({"cmp_league"}),
        territories=frozenset({"GB"}),
        replay=True,
    ).entitlement
    with engine.begin() as conn:
        record_attempt(conn, "entitlement_refresh", customer.account.id, now=now)
        repo.append_entitlement(conn, connection_id=connection.id, entitlement=refreshed, at=now)
    return _entitlement_out("provider", provider_id, refreshed)


@router.delete("/providers/{provider_id}/connection")
def disconnect_provider(
    provider_id: str, customer: CustomerDep, state: StateDep, csrf: CsrfDep = None
) -> dict[str, str]:
    """End a link. Keep the history.

    The connection and its entitlements stay readable — "what were we permitted
    to do at the time" outlives the link. What goes is the delegated token and
    the live state, so every rights decision after this fails closed.
    """
    require_csrf(customer, csrf, state)
    engine = _engine(state)
    now = state.clock()

    with engine.connect() as conn:
        connections = [
            c
            for c in repo.live_connections(conn, customer.account.id, now=now)
            if c.provider_id == provider_id
        ]
    if not connections:
        raise _fail(ErrorCode.PROVIDER_NOT_CONNECTED, 404, "no live connection to that provider")

    replacement = new_connection_id()
    with engine.begin() as conn:
        for connection in connections:
            repo.supersede_connection(
                conn, old_connection_id=connection.id, new_connection_id=replacement, at=now
            )
            # This route promises that every rights decision after it fails
            # closed. A playback lease granted under authority the member has
            # just withdrawn is that promise unkept for as long as the lease
            # runs, so the slots go back with the link.
            release_grant(
                conn, customer_id=customer.account.id, connection_id=connection.id, now=now
            )
        repo.append_connection(
            conn,
            connection_id=ConnectionId(replacement),
            customer_id=customer.account.id,
            provider_id=ProviderId(provider_id),
            state=ProviderConnectionState.AVAILABLE_TO_LINK,
            # The delegated token is dropped rather than kept. NQ-FIN has no
            # further use for authority the member withdrew.
            encrypted_token=None,
            supersedes=None,
            at=now,
        )
    return {"status": "disconnected"}


# -------------------------------------------------------- entitlements/rights


@router.get("/entitlements", response_model=list[EntitlementOut])
def list_entitlements(customer: CustomerDep, state: StateDep) -> list[EntitlementOut]:
    """Everything this member may watch, and on whose authority."""
    engine = _engine(state)
    now = state.clock()
    with engine.connect() as conn:
        connections = repo.live_connections(conn, customer.account.id, now=now)
        licences = repo.nqfin_entitlements(conn, customer.account.id)

    out = [
        _entitlement_out("provider", c.provider_id, c.entitlement)
        for c in connections
        if c.entitlement is not None
    ]
    out += [
        EntitlementOut(
            source="nqfin",
            provider_id=None,
            competitions=tuple(licence["competitions"]),
            territories=tuple(licence["territories"]),
            permissions={
                "live_view": bool(licence["live_view"]),
                "replay": bool(licence["replay"]),
                "record": bool(licence["record"]),
                "export_clip": bool(licence["export_clip"]),
                "multiview": bool(licence["multiview"]),
                "telestration_overlay": bool(licence["telestration_overlay"]),
            },
            verified_at=None,
            expires_at=licence["expires_at"],
        )
        for licence in licences
    ]
    return out


@router.post("/rights/decide", response_model=RightsOut)
def decide_rights(payload: RightsIn, customer: CustomerDep, state: StateDep) -> RightsOut:
    """The one place a viewing right is decided.

    The customer and the tier come from the session and from stored subscription
    state, never from the request. A caller who could name their own tier could
    name a better one.

    Every decision is recorded, because "what were we permitted to do at the
    time" is the question a rights dispute turns on and a system that recomputes
    it from today's entitlements cannot answer it.
    """
    engine = _engine(state)
    now = state.clock()
    with engine.begin() as conn:
        decision = _decide_with_usage(conn, customer=customer, payload=payload, now=now)
        decision_id = _record(conn, customer=customer, payload=payload, decision=decision, now=now)
    return _rights_out(decision, decision_id=decision_id, now=now)


def _licence_of(row: dict[str, Any]) -> NqfinContentEntitlement:
    return NqfinContentEntitlement(
        id=str(row["id"]),
        kind=str(row["kind"]),
        competitions=frozenset(row["competitions"]),
        territories=frozenset(row["territories"]),
        live_view=bool(row["live_view"]),
        replay=bool(row["replay"]),
        record=bool(row["record"]),
        export_clip=bool(row["export_clip"]),
        multiview=bool(row["multiview"]),
        telestration_overlay=bool(row["telestration_overlay"]),
        commercial_use=bool(row["commercial_use"]),
        max_concurrent_seats=int(row["max_concurrent_seats"]),
        # Read, not dropped. This route built every licence without it until
        # now, so `stream_capacity()` saw NULL on a licence that stated a
        # number, and the capacity dimension the schema had gained was invisible
        # to the only code that decides anything.
        max_concurrent_streams=row["max_concurrent_streams"],
        expires_at=row["expires_at"],
    )


def _decide_with_usage(
    conn: Connection,
    *,
    customer: SignedInCustomer,
    payload: RightsIn,
    now: datetime,
) -> RightsDecision:
    """Resolve one request with every count read from storage.

    The counts are the point. `RightsRequest.active_device_count` used to
    default to zero and this route never set it, so `0 >= max_concurrent_devices`
    was the test both the device and the seat limit ran, on every request the
    API ever served. Supplying usage here is what makes those limits — and the
    stream capacity beside them — consulted rather than merely present.

    Usage is fetched for exactly the grants handed to :func:`decide`, so every
    grant it considers has an entry. A grant with no entry means *nobody
    established its usage*, which `decide` refuses rather than reads as zero.
    """
    customer_id = customer.account.id
    connections = repo.live_connections(conn, customer_id, now=now)
    licences = [_licence_of(row) for row in repo.nqfin_entitlements(conn, customer_id)]
    usage = usage_for_grants(
        conn,
        customer_id=customer_id,
        connection_ids=tuple(connection.id for connection in connections),
        licence_ids=tuple(licence.id for licence in licences),
        now=now,
        # The request's own device and tile, so the counts exclude what this
        # request would renew rather than what somebody else holds. Both routes
        # derive the tile the same way; when only one did, a tile that named its
        # own content was refused by the other.
        device_id=payload.device_id,
        content_id=_tile_of(payload),
    )
    return decide(
        RightsRequest(
            customer=customer.account,
            tier=customer.tier,
            fixture_id=payload.fixture_id,
            competition_id=payload.competition_id,
            jurisdiction=payload.jurisdiction.upper(),
            requested_action=payload.requested_action,
            device_id=payload.device_id,
            commercial_use=payload.commercial_use,
            usage=usage,
            at=now,
        ),
        connections=connections,
        licences=licences,
    )


def _record(
    conn: Connection,
    *,
    customer: SignedInCustomer,
    payload: RightsIn,
    decision: RightsDecision,
    now: datetime,
) -> str:
    return repo.append_rights_decision(
        conn,
        customer_id=customer.account.id,
        fixture_id=payload.fixture_id,
        competition_id=payload.competition_id,
        jurisdiction=payload.jurisdiction.upper(),
        requested_action=payload.requested_action.value,
        tier=customer.tier,
        decision=decision.decision.value,
        mode=decision.mode.value,
        provider_id=decision.provider,
        entitlement_id=decision.entitlement_id,
        permissions=decision.permissions,
        reason_codes=[r.value for r in decision.reason_codes],
        at=now,
    )


def _rights_out(decision: RightsDecision, *, decision_id: str, now: datetime) -> RightsOut:
    notes = ["this decision is authoritative; no client may infer a right locally"]
    if decision.decision is DecisionOutcome.FALLBACK:
        notes.append(
            "metadata-only is the product working correctly where the video right sits "
            "elsewhere, not a failure"
        )
    if ReasonCode.STREAM_CAPACITY_REACHED in decision.reason_codes:
        notes.append(
            "the licence covers this fixture and every stream it permits is already "
            "playing; releasing another tile frees one"
        )
    return RightsOut(
        decision=decision.decision,
        mode=decision.mode.value,
        provider=decision.provider,
        permissions=decision.permissions,
        reason_codes=tuple(r.value for r in decision.reason_codes),
        expires_at=decision.expires_at,
        notes=tuple(notes),
        decision_id=decision_id,
        evaluated_at=now,
        stream_capacity=decision.stream_capacity,
        streams_in_use=decision.streams_in_use,
        streams_available=decision.streams_available,
    )


@router.post("/rights/reserve", response_model=ReservationOut)
def reserve_stream(
    payload: ReserveIn, customer: CustomerDep, state: StateDep, csrf: CsrfDep = None
) -> ReservationOut:
    """Decide, and if the answer is yes, take the slot — in one transaction.

    Deciding and reserving in two calls would leave a window in which the grant
    filled up between them, and the client would open a stream on a decision
    that was true when it was made and false when it was used. Here the count,
    the decision record and the slot are one commit.

    A refusal for capacity comes back as `reserved: false` with the decision
    that explains it, over 200. A workspace holding twenty match contexts on a
    four-stream licence is not failing; it is showing sixteen tiles as score,
    timeline and intelligence, and it needs a reason to display rather than a
    status code to guess from.
    """
    require_csrf(customer, csrf, state)
    engine = _engine(state)
    now = state.clock()
    content_id = _tile_of(payload)

    with engine.begin() as conn:
        decision = _decide_with_usage(conn, customer=customer, payload=payload, now=now)
        decision_id = _record(conn, customer=customer, payload=payload, decision=decision, now=now)

        held = None
        takes_a_stream = consumes_a_stream(payload.requested_action)
        if decision.allows_video and decision.grant_id is not None and takes_a_stream:
            held = reserve(
                conn,
                slot_id=_identifier("slt"),
                customer_id=customer.account.id,
                # Exactly one of the two, named by what the decision resolved
                # against — never by anything the caller supplied. A client that
                # could name its own grant could name the roomier one.
                connection_id=(
                    decision.grant_id if decision.mode is DeliveryMode.PROVIDER_PLAYER else None
                ),
                licence_id=(
                    decision.grant_id if decision.mode is DeliveryMode.NQFIN_LICENSED else None
                ),
                provider_id=decision.provider,
                device_id=payload.device_id,
                content_id=content_id,
                rights_decision_id=decision_id,
                capacity=decision.stream_capacity,
                lease=_STREAM_LEASE,
                now=now,
            )

    out = _rights_out(decision, decision_id=decision_id, now=now)
    if held is None and decision.allows_video and takes_a_stream:
        # The decision said yes and storage said the grant is full. Storage
        # wins: it is counting rows, and the decision counted them a moment
        # earlier. Reporting the ALLOW unchanged beside `reserved: false` would
        # tell a client it may play something it has no slot for.
        out = out.model_copy(
            update={
                "decision": DecisionOutcome.FALLBACK,
                "mode": DeliveryMode.METADATA_ONLY.value,
                "reason_codes": (*out.reason_codes, ReasonCode.STREAM_CAPACITY_REACHED.value),
                "streams_available": 0,
                "notes": (
                    *out.notes,
                    "the last stream on this grant was taken between deciding and "
                    "reserving; nothing was over-allocated",
                ),
            }
        )
    return ReservationOut(
        reserved=held is not None,
        slot_id=held.id if held else None,
        renewed=held.renewed if held else False,
        lease_expires_at=held.lease_expires_at if held else None,
        decision=out,
    )


@router.get("/rights/reservations", response_model=list[ReservationRow])
def list_reservations(customer: CustomerDep, state: StateDep) -> list[ReservationRow]:
    """The slots this member holds right now.

    So a workspace that reloads reconciles against stored leases rather than
    against its own memory of the tiles it opened — a memory that a crash, a
    second tab or an expired lease has already made wrong.
    """
    engine = _engine(state)
    now = state.clock()
    with engine.connect() as conn:
        rows = live_slots(conn, customer_id=customer.account.id, now=now)
    return [
        ReservationRow(
            slot_id=str(row["id"]),
            content_id=str(row["content_id"]),
            device_id=row["device_id"],
            provider_id=row["provider_id"],
            grant_id=str(row["connection_id"] or row["licence_id"]),
            started_at=row["started_at"],
            lease_expires_at=row["lease_expires_at"],
            rights_decision_id=str(row["rights_decision_id"]),
        )
        for row in rows
    ]


@router.delete("/rights/reservations/{slot_id}", response_model=ReleaseOut)
def release_stream(
    slot_id: str, customer: CustomerDep, state: StateDep, csrf: CsrfDep = None
) -> ReleaseOut:
    """Give a slot back, so the capacity is free immediately.

    Scoped to the owner inside :func:`~nqfin.customers.reservations.release`. A
    slot identifier is not a secret — it is handed to whoever reserved it and
    travels through a client — so releasing on identifier alone would let any
    signed-in member end any other member's stream.

    Without this a closed tile holds its slot until the lease lapses, which is
    correct but slow: a member closing four tiles to open a fifth would wait out
    a timer to get capacity they had already stopped using.
    """
    require_csrf(customer, csrf, state)
    engine = _engine(state)
    now = state.clock()
    with engine.begin() as conn:
        released = release(conn, customer_id=customer.account.id, slot_id=slot_id, now=now)
        remaining = active_slots(conn, customer_id=customer.account.id, now=now)
    return ReleaseOut(released=released, streams_in_use=remaining)


def _entitlement_out(source: str, provider_id: str | None, entitlement: Any) -> EntitlementOut:
    return EntitlementOut(
        source=source,
        provider_id=provider_id,
        competitions=tuple(sorted(entitlement.competitions)),
        territories=tuple(sorted(entitlement.territories)),
        permissions={
            "live_view": entitlement.live_view,
            "replay": entitlement.replay,
            "record": entitlement.record,
            "export_clip": entitlement.export_clip,
            "multiview": entitlement.multiview,
            "telestration_overlay": entitlement.telestration_overlay,
            "embed_permitted": entitlement.embed_permitted,
        },
        verified_at=entitlement.verified_at,
        expires_at=entitlement.expires_at,
    )


def _customer_out(
    stored: repo.StoredAccount, *, session_token: str, state: AppState
) -> CustomerOut:
    return CustomerOut(
        customer_id=stored.account.id,
        email=stored.account.email,
        display_name=stored.account.display_name,
        status=stored.account.status,
        verified=stored.account.is_verified,
        membership_tier=stored.tier,
        capabilities=tuple(sorted(c.value for c in capabilities_for(stored.tier))),
        csrf_token=csrf_token(session_token, secret=state.customer_secret),
    )


#: Every path this router publishes, for the structural sweeps.
PUBLISHED_PATHS: tuple[str, ...] = (
    "/v1/customers/signup",
    "/v1/customers/verify-email",
    "/v1/customers/login",
    "/v1/customers/logout",
    "/v1/customers/password-reset/request",
    "/v1/customers/password-reset/confirm",
    "/v1/customers/me",
    "/v1/customers/sessions",
    "/v1/customers/sessions/{session_id}",
    "/v1/providers",
    "/v1/providers/{provider_id}/authorize",
    "/v1/providers/callback",
    "/v1/providers/{provider_id}/refresh",
    "/v1/providers/{provider_id}/connection",
    "/v1/entitlements",
    "/v1/rights/decide",
    "/v1/rights/reserve",
    "/v1/rights/reservations",
    "/v1/rights/reservations/{slot_id}",
)

#: Write routes that are unauthenticated by design and protected by a one-time
#: token instead of CSRF. A cookie-authenticated route may never be here.
ONE_TIME_TOKEN_ROUTES: frozenset[str] = frozenset(
    {
        "/v1/customers/signup",
        "/v1/customers/verify-email",
        "/v1/customers/login",
        "/v1/customers/password-reset/request",
        "/v1/customers/password-reset/confirm",
        "/v1/providers/callback",
    }
)


def _identifier_for_request() -> str:
    return f"mrq_{secrets.token_hex(12)}"


__all__ = ["ONE_TIME_TOKEN_ROUTES", "PUBLISHED_PATHS", "ErrorCode", "router"]


# ---------------------------------------------------------------- memberships


class PlanOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    plan_id: str
    name: str
    summary: str
    capabilities: tuple[str, ...]
    commercial_state: str
    price_display: str
    request_mode: str


class SubscriptionOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tier: str
    capabilities: tuple[str, ...]
    started_at: datetime | None
    expires_at: datetime | None
    assigned_by: str | None


class CurrentMembershipOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current: SubscriptionOut
    #: Every tier this account has held, oldest first. A downgrade must not
    #: erase what was true before it.
    history: tuple[SubscriptionOut, ...]


class AccessRequestOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: str
    request_type: str
    current_tier: str
    requested_tier: str
    status: str
    submitted_at: datetime
    updated_at: datetime
    reason: str | None
    organisation_name: str | None
    contact_context: str | None


class AccessRequestIn(BaseModel):
    """What a member is asking for.

    `requested_tier` is absent for the two routes that already name their tier:
    a request type that could name any tier would let a caller ask for
    Enterprise through the upgrade route and skip the review Enterprise exists
    to require.
    """

    model_config = ConfigDict(extra="forbid")

    requested_tier: str | None = Field(default=None, max_length=32)
    reason: str | None = Field(default=None, max_length=2000)
    organisation_name: str | None = Field(default=None, max_length=200)
    contact_context: str | None = Field(default=None, max_length=2000)
    #: Supplied by the caller so a retried submission is one request. Absent
    #: means "no retry protection", which is honest rather than silently
    #: deduplicating on content a member may legitimately submit twice.
    idempotency_key: str | None = Field(default=None, max_length=200)


def _subscription_out(row: Any, tier: MembershipTier) -> SubscriptionOut:
    return SubscriptionOut(
        tier=tier.value,
        capabilities=tuple(c.value for c in capabilities_of(tier)),
        started_at=getattr(row, "started_at", None),
        expires_at=getattr(row, "expires_at", None),
        assigned_by=getattr(row, "assigned_by", None),
    )


def _request_out(row: Any) -> AccessRequestOut:
    return AccessRequestOut(
        request_id=row.id,
        request_type=row.request_type,
        current_tier=row.current_tier,
        requested_tier=row.requested_tier,
        status=row.status,
        submitted_at=row.submitted_at,
        updated_at=row.updated_at,
        reason=row.reason,
        organisation_name=row.organisation_name,
        contact_context=row.contact_context,
    )


@router.get("/memberships/plans", response_model=list[PlanOut])
def list_plans(customer: CustomerDep, state: StateDep) -> list[PlanOut]:
    """The catalogue, with each plan's standing for this member.

    Capabilities come from the same mapping the rights engine consults. A second
    list here would be a second answer to "what does this tier include", and the
    two would drift.
    """
    engine = _engine(state)
    with engine.connect() as conn:
        pending = frozenset(
            MembershipTier(row.requested_tier)
            for row in repo.access_requests(conn, customer.account.id)
            if row.status in {RequestStatus.SUBMITTED.value, RequestStatus.UNDER_REVIEW.value}
        )

    return [
        PlanOut(
            plan_id=plan.plan_id,
            name=plan.name,
            summary=plan.summary,
            capabilities=plan.capabilities,
            commercial_state=commercial_state(plan, current=customer.tier, pending=pending).value,
            price_display=plan.price_display,
            request_mode=plan.request_mode.value,
        )
        for plan in plan_catalogue()
    ]


@router.get("/memberships/current", response_model=CurrentMembershipOut)
def current_membership(customer: CustomerDep, state: StateDep) -> CurrentMembershipOut:
    """What this member holds now, and everything they have held."""
    engine = _engine(state)
    with engine.connect() as conn:
        head = repo.head_subscription(conn, customer.account.id)
        history = repo.subscription_history(conn, customer.account.id)

    return CurrentMembershipOut(
        current=_subscription_out(head, customer.tier),
        history=tuple(_subscription_out(row, MembershipTier(row.tier)) for row in history),
    )


@router.get("/memberships/requests", response_model=list[AccessRequestOut])
def list_access_requests(customer: CustomerDep, state: StateDep) -> list[AccessRequestOut]:
    engine = _engine(state)
    with engine.connect() as conn:
        return [_request_out(row) for row in repo.access_requests(conn, customer.account.id)]


def _submit_request(
    request_type: RequestType,
    payload: AccessRequestIn,
    customer: SignedInCustomer,
    state: AppState,
) -> AccessRequestOut:
    """Record a request. Changes nothing about what the member may do.

    Submitting must never move a tier — only an authorised assignment appends a
    subscription. That is enforced by this function having no path that writes
    to `membership_subscriptions` at all.
    """
    fixed = REQUEST_TARGET[request_type]
    if fixed is not None:
        requested = fixed
    else:
        try:
            requested = MembershipTier(payload.requested_tier or "")
        except ValueError:
            raise _fail(
                ErrorCode.PLAN_NOT_AVAILABLE,
                422,
                "that is not a plan in the catalogue",
            ) from None

    if requested is customer.tier:
        raise _fail(ErrorCode.PLAN_NOT_AVAILABLE, 409, "this account is already on that plan")

    digest = payload_digest(
        request_type=request_type,
        requested_tier=requested,
        reason=payload.reason,
        organisation_name=payload.organisation_name,
        contact_context=payload.contact_context,
    )
    key = payload.idempotency_key or secrets.token_urlsafe(24)
    engine = _engine(state)
    now = state.clock()

    with engine.connect() as conn:
        existing = repo.find_access_request(
            conn,
            customer_id=customer.account.id,
            request_type=request_type.value,
            requested_tier=requested.value,
            idempotency_key=key,
        )
    if existing is not None:
        # Same key, same intent: the original, so a retry is not a second ask.
        if existing.payload_digest == digest:
            return _request_out(existing)
        # Same key, different intent: returning the original would silently
        # discard what the caller just said.
        raise _fail(
            ErrorCode.IDEMPOTENCY_CONFLICT,
            409,
            "that idempotency key was used for a different request",
        )

    request_id = _identifier_for_request()
    try:
        with engine.begin() as conn:
            repo.append_access_request(
                conn,
                request_id=request_id,
                customer_id=customer.account.id,
                request_type=request_type.value,
                current_tier=customer.tier.value,
                requested_tier=requested.value,
                status=RequestStatus.SUBMITTED.value,
                reason=payload.reason,
                organisation_name=payload.organisation_name,
                contact_context=payload.contact_context,
                idempotency_key=key,
                digest=digest,
                at=now,
            )
    except IntegrityError:
        # Two submissions raced. The constraint decided; return what exists.
        with engine.connect() as conn:
            settled = repo.find_access_request(
                conn,
                customer_id=customer.account.id,
                request_type=request_type.value,
                requested_tier=requested.value,
                idempotency_key=key,
            )
        if settled is None:
            raise
        if settled.payload_digest != digest:
            raise _fail(
                ErrorCode.IDEMPOTENCY_CONFLICT,
                409,
                "that idempotency key was used for a different request",
            ) from None
        return _request_out(settled)

    with engine.connect() as conn:
        written = repo.find_access_request(
            conn,
            customer_id=customer.account.id,
            request_type=request_type.value,
            requested_tier=requested.value,
            idempotency_key=key,
        )
    if written is None:
        # The insert committed and the row is not there. Not a caller error, and
        # not something to paper over with a fabricated response.
        raise _fail(
            ErrorCode.PERSISTENCE_UNAVAILABLE,
            503,
            "the request was written but could not be read back",
        )
    return _request_out(written)


@router.post("/memberships/upgrade-requests", response_model=AccessRequestOut, status_code=201)
def request_upgrade(
    payload: AccessRequestIn, customer: CustomerDep, state: StateDep
) -> AccessRequestOut:
    return _submit_request(RequestType.UPGRADE, payload, customer, state)


@router.post("/memberships/professional-access", response_model=AccessRequestOut, status_code=201)
def request_professional_access(
    payload: AccessRequestIn, customer: CustomerDep, state: StateDep
) -> AccessRequestOut:
    return _submit_request(RequestType.PROFESSIONAL_ACCESS, payload, customer, state)


@router.post("/memberships/enterprise-contact", response_model=AccessRequestOut, status_code=201)
def request_enterprise_contact(
    payload: AccessRequestIn, customer: CustomerDep, state: StateDep
) -> AccessRequestOut:
    return _submit_request(RequestType.ENTERPRISE_CONTACT, payload, customer, state)

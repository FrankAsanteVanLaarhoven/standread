"""One function per customer act, and the reads that resolve current state.

Same discipline as :mod:`nqfin.persistence.repositories`: each function writes
exactly the rows its act creates, on a connection the caller owns, with no
commit of its own. No generic row writer — a table reachable from every route is
a table any route can corrupt.

The reads are the other half of the insert-only design. Current status, current
password, current subscription and current entitlement are all *the latest row*,
so each has a resolver here rather than a mutable column somewhere.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import insert, select
from sqlalchemy.engine import Connection, Row

from nqfin.customers.coverage import RightsCompetitionBinding
from nqfin.customers.models import (
    AccountStatus,
    ConnectionId,
    CustomerAccount,
    CustomerId,
    MembershipSubscription,
    MembershipTier,
    ProviderConnection,
    ProviderConnectionState,
    ProviderEntitlement,
    ProviderId,
    RightsCompetitionId,
    SessionId,
)
from nqfin.customers.tables import (
    consent_records_table,
    customer_accounts_table,
    customer_credentials_table,
    customer_devices_table,
    customer_session_revocations_table,
    customer_sessions_table,
    customer_status_events_table,
    email_verification_consumptions_table,
    email_verifications_table,
    membership_access_requests_table,
    membership_subscriptions_table,
    nqfin_content_entitlements_table,
    nqfin_entitlement_grants_table,
    password_reset_consumptions_table,
    password_resets_table,
    provider_authorization_consumptions_table,
    provider_authorizations_table,
    provider_connections_table,
    provider_entitlements_table,
    rights_competition_bindings_table,
    rights_decisions_table,
)


def _identifier(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:24]}"


def normalise_email(email: str) -> str:
    """Lowercase and strip, and nothing more.

    Deliberately not "canonicalising" — no dot-stripping, no plus-tag removal.
    Those rules are provider-specific, wrong for most domains, and would let one
    person be silently locked out of an address that is genuinely theirs.
    """
    return email.strip().lower()


# ------------------------------------------------------------------- writes


def append_account(
    conn: Connection, account: CustomerAccount, *, password_hash: str, at: datetime
) -> None:
    """The account, its first credential and its opening status, together.

    One call because an account with no credential cannot sign in and an account
    with no status has no state — neither is a row anybody should be able to
    create on its own.
    """
    conn.execute(
        insert(customer_accounts_table),
        {
            "id": account.id,
            "email": normalise_email(account.email),
            "display_name": account.display_name,
            "organisation_id": account.organisation_id,
            "created_at": at,
        },
    )
    conn.execute(
        insert(customer_credentials_table),
        {
            "id": _identifier("crd"),
            "customer_id": account.id,
            "password_hash": password_hash,
            "created_at": at,
        },
    )
    append_status(conn, account.id, AccountStatus.PENDING_VERIFICATION, at=at)


def append_status(
    conn: Connection,
    customer_id: CustomerId,
    status: AccountStatus,
    *,
    at: datetime,
    reason: str = "",
) -> None:
    conn.execute(
        insert(customer_status_events_table),
        {
            "id": _identifier("cse"),
            "customer_id": customer_id,
            "status": status.value,
            "reason": reason,
            "recorded_at": at,
        },
    )


def append_credential(
    conn: Connection, customer_id: CustomerId, password_hash: str, *, at: datetime
) -> None:
    """A password change. A new row, never an overwrite, so "was this changed
    before or after the incident" stays answerable."""
    conn.execute(
        insert(customer_credentials_table),
        {
            "id": _identifier("crd"),
            "customer_id": customer_id,
            "password_hash": password_hash,
            "created_at": at,
        },
    )


def append_verification(
    conn: Connection,
    customer_id: CustomerId,
    *,
    token_hash: str,
    at: datetime,
    expires_at: datetime,
) -> str:
    verification_id = _identifier("vrf")
    conn.execute(
        insert(email_verifications_table),
        {
            "id": verification_id,
            "customer_id": customer_id,
            "token_hash": token_hash,
            "created_at": at,
            "expires_at": expires_at,
        },
    )
    return verification_id


def consume_verification(conn: Connection, verification_id: str, *, at: datetime) -> None:
    """Single use, decided by the primary key.

    Two concurrent redemptions both find nothing here and both arrive; exactly
    one commits and the other gets an integrity error. A `consumed` flag checked
    before an update is a window they both fit through, and the prize for
    winning it twice is an account somebody else verified.
    """
    conn.execute(
        insert(email_verification_consumptions_table),
        {"verification_id": verification_id, "consumed_at": at},
    )


def append_reset(
    conn: Connection,
    customer_id: CustomerId,
    *,
    token_hash: str,
    at: datetime,
    expires_at: datetime,
) -> str:
    reset_id = _identifier("rst")
    conn.execute(
        insert(password_resets_table),
        {
            "id": reset_id,
            "customer_id": customer_id,
            "token_hash": token_hash,
            "created_at": at,
            "expires_at": expires_at,
        },
    )
    return reset_id


def consume_reset(conn: Connection, reset_id: str, *, at: datetime) -> None:
    conn.execute(
        insert(password_reset_consumptions_table),
        {"reset_id": reset_id, "consumed_at": at},
    )


def append_session(
    conn: Connection,
    *,
    session_id: SessionId,
    customer_id: CustomerId,
    token_hash: str,
    device_id: str | None,
    user_agent: str,
    at: datetime,
    expires_at: datetime,
) -> None:
    conn.execute(
        insert(customer_sessions_table),
        {
            "id": session_id,
            "customer_id": customer_id,
            "token_hash": token_hash,
            "device_id": device_id,
            "user_agent": user_agent[:400],
            "created_at": at,
            "expires_at": expires_at,
        },
    )


def revoke_session(conn: Connection, session_id: str, *, at: datetime, reason: str = "") -> None:
    """Its own row, so that a session was revoked and when stays evidence.

    Also the concurrency control: two simultaneous revocations of one session
    collide on the primary key, so exactly one commits and the other is told the
    session was already revoked.
    """
    conn.execute(
        insert(customer_session_revocations_table),
        {"session_id": session_id, "revoked_at": at, "reason": reason},
    )


def append_device(
    conn: Connection, *, device_id: str, customer_id: CustomerId, label: str, at: datetime
) -> None:
    conn.execute(
        insert(customer_devices_table),
        {"id": device_id, "customer_id": customer_id, "label": label[:200], "first_seen_at": at},
    )


def append_subscription(conn: Connection, subscription: MembershipSubscription) -> None:
    conn.execute(
        insert(membership_subscriptions_table),
        {
            "id": _identifier("sub"),
            "customer_id": subscription.customer_id,
            "tier": subscription.tier.value,
            "organisation_id": subscription.organisation_id,
            "started_at": subscription.started_at,
            "expires_at": subscription.expires_at,
        },
    )


def append_authorization(
    conn: Connection,
    *,
    authorization_id: str,
    customer_id: CustomerId,
    provider_id: ProviderId,
    state_hash: str,
    nonce_hash: str,
    redirect_target: str,
    at: datetime,
    expires_at: datetime,
) -> None:
    conn.execute(
        insert(provider_authorizations_table),
        {
            "id": authorization_id,
            "customer_id": customer_id,
            "provider_id": provider_id,
            "state_hash": state_hash,
            "nonce_hash": nonce_hash,
            "redirect_target": redirect_target,
            "created_at": at,
            "expires_at": expires_at,
        },
    )


def consume_authorization(conn: Connection, authorization_id: str, *, at: datetime) -> None:
    """The defence against a replayed callback, at the storage tier.

    A replayed delegated-authorisation callback is the classic attack on this
    flow. Checked-then-written, two deliveries both pass; keyed on the
    authorisation, the second loses.
    """
    conn.execute(
        insert(provider_authorization_consumptions_table),
        {"authorization_id": authorization_id, "consumed_at": at},
    )


def append_connection(
    conn: Connection,
    *,
    connection_id: ConnectionId,
    customer_id: CustomerId,
    provider_id: ProviderId,
    state: ProviderConnectionState,
    encrypted_token: bytes | None,
    supersedes: str | None,
    at: datetime,
) -> None:
    conn.execute(
        insert(provider_connections_table),
        {
            "id": connection_id,
            "customer_id": customer_id,
            "provider_id": provider_id,
            "state": state.value,
            "encrypted_token": encrypted_token,
            "supersedes_connection_id": supersedes,
            "linked_at": at,
            "last_verified_at": at,
        },
    )


def supersede_connection(
    conn: Connection, *, old_connection_id: str, new_connection_id: str, at: datetime
) -> None:
    """Mark a connection replaced by appending its successor's back-reference.

    The partial unique index allows exactly one live connection per customer and
    provider, so this is what lets a relink commit at all: the new row carries
    ``supersedes_connection_id``, and the old head must be given one too.
    """
    conn.execute(
        provider_connections_table.update()
        .where(provider_connections_table.c.id == old_connection_id)
        .values(supersedes_connection_id=new_connection_id)
    )


def append_entitlement(
    conn: Connection, *, connection_id: str, entitlement: ProviderEntitlement, at: datetime
) -> None:
    """A refresh appends. The previous answer stays readable, which matters when
    somebody asks why a fixture was playable last week."""
    conn.execute(
        insert(provider_entitlements_table),
        {
            "id": _identifier("ent"),
            "connection_id": connection_id,
            "competitions": sorted(entitlement.competitions),
            "territories": sorted(entitlement.territories),
            "live_view": entitlement.live_view,
            "replay": entitlement.replay,
            "record": entitlement.record,
            "export_clip": entitlement.export_clip,
            "multiview": entitlement.multiview,
            "telestration_overlay": entitlement.telestration_overlay,
            "embed_permitted": entitlement.embed_permitted,
            "max_concurrent_devices": entitlement.max_concurrent_devices,
            # Written rather than defaulted. The column existed one revision
            # before this line did, and a column no writer fills is the same
            # defect as a gate no caller populates — the difference being that
            # this one would have read back as NULL, which `stream_capacity()`
            # correctly treats as "no capacity granted" and would have refused
            # every multiview stream a provider actually licensed.
            "max_concurrent_streams": entitlement.max_concurrent_streams,
            "verified_at": entitlement.verified_at or at,
            "expires_at": entitlement.expires_at,
        },
    )


def record_binding(
    conn: Connection,
    *,
    rights_holder_id: str,
    rights_competition_id: str,
    match_competition_id: str,
    recorded_by_principal: str,
    at: datetime,
    note: str | None = None,
) -> str:
    """Record what one rights holder means by one of its own competition terms.

    The only writer. Routers do not reach `rights_competition_bindings`
    directly, because this is the one place that can refuse a structurally
    impossible binding — and a second writer would be a second set of rules.

    **The only rejection is an empty identifier**, and the invariant it protects
    is that an identifier must identify something. A blank cannot denote a
    holder, a term or a competition, so the row could not be read by anything.

    An earlier version also refused a binding whose `rights_holder_id` and
    `match_competition_id` were the same string. That was wrong, and it was the
    same mistake this whole table exists to eliminate: the two are different
    semantic types in different namespaces, so a shared literal conveys nothing
    — including nothing suspicious. Rejecting on textual coincidence is
    lexical inference wearing a validation costume. **Lexical equality never
    creates authority, and lexical inequality never removes it; only explicit
    domain relationships do**, and that rule cuts both ways or it is not a rule.

    **It does not impose one-to-one.** A holder may bind one term to many
    competitions and many terms to one competition; only an exact repeat of all
    three values is refused, by the table's own uniqueness, because that is a
    duplicate rather than a revision.
    """
    for name, value in (
        ("rights_holder_id", rights_holder_id),
        ("rights_competition_id", rights_competition_id),
        ("match_competition_id", match_competition_id),
        ("recorded_by_principal", recorded_by_principal),
    ):
        if not value or not value.strip():
            raise ValueError(f"{name} must be a non-empty identifier")
    binding_id = _identifier("rcb")
    conn.execute(
        insert(rights_competition_bindings_table),
        {
            "id": binding_id,
            "rights_holder_id": rights_holder_id,
            "rights_competition_id": rights_competition_id,
            "match_competition_id": match_competition_id,
            "recorded_by_principal": recorded_by_principal,
            "recorded_at": at,
            "note": note,
        },
    )
    return binding_id


def bindings_for_holders(
    conn: Connection, holder_ids: Sequence[str]
) -> list[RightsCompetitionBinding]:
    """Every binding owned by any of these holders.

    Keyed by holder rather than by competition because that is the question the
    resolver asks: it already knows which grants a member holds, and loading
    every binding in the deployment to filter in Python would make an unrelated
    holder's vocabulary a cost on every reservation.
    """
    if not holder_ids:
        return []
    rows = conn.execute(
        select(rights_competition_bindings_table).where(
            rights_competition_bindings_table.c.rights_holder_id.in_(list(holder_ids))
        )
    ).all()
    return [
        RightsCompetitionBinding(
            rights_holder_id=str(row.rights_holder_id),
            rights_competition_id=RightsCompetitionId(str(row.rights_competition_id)),
            match_competition_id=str(row.match_competition_id),
            recorded_by_principal=str(row.recorded_by_principal),
        )
        for row in rows
    ]


def append_consent(
    conn: Connection,
    *,
    customer_id: CustomerId,
    purpose: str,
    document_version: str,
    granted: bool,
    at: datetime,
) -> None:
    conn.execute(
        insert(consent_records_table),
        {
            "id": _identifier("con"),
            "customer_id": customer_id,
            "purpose": purpose,
            "document_version": document_version,
            "granted": granted,
            "recorded_at": at,
        },
    )


def append_rights_decision(
    conn: Connection,
    *,
    customer_id: CustomerId,
    fixture_id: str,
    competition_id: str,
    jurisdiction: str,
    requested_action: str,
    tier: MembershipTier,
    decision: str,
    mode: str,
    provider_id: str | None,
    entitlement_id: str | None,
    permissions: dict[str, bool],
    reason_codes: list[str],
    at: datetime,
) -> str:
    """Every decision, kept. Returns the identifier it was kept under.

    "What were we permitted to do at the time" is the question a rights dispute
    turns on, and a system that recomputes the answer from today's entitlements
    cannot answer it.

    The identifier is returned rather than discarded so the decision can be
    quoted back to the member who received it. A recorded decision nobody can
    reference is only half an audit trail: it answers the question for us and
    not for the person asking.
    """
    decision_id = _identifier("rgt")
    conn.execute(
        insert(rights_decisions_table),
        {
            "id": decision_id,
            "customer_id": customer_id,
            "fixture_id": fixture_id,
            "competition_id": competition_id,
            "jurisdiction": jurisdiction,
            "requested_action": requested_action,
            "membership_tier": tier.value,
            "decision": decision,
            "mode": mode,
            "provider_id": provider_id,
            "entitlement_id": entitlement_id,
            "permissions": permissions,
            "reason_codes": reason_codes,
            "decided_at": at,
        },
    )
    return decision_id


# -------------------------------------------------------------------- reads


@dataclass(frozen=True, slots=True)
class StoredAccount:
    """An account resolved to its current state."""

    account: CustomerAccount
    password_hash: str
    tier: MembershipTier


def find_account_by_email(conn: Connection, email: str, *, now: datetime) -> StoredAccount | None:
    row = conn.execute(
        select(customer_accounts_table).where(
            customer_accounts_table.c.email == normalise_email(email)
        )
    ).first()
    return _resolve(conn, row, now=now) if row else None


def find_account(conn: Connection, customer_id: str, *, now: datetime) -> StoredAccount | None:
    row = conn.execute(
        select(customer_accounts_table).where(customer_accounts_table.c.id == customer_id)
    ).first()
    return _resolve(conn, row, now=now) if row else None


def _resolve(conn: Connection, row: object, *, now: datetime) -> StoredAccount:
    """Current status, credential and tier are each the latest row."""
    customer_id = row.id  # type: ignore[attr-defined]
    status_row = conn.execute(
        select(customer_status_events_table.c.status)
        .where(customer_status_events_table.c.customer_id == customer_id)
        .order_by(customer_status_events_table.c.recorded_at.desc())
        .limit(1)
    ).first()
    credential = conn.execute(
        select(customer_credentials_table.c.password_hash)
        .where(customer_credentials_table.c.customer_id == customer_id)
        .order_by(customer_credentials_table.c.created_at.desc())
        .limit(1)
    ).first()
    verified = conn.execute(
        select(email_verification_consumptions_table.c.consumed_at)
        .select_from(
            email_verifications_table.join(
                email_verification_consumptions_table,
                email_verifications_table.c.id
                == email_verification_consumptions_table.c.verification_id,
            )
        )
        .where(email_verifications_table.c.customer_id == customer_id)
        .order_by(email_verification_consumptions_table.c.consumed_at.desc())
        .limit(1)
    ).first()
    subscription = conn.execute(
        select(membership_subscriptions_table)
        .where(
            membership_subscriptions_table.c.customer_id == customer_id,
            membership_subscriptions_table.c.started_at <= now,
        )
        .order_by(membership_subscriptions_table.c.started_at.desc())
        .limit(1)
    ).first()

    tier = MembershipTier.FREE
    if subscription is not None and (
        subscription.expires_at is None or now < subscription.expires_at
    ):
        tier = MembershipTier(subscription.tier)

    return StoredAccount(
        account=CustomerAccount(
            id=CustomerId(customer_id),
            email=row.email,  # type: ignore[attr-defined]
            password_hash=credential.password_hash if credential else "",
            status=AccountStatus(status_row.status) if status_row else AccountStatus.SUSPENDED,
            display_name=row.display_name,  # type: ignore[attr-defined]
            organisation_id=row.organisation_id,  # type: ignore[attr-defined]
            created_at=row.created_at,  # type: ignore[attr-defined]
            verified_at=verified.consumed_at if verified else None,
        ),
        password_hash=credential.password_hash if credential else "",
        tier=tier,
    )


def live_connections(
    conn: Connection, customer_id: str, *, now: datetime
) -> list[ProviderConnection]:
    """Current connections with their current entitlement.

    A connection is live when nothing supersedes it, and its entitlement is the
    latest row — both derived rather than flagged, so a refresh or a relink takes
    effect without anything needing to be reset.
    """
    rows = conn.execute(
        select(provider_connections_table).where(
            provider_connections_table.c.customer_id == customer_id,
            provider_connections_table.c.supersedes_connection_id.is_(None),
        )
    ).all()
    out: list[ProviderConnection] = []
    for row in rows:
        entitlement_row = conn.execute(
            select(provider_entitlements_table)
            .where(provider_entitlements_table.c.connection_id == row.id)
            .order_by(provider_entitlements_table.c.verified_at.desc())
            .limit(1)
        ).first()
        entitlement = None
        if entitlement_row is not None:
            entitlement = ProviderEntitlement(
                provider_id=ProviderId(row.provider_id),
                competitions=frozenset(entitlement_row.competitions),
                territories=frozenset(entitlement_row.territories),
                live_view=entitlement_row.live_view,
                replay=entitlement_row.replay,
                record=entitlement_row.record,
                export_clip=entitlement_row.export_clip,
                multiview=entitlement_row.multiview,
                telestration_overlay=entitlement_row.telestration_overlay,
                embed_permitted=entitlement_row.embed_permitted,
                max_concurrent_devices=entitlement_row.max_concurrent_devices,
                max_concurrent_streams=entitlement_row.max_concurrent_streams,
                verified_at=entitlement_row.verified_at,
                expires_at=entitlement_row.expires_at,
            )
        out.append(
            ProviderConnection(
                id=ConnectionId(row.id),
                customer_id=CustomerId(row.customer_id),
                provider_id=ProviderId(row.provider_id),
                state=ProviderConnectionState(row.state),
                entitlement=entitlement,
                encrypted_token=row.encrypted_token,
                linked_at=row.linked_at,
                last_verified_at=row.last_verified_at,
            )
        )
    return out


def nqfin_entitlements(conn: Connection, customer_id: str) -> list[dict[str, Any]]:
    rows = conn.execute(
        select(nqfin_content_entitlements_table)
        .select_from(
            nqfin_content_entitlements_table.join(
                nqfin_entitlement_grants_table,
                nqfin_content_entitlements_table.c.id
                == nqfin_entitlement_grants_table.c.entitlement_id,
            )
        )
        .where(nqfin_entitlement_grants_table.c.customer_id == customer_id)
    ).all()
    return [dict(row._mapping) for row in rows]


__all__ = [
    "StoredAccount",
    "append_account",
    "append_authorization",
    "append_connection",
    "append_consent",
    "append_credential",
    "append_device",
    "append_entitlement",
    "append_reset",
    "append_rights_decision",
    "append_session",
    "append_status",
    "append_subscription",
    "append_verification",
    "bindings_for_holders",
    "consume_authorization",
    "consume_reset",
    "consume_verification",
    "find_account",
    "find_account_by_email",
    "live_connections",
    "normalise_email",
    "nqfin_entitlements",
    "record_binding",
    "revoke_session",
    "supersede_connection",
]


# ----------------------------------------------------------- memberships


def head_subscription(conn: Connection, customer_id: CustomerId) -> Row[Any] | None:
    """The link at the end of this customer's chain, or nothing."""
    return conn.execute(
        select(membership_subscriptions_table)
        .where(membership_subscriptions_table.c.customer_id == customer_id)
        .order_by(membership_subscriptions_table.c.sequence.desc())
        .limit(1)
    ).first()


def assign_tier(
    conn: Connection,
    *,
    customer_id: CustomerId,
    tier: MembershipTier,
    assigned_by: str,
    reason: str,
    at: datetime,
    organisation_id: str | None = None,
    expires_at: datetime | None = None,
) -> str:
    """Append a new head to a customer's subscription chain.

    Concurrency is settled by `uq_membership_subscription_sequence`, not by a
    lock. Two callers both read head `n` and both insert `n + 1`; one commits
    and the other loses at the storage tier with an IntegrityError. A
    process-local lock would be correct on one worker and decorative on four.

    Insert-only: the previous row is never touched. "What tier were they on when
    this decision was made" has to survive a downgrade, and a superseded flag
    would be an update to a table that exists precisely so history cannot be
    rewritten.
    """
    head = head_subscription(conn, customer_id)
    sequence = 0 if head is None else int(head.sequence) + 1
    subscription_id = _identifier("sub")
    conn.execute(
        insert(membership_subscriptions_table),
        {
            "id": subscription_id,
            "customer_id": customer_id,
            "tier": tier.value,
            "organisation_id": organisation_id,
            "started_at": at,
            "expires_at": expires_at,
            "sequence": sequence,
            "assigned_by": assigned_by[:64],
            "assignment_reason": reason[:400],
        },
    )
    return subscription_id


def subscription_history(conn: Connection, customer_id: CustomerId) -> list[Row[Any]]:
    """Every tier this customer has held, oldest first."""
    return list(
        conn.execute(
            select(membership_subscriptions_table)
            .where(membership_subscriptions_table.c.customer_id == customer_id)
            .order_by(membership_subscriptions_table.c.sequence.asc())
        )
    )


def find_access_request(
    conn: Connection,
    *,
    customer_id: CustomerId,
    request_type: str,
    requested_tier: str,
    idempotency_key: str,
) -> Row[Any] | None:
    return conn.execute(
        select(membership_access_requests_table).where(
            membership_access_requests_table.c.customer_id == customer_id,
            membership_access_requests_table.c.request_type == request_type,
            membership_access_requests_table.c.requested_tier == requested_tier,
            membership_access_requests_table.c.idempotency_key == idempotency_key,
        )
    ).first()


def append_access_request(
    conn: Connection,
    *,
    request_id: str,
    customer_id: CustomerId,
    request_type: str,
    current_tier: str,
    requested_tier: str,
    status: str,
    reason: str | None,
    organisation_name: str | None,
    contact_context: str | None,
    idempotency_key: str,
    digest: str,
    at: datetime,
) -> None:
    """Record a request. Nothing about what the member may do changes.

    A duplicate loses on `uq_membership_request_idempotency` rather than on a
    read-then-write that two concurrent submissions both pass.
    """
    conn.execute(
        insert(membership_access_requests_table),
        {
            "id": request_id,
            "customer_id": customer_id,
            "request_type": request_type,
            "current_tier": current_tier,
            "requested_tier": requested_tier,
            "status": status,
            "reason": reason,
            "organisation_name": organisation_name,
            "contact_context": contact_context,
            "submitted_at": at,
            "updated_at": at,
            "idempotency_key": idempotency_key,
            "payload_digest": digest,
        },
    )


def access_requests(conn: Connection, customer_id: CustomerId) -> list[Row[Any]]:
    """Everything this customer has asked for, most recent first."""
    return list(
        conn.execute(
            select(membership_access_requests_table)
            .where(membership_access_requests_table.c.customer_id == customer_id)
            .order_by(membership_access_requests_table.c.submitted_at.desc())
        )
    )

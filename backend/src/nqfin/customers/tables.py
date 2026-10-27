"""Customer storage. Insert-only, like everything else here.

Two patterns carry most of the safety, and both come from the rest of the
schema rather than being invented for this milestone.

**Single use is a primary key, not a flag.** A verification token, a reset token
and a provider authorisation are each consumed by *inserting a row keyed on the
thing being consumed*. Two concurrent redemptions both find nothing consumed,
both proceed, and exactly one commits — the other gets an integrity error. A
`consumed` boolean checked before an update loses that race by design, and the
prize for winning it twice is an account somebody else verified.

**Current state is the latest row, never an overwritten column.** Status,
password, subscription and provider entitlement all accumulate. That keeps
"what was this account's state when the decision was made" answerable, which is
the same reason claims supersede rather than mutate.

Customer identifiers deliberately share no namespace with `PrincipalId`,
`EntityId` or `MentionId`. A `cus_` value that turned up where a principal was
expected must fail to resolve rather than match something.
"""

from __future__ import annotations

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Column,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Table,
    Text,
    UniqueConstraint,
    text,
)

from nqfin.persistence.tables import UtcDateTime, metadata

customer_accounts_table = Table(
    # Insert-only and carries no status. What an account *is* never changes;
    # what it is *doing* is a stream of events below.
    "customer_accounts",
    metadata,
    Column("id", String(64), primary_key=True),
    # Unique, and the only uniqueness that matters here: two accounts on one
    # address means two people racing to own the same reset link.
    Column("email", String(320), nullable=False, unique=True),
    Column("display_name", String(200), nullable=False, default=""),
    Column("organisation_id", String(64), nullable=True, index=True),
    Column("created_at", UtcDateTime, nullable=False),
)

customer_credentials_table = Table(
    # One row per password ever set. The current credential is the latest.
    #
    # Insert-only so a reset is a new row rather than an overwrite, which keeps
    # "was this password changed before or after the incident" answerable.
    "customer_credentials",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("customer_id", String(64), ForeignKey("customer_accounts.id"), nullable=False),
    Column("password_hash", String(256), nullable=False),
    Column("created_at", UtcDateTime, nullable=False, index=True),
    Index("ix_customer_credentials_current", "customer_id", "created_at"),
)

customer_status_events_table = Table(
    # Suspension, reactivation, deletion request. Current status is the latest
    # row; there is no column anywhere that can be flipped without trace.
    "customer_status_events",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("customer_id", String(64), ForeignKey("customer_accounts.id"), nullable=False),
    Column("status", String(32), nullable=False),
    Column("reason", Text, nullable=False, default=""),
    Column("recorded_at", UtcDateTime, nullable=False, index=True),
)

email_verifications_table = Table(
    # The token is never stored, only its digest — the same reasoning as session
    # tokens and API key secrets.
    "email_verifications",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("customer_id", String(64), ForeignKey("customer_accounts.id"), nullable=False),
    Column("token_hash", String(64), nullable=False, unique=True),
    Column("created_at", UtcDateTime, nullable=False),
    Column("expires_at", UtcDateTime, nullable=False),
)

email_verification_consumptions_table = Table(
    # Single use, enforced by the primary key. Two concurrent redemptions both
    # find nothing here and both proceed; exactly one commits.
    "email_verification_consumptions",
    metadata,
    Column("verification_id", String(64), ForeignKey("email_verifications.id"), primary_key=True),
    Column("consumed_at", UtcDateTime, nullable=False),
)

password_resets_table = Table(
    "password_resets",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("customer_id", String(64), ForeignKey("customer_accounts.id"), nullable=False),
    Column("token_hash", String(64), nullable=False, unique=True),
    Column("created_at", UtcDateTime, nullable=False),
    Column("expires_at", UtcDateTime, nullable=False),
)

password_reset_consumptions_table = Table(
    "password_reset_consumptions",
    metadata,
    Column("reset_id", String(64), ForeignKey("password_resets.id"), primary_key=True),
    Column("consumed_at", UtcDateTime, nullable=False),
)

customer_devices_table = Table(
    "customer_devices",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("customer_id", String(64), ForeignKey("customer_accounts.id"), nullable=False),
    Column("label", String(200), nullable=False, default=""),
    Column("first_seen_at", UtcDateTime, nullable=False),
)

customer_sessions_table = Table(
    "customer_sessions",
    metadata,
    Column("id", String(64), primary_key=True),
    Column(
        "customer_id", String(64), ForeignKey("customer_accounts.id"), nullable=False, index=True
    ),
    # Unique so one token cannot address two sessions, and a digest so a table
    # of live tokens does not hand every account to whoever reads one backup.
    Column("token_hash", String(64), nullable=False, unique=True),
    Column("device_id", String(64), nullable=True),
    Column("user_agent", String(400), nullable=False, default=""),
    Column("created_at", UtcDateTime, nullable=False),
    Column("expires_at", UtcDateTime, nullable=False, index=True),
)

customer_session_revocations_table = Table(
    # Its own row rather than a mutable column, the same shape as
    # `api_key_revocations`: that a session was revoked, and when, is evidence.
    "customer_session_revocations",
    metadata,
    Column("session_id", String(64), ForeignKey("customer_sessions.id"), primary_key=True),
    Column("revoked_at", UtcDateTime, nullable=False),
    Column("reason", String(64), nullable=False, default=""),
)

membership_subscriptions_table = Table(
    # Insert-only. An upgrade is a new row, so "what tier were they on when this
    # decision was made" stays answerable after they downgrade.
    "membership_subscriptions",
    metadata,
    Column("id", String(64), primary_key=True),
    Column(
        "customer_id", String(64), ForeignKey("customer_accounts.id"), nullable=False, index=True
    ),
    Column("tier", String(32), nullable=False),
    Column("organisation_id", String(64), nullable=True),
    Column("started_at", UtcDateTime, nullable=False, index=True),
    Column("expires_at", UtcDateTime, nullable=True),
    # Which link in this customer's chain. The head is the highest sequence.
    #
    # A storage constraint rather than a lock: two concurrent assignments both
    # read the same head and both try to write `head + 1`, and the uniqueness
    # below decides which one exists. The alternative — marking the previous row
    # superseded — would be an UPDATE, and this table is insert-only precisely so
    # that "what tier were they on when this decision was made" survives a
    # downgrade.
    Column("sequence", Integer, nullable=False, server_default="0"),
    Column("assigned_by", String(64), nullable=True),
    Column("assignment_reason", String(400), nullable=True),
    UniqueConstraint("customer_id", "sequence", name="uq_membership_subscription_sequence"),
)


membership_access_requests_table = Table(
    # What a member asked for, kept whether or not it was granted.
    #
    # Deliberately separate from `membership_subscriptions`: a request is not a
    # subscription and must never become one by being written to the same place.
    # Submitting changes nothing about what a member may do — only an authorised
    # assignment appends a subscription — and keeping the two tables apart makes
    # that structural rather than a rule somebody has to remember.
    "membership_access_requests",
    metadata,
    Column("id", String(64), primary_key=True),
    Column(
        "customer_id", String(64), ForeignKey("customer_accounts.id"), nullable=False, index=True
    ),
    Column("request_type", String(40), nullable=False),
    Column("current_tier", String(32), nullable=False),
    Column("requested_tier", String(32), nullable=False),
    Column("status", String(32), nullable=False),
    Column("reason", String(2000), nullable=True),
    Column("organisation_name", String(200), nullable=True),
    Column("contact_context", String(2000), nullable=True),
    Column("submitted_at", UtcDateTime, nullable=False),
    Column("updated_at", UtcDateTime, nullable=False),
    # Durable idempotency. Two submissions of one intention are one request, and
    # the constraint is what makes that true under concurrency rather than a
    # read-then-write that both callers pass.
    Column("idempotency_key", String(200), nullable=False),
    Column("payload_digest", String(64), nullable=False),
    UniqueConstraint(
        "customer_id",
        "request_type",
        "requested_tier",
        "idempotency_key",
        name="uq_membership_request_idempotency",
    ),
)

provider_authorizations_table = Table(
    # An authorisation in flight. The `state` value is what a callback must
    # present, and it is stored as a digest because it travels through a
    # third-party redirect and a browser history.
    #
    # `redirect_target` is a path this application chose, never a URL the caller
    # supplied — an open redirect through an OAuth callback is how a delegated
    # token ends up somewhere else.
    "provider_authorizations",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("customer_id", String(64), ForeignKey("customer_accounts.id"), nullable=False),
    Column("provider_id", String(64), nullable=False),
    Column("state_hash", String(64), nullable=False, unique=True),
    Column("nonce_hash", String(64), nullable=False),
    Column("redirect_target", String(200), nullable=False),
    Column("created_at", UtcDateTime, nullable=False),
    Column("expires_at", UtcDateTime, nullable=False),
)

provider_authorization_consumptions_table = Table(
    # Single use. A replayed callback is the classic delegated-authorisation
    # attack, and the primary key is what makes the second one lose.
    "provider_authorization_consumptions",
    metadata,
    Column(
        "authorization_id",
        String(64),
        ForeignKey("provider_authorizations.id"),
        primary_key=True,
    ),
    Column("consumed_at", UtcDateTime, nullable=False),
)

provider_connections_table = Table(
    # Insert-only. Relinking a provider appends a new connection and supersedes
    # the previous one, so the history of what was authorised when survives.
    "provider_connections",
    metadata,
    Column("id", String(64), primary_key=True),
    Column(
        "customer_id", String(64), ForeignKey("customer_accounts.id"), nullable=False, index=True
    ),
    Column("provider_id", String(64), nullable=False, index=True),
    Column("state", String(48), nullable=False),
    # The delegated token the *provider* issued, encrypted at rest. Never a
    # password: NQ-FIN has no field anywhere that accepts one.
    Column("encrypted_token", LargeBinary, nullable=True),
    Column("supersedes_connection_id", String(64), nullable=True),
    Column("linked_at", UtcDateTime, nullable=False),
    Column("last_verified_at", UtcDateTime, nullable=True),
    # At most one live connection per customer and provider. Partial, so a
    # superseded chain is many rows and only the head is unique — the same shape
    # as the entity-resolution constraint added in M6.3.1.
    Index(
        "uq_provider_connections_live",
        "customer_id",
        "provider_id",
        unique=True,
        sqlite_where=text("supersedes_connection_id IS NULL"),
        postgresql_where=text("supersedes_connection_id IS NULL"),
    ),
)

provider_entitlements_table = Table(
    # What the provider's entitlement response actually granted. Insert-only, so
    # a refresh appends and the previous answer stays readable — which matters
    # when somebody asks why a fixture was playable last week.
    #
    # No column here is inferred from a package name.
    "provider_entitlements",
    metadata,
    Column("id", String(64), primary_key=True),
    Column(
        "connection_id",
        String(64),
        ForeignKey("provider_connections.id"),
        nullable=False,
        index=True,
    ),
    Column("competitions", JSON, nullable=False, default=list),
    Column("territories", JSON, nullable=False, default=list),
    Column("live_view", Boolean, nullable=False, default=False),
    Column("replay", Boolean, nullable=False, default=False),
    Column("record", Boolean, nullable=False, default=False),
    Column("export_clip", Boolean, nullable=False, default=False),
    Column("multiview", Boolean, nullable=False, default=False),
    Column("telestration_overlay", Boolean, nullable=False, default=False),
    Column("embed_permitted", Boolean, nullable=False, default=False),
    Column("max_concurrent_devices", Integer, nullable=False, default=1),
    # How many streams may play at once, which is a different question from how
    # many devices are linked: one device on one seat can still open twenty
    # tiles. Nullable, and NULL means *no stream grant can be inferred* — never
    # "unlimited". A provider that did not state a number has not granted one,
    # and reading absence as permission is how a workspace ends up claiming a
    # licence nobody holds.
    Column("max_concurrent_streams", Integer, nullable=True),
    Column("verified_at", UtcDateTime, nullable=False, index=True),
    Column("expires_at", UtcDateTime, nullable=True),
)

nqfin_content_entitlements_table = Table(
    # A right NQ-FIN itself holds. Kept apart from provider entitlements because
    # the obligations differ: a consumer broadcaster account may never be shared
    # between professional users, and an NQ-FIN licence carries seat, territory
    # and public-performance terms that are ours to honour and to prove.
    "nqfin_content_entitlements",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("kind", String(48), nullable=False),
    Column("competitions", JSON, nullable=False, default=list),
    Column("territories", JSON, nullable=False, default=list),
    Column("live_view", Boolean, nullable=False, default=True),
    Column("replay", Boolean, nullable=False, default=False),
    Column("record", Boolean, nullable=False, default=False),
    Column("export_clip", Boolean, nullable=False, default=False),
    Column("multiview", Boolean, nullable=False, default=False),
    Column("telestration_overlay", Boolean, nullable=False, default=True),
    Column("commercial_use", Boolean, nullable=False, default=False),
    Column("max_concurrent_seats", Integer, nullable=False, default=1),
    # Same distinction, same fail-closed rule, on NQ-FIN's own licences.
    Column("max_concurrent_streams", Integer, nullable=True),
    Column("expires_at", UtcDateTime, nullable=True),
)

nqfin_entitlement_grants_table = Table(
    "nqfin_entitlement_grants",
    metadata,
    Column(
        "entitlement_id",
        String(64),
        ForeignKey("nqfin_content_entitlements.id"),
        primary_key=True,
    ),
    Column("customer_id", String(64), primary_key=True),
    Column("granted_at", UtcDateTime, nullable=False),
)

consent_records_table = Table(
    # Insert-only. Consent that can be edited is not consent, and "what were
    # they shown when they agreed" has to stay answerable.
    "consent_records",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("customer_id", String(64), ForeignKey("customer_accounts.id"), nullable=False),
    Column("purpose", String(64), nullable=False),
    Column("document_version", String(32), nullable=False),
    Column("granted", Boolean, nullable=False),
    Column("recorded_at", UtcDateTime, nullable=False),
)

rights_decisions_table = Table(
    # Every decision, kept. "What were we permitted to do at the time" is the
    # question a rights dispute turns on, and a system that recomputes the
    # answer from today's entitlements cannot answer it.
    "rights_decisions",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("customer_id", String(64), nullable=False, index=True),
    Column("fixture_id", String(64), nullable=False, index=True),
    Column("competition_id", String(64), nullable=False),
    Column("jurisdiction", String(8), nullable=False),
    Column("requested_action", String(32), nullable=False),
    Column("membership_tier", String(32), nullable=False),
    Column("decision", String(16), nullable=False, index=True),
    Column("mode", String(32), nullable=False),
    Column("provider_id", String(64), nullable=True),
    Column("entitlement_id", String(64), nullable=True),
    Column("permissions", JSON, nullable=False, default=dict),
    Column("reason_codes", JSON, nullable=False, default=list),
    Column("decided_at", UtcDateTime, nullable=False, index=True),
)

__all__ = [
    "consent_records_table",
    "customer_accounts_table",
    "customer_credentials_table",
    "customer_devices_table",
    "customer_session_revocations_table",
    "customer_sessions_table",
    "customer_status_events_table",
    "email_verification_consumptions_table",
    "email_verifications_table",
    "membership_subscriptions_table",
    "nqfin_content_entitlements_table",
    "nqfin_entitlement_grants_table",
    "password_reset_consumptions_table",
    "password_resets_table",
    "provider_authorization_consumptions_table",
    "provider_authorizations_table",
    "provider_connections_table",
    "provider_entitlements_table",
    "rate_limit_events_table",
    "rights_competition_bindings_table",
    "rights_decisions_table",
]


rate_limit_events_table = Table(
    # One row per attempt, counted within a window.
    #
    # In storage rather than in a process, because the deployment runs several
    # workers behind a load balancer and a per-process counter divides the real
    # limit by the number of workers — which is to say it does not limit
    # anything an attacker cannot get around by retrying.
    #
    # The subject is stored as a digest: these rows record failed sign-ins by
    # email address, and a table of "addresses somebody tried" is a table worth
    # not keeping in plaintext.
    "rate_limit_events",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("bucket", String(48), nullable=False, index=True),
    Column("subject_hash", String(64), nullable=False, index=True),
    Column("occurred_at", UtcDateTime, nullable=False, index=True),
    Index("ix_rate_limit_window", "bucket", "subject_hash", "occurred_at"),
)


active_stream_sessions_table = Table(
    # A playback slot, held while a stream plays and released when it stops.
    #
    # Its own table rather than a column or a flag on something else, because
    # its lifecycle is unlike everything around it. `customer_sessions` is
    # authentication and outlives any stream; `provider_connections` is the link
    # to a broadcaster and outlives every session; `rights_decisions` is a
    # permanent record of an answer and must never be mutable. A reservation is
    # live state that ends, and putting it on an insert-only audit table would
    # mean an `is_active` flag on a record that exists precisely because it
    # cannot change.
    #
    # **The count is derived from a lease, not stored.** A slot is active when
    # it has not been revoked and its lease has not expired, so a client that
    # crashes stops holding capacity without anything having to notice — no
    # reaper, no heartbeat table, no counter that can drift from the rows it
    # claims to count. The cost is that expiry is a predicate on every read and
    # the renewal path and the count must agree on one clock; both use the
    # application's, which the API already threads through `state.clock()`.
    #
    # This is also what makes device and seat limits real. `RightsRequest`
    # carried an `active_device_count` that the production route never supplied,
    # so `count >= max_concurrent_devices` evaluated `0 >= n` and both limits
    # were dead on every request the API served.
    "active_stream_sessions",
    metadata,
    Column("id", String(64), primary_key=True),
    Column(
        "customer_id", String(64), ForeignKey("customer_accounts.id"), nullable=False, index=True
    ),
    # Which grant this slot is drawn against. Exactly one is set: a slot is
    # held against NQ-FIN's own licence or against the customer's broadcaster
    # entitlement, and counting them together would let one grant's capacity
    # be consumed by the other's viewers.
    #
    # The broadcaster side names the **connection**, not the entitlement row.
    # `append_entitlement` mints a new row on every refresh and `live_connections`
    # reads the latest, so a slot keyed on the entitlement row would stop
    # counting the moment a member refreshed their provider — a capacity limit
    # anybody could double with a button the product offers them. The connection
    # is what survives a refresh, and is therefore what the grant is.
    Column("connection_id", String(64), nullable=True, index=True),
    Column("licence_id", String(64), nullable=True, index=True),
    Column("provider_id", String(64), nullable=True, index=True),
    Column("device_id", String(128), nullable=True, index=True),
    Column("content_id", String(128), nullable=False),
    # Which of the grant's streams this slot is. Below the grant's capacity and
    # unique among the grant's unrevoked slots, which is what makes capacity a
    # constraint rather than a check: two tiles opening *different* fixtures
    # both count one stream free and both insert, and only a uniqueness
    # violation stops the fifth stream on a four-stream licence. The number
    # itself is not meaningful to any reader — its uniqueness is the whole
    # point, and it is stored because an index cannot be built on a count.
    Column("slot_index", Integer, nullable=False),
    # The decision that authorised this slot, so "why was this playing" has an
    # answer that outlives the slot.
    Column("rights_decision_id", String(64), nullable=False),
    Column("started_at", UtcDateTime, nullable=False),
    Column("lease_expires_at", UtcDateTime, nullable=False, index=True),
    # Set when the slot ends. `revoked_at < lease_expires_at` is a stream given
    # back; `revoked_at = lease_expires_at` is one whose lease lapsed. Counting
    # never reads this distinction — a slot stops counting when its lease
    # expires either way — but "did they stop watching or did their client die"
    # is a different question, and one stamp answering both would lose it.
    Column("revoked_at", UtcDateTime, nullable=True, index=True),
    CheckConstraint(
        # Exactly one grant, enforced here rather than by every reader.
        "(connection_id IS NULL) <> (licence_id IS NULL)",
        name="ck_active_stream_sessions_one_grant",
    ),
    CheckConstraint("slot_index >= 0", name="ck_active_stream_sessions_slot_index"),
    # One live slot per customer, device and content. A client that retries a
    # start rather than a renewal must not consume a second slot for the same
    # tile — the failure that makes a twenty-tile workspace exhaust a four-stream
    # entitlement on its first render.
    Index(
        "uq_active_stream_sessions_live",
        "customer_id",
        "device_id",
        "content_id",
        unique=True,
        sqlite_where=text("revoked_at IS NULL"),
        postgresql_where=text("revoked_at IS NULL"),
    ),
    # Capacity itself. `coalesce` rather than both columns, because a unique
    # index over `(connection_id, licence_id, slot_index)` would treat every
    # licence-held slot as distinct from every other: exactly one of the two is
    # NULL by the check constraint above, NULLs do not compare equal in a unique
    # index on PostgreSQL, and the constraint would silently permit the
    # duplicates it exists to refuse.
    Index(
        "uq_active_stream_sessions_slot",
        text("customer_id"),
        text("coalesce(connection_id, licence_id)"),
        text("slot_index"),
        unique=True,
        sqlite_where=text("revoked_at IS NULL"),
        postgresql_where=text("revoked_at IS NULL"),
    ),
)


rights_competition_bindings_table = Table(
    # What a rights holder means by one of its own competition terms.
    #
    # The relationship this table exists to make explicit is the one the system
    # previously had no way to state: a holder's term and a canonical match
    # competition are different authorities, and lexical equality between them
    # conveys nothing. `cmp_league` from a broadcaster and `cmp_<uuid>` from the
    # match domain are unrelated strings; only a row here connects them.
    #
    # **No uniqueness on (holder, rights term).** A holder's package term
    # legitimately covers several canonical competitions — "domestic pack" is
    # one term and many competitions — and a constraint here would force an
    # author to discard every competition after the first. Nor is the canonical
    # side unique: two holders naming one competition in their own vocabularies
    # is the ordinary case, not a conflict.
    #
    # **No validity interval, deliberately.** Time already has an owner: the
    # entitlement carrying the term is bounded by `active_at`/`expires_at`, and
    # `live_connections` reads only the latest entitlement row — so nothing
    # consults a historical vocabulary and no evidence of vocabulary reuse over
    # time exists in this domain. A second set of temporal columns here would be
    # a second answer to "when did this apply", and the two would drift. If a
    # holder ever genuinely redefines a term mid-contract, that is a new
    # decision with its own migration and its own reason to exist.
    #
    # Territory is likewise absent. `entitlement.territories` answers where a
    # member may watch; this answers what a term means. Copying territory here
    # would let two places disagree about one question.
    "rights_competition_bindings",
    metadata,
    Column("id", String(64), primary_key=True),
    # Which rights holder owns this vocabulary: a provider id, or the id of an
    # NQ-FIN licence. Never a member — a binding is a fact about a contract,
    # not about who holds one.
    Column("rights_holder_id", String(64), nullable=False, index=True),
    Column("rights_competition_id", String(64), nullable=False, index=True),
    Column("match_competition_id", String(64), nullable=False, index=True),
    # Who decided this, and when. A binding asserts that a contract term means a
    # particular football competition, which is an editorial judgement with
    # commercial consequence — so it carries the same attribution as a worked
    # review item rather than being an anonymous row.
    Column("recorded_by_principal", String(128), nullable=False),
    Column("recorded_at", UtcDateTime, nullable=False),
    Column("note", String(500), nullable=True),
    # One author may state one meaning once. A repeated row is a duplicate
    # rather than a revision, and revisions are not modelled here because
    # nothing yet reads a superseded binding.
    UniqueConstraint(
        "rights_holder_id",
        "rights_competition_id",
        "match_competition_id",
        name="uq_rights_competition_binding",
    ),
)

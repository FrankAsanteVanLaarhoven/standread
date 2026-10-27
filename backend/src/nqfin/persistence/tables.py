"""Insert-only relational schema.

The append-only guarantee is enforced at the storage tier, not merely in the
application: there are no nullable "current status" columns to overwrite and no
row anywhere that is expected to change after insert. A correction is a row in
``supersessions``; a withdrawal is a row in ``retractions``.

Any future migration that adds an UPDATE path to these tables should be treated
as a design regression and challenged in review.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    MetaData,
    String,
    Table,
    Text,
    TypeDecorator,
    UniqueConstraint,
    text,
)
from sqlalchemy.engine import Dialect


class UtcDateTime(TypeDecorator[datetime]):
    """Timezone-aware timestamps that survive every backend.

    SQLite silently discards tzinfo, which would let a naive timestamp into an
    audit log where "when did we know this" has to be answerable without
    guessing an offset. Naive values are rejected on the way in rather than
    coerced, because coercing means picking a timezone on the caller's behalf
    and being wrong somewhere.
    """

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("naive datetime rejected; all stored timestamps must be aware")
        return value.astimezone(UTC)

    def process_result_value(self, value: Any, dialect: Dialect) -> datetime | None:
        if value is None:
            return None
        stored: datetime = value
        if stored.tzinfo is None:
            # SQLite and other backends without native tz storage. Values are
            # always written as UTC above, so reattaching UTC is exact.
            return stored.replace(tzinfo=UTC)
        return stored.astimezone(UTC)


metadata = MetaData()

sources_table = Table(
    "sources",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("display_name", String(200), nullable=False),
    Column("directness", String(32), nullable=False),
    Column("organisation_id", String(64), nullable=True),
    Column("root_source_id", String(64), ForeignKey("sources.id"), nullable=True),
    Column("reliability_prior", Float, nullable=False),
    Column("protected", Boolean, nullable=False, default=False),
    Column("created_at", UtcDateTime, nullable=False),
)

evidence_table = Table(
    "evidence",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("kind", String(48), nullable=False),
    Column("source_id", String(64), ForeignKey("sources.id"), nullable=False),
    Column("summary", Text, nullable=False),
    Column("permission", String(32), nullable=False),
    Column("content_hash", String(128), nullable=True),
    Column("obtained_at", UtcDateTime, nullable=False),
    Column("created_at", UtcDateTime, nullable=False),
)

evidence_derivation_table = Table(
    "evidence_derivation",
    metadata,
    Column("evidence_id", String(64), ForeignKey("evidence.id"), primary_key=True),
    Column("parent_id", String(64), ForeignKey("evidence.id"), primary_key=True),
    Column("position", Integer, nullable=False, default=0),
)

provenance_stubs_table = Table(
    # A source cited by evidence we hold, which we cannot reach (ADR-0021).
    # Every asserted_* column records what the *citing report* said, not
    # something we verified - the naming is the safety property.
    "provenance_stubs",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("external_reference", Text, nullable=False),
    Column("status", String(32), nullable=False, index=True),
    Column("asserted_title", String(500), nullable=True),
    Column("asserted_publisher", String(200), nullable=True),
    Column("asserted_published_at", UtcDateTime, nullable=True),
    Column("first_observed_at", UtcDateTime, nullable=False),
)

evidence_stub_citations_table = Table(
    # Kept separate from evidence_derivation. "Derived from evidence we hold"
    # and "cites something we cannot see" have opposite consequences for
    # independence, and one table would force every reader to re-derive which
    # kind it was looking at.
    "evidence_stub_citations",
    metadata,
    Column("evidence_id", String(64), ForeignKey("evidence.id"), primary_key=True),
    Column("stub_id", String(64), ForeignKey("provenance_stubs.id"), primary_key=True),
    Column("position", Integer, nullable=False, default=0),
)

stub_resolutions_table = Table(
    # Append-only: the citing evidence is never rewritten when the cited source
    # later turns up.
    "stub_resolutions",
    metadata,
    Column("stub_id", String(64), ForeignKey("provenance_stubs.id"), primary_key=True),
    Column("evidence_id", String(64), ForeignKey("evidence.id"), nullable=False),
    Column("recorded_at", UtcDateTime, nullable=False),
)

claims_table = Table(
    "claims",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("statement", Text, nullable=False),
    Column("status", String(48), nullable=False),
    Column("subject_actor_ids", JSON, nullable=False, default=list),
    Column("deal_id", String(64), nullable=True),
    Column("revision", Integer, nullable=False),
    Column("created_at", UtcDateTime, nullable=False),
)

assertions_table = Table(
    "assertions",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("claim_id", String(64), ForeignKey("claims.id"), nullable=False),
    Column("evidence_id", String(64), ForeignKey("evidence.id"), nullable=False),
    Column("stance", String(16), nullable=False),
    Column("asserted_at", UtcDateTime, nullable=False),
    Column("asserted_by", String(64), nullable=True),
)

supersessions_table = Table(
    "supersessions",
    metadata,
    Column("old_claim_id", String(64), ForeignKey("claims.id"), primary_key=True),
    Column("new_claim_id", String(64), ForeignKey("claims.id"), nullable=False),
    Column("recorded_at", UtcDateTime, nullable=False),
)

retractions_table = Table(
    "retractions",
    metadata,
    Column("evidence_id", String(64), ForeignKey("evidence.id"), primary_key=True),
    Column("notice_evidence_id", String(64), ForeignKey("evidence.id"), nullable=False),
    Column("recorded_at", UtcDateTime, nullable=False),
)

dependencies_table = Table(
    "claim_dependencies",
    metadata,
    Column("dependent_claim_id", String(64), ForeignKey("claims.id"), primary_key=True),
    Column("depends_on_claim_id", String(64), ForeignKey("claims.id"), primary_key=True),
    Column("recorded_at", UtcDateTime, nullable=False),
)

dependency_reexaminations_table = Table(
    # A cleared dependency: an editor looked at a claim whose premise had been
    # corrected and re-attached it to the current revision. Insert-only, like
    # everything else, so the fact that a re-examination happened is itself
    # permanent evidence.
    "dependency_reexaminations",
    metadata,
    Column("dependent_claim_id", String(64), ForeignKey("claims.id"), primary_key=True),
    Column("stale_parent_claim_id", String(64), ForeignKey("claims.id"), primary_key=True),
    Column("current_parent_claim_id", String(64), ForeignKey("claims.id"), nullable=False),
    Column("recorded_at", UtcDateTime, nullable=False),
)


api_keys_table = Table(
    "api_keys",
    metadata,
    Column("key_id", String(64), primary_key=True),
    Column("actor_id", String(128), nullable=False),
    Column("display_name", String(200), nullable=False),
    Column("roles", JSON, nullable=False),
    Column("secret_hash", String(128), nullable=False),
    Column("created_at", UtcDateTime, nullable=False),
    Column("expires_at", UtcDateTime, nullable=True),
)

api_key_revocations_table = Table(
    # Revocation is its own insert-only row rather than a mutable column on
    # api_keys. Same reasoning as everywhere else in this schema: the fact that
    # a credential was revoked, and when, is evidence. An UPDATE would let it
    # be undone without trace.
    "api_key_revocations",
    metadata,
    Column("key_id", String(64), ForeignKey("api_keys.key_id"), primary_key=True),
    Column("revoked_at", UtcDateTime, nullable=False),
)

admin_bootstrap_table = Table(
    # At most one row, ever. The primary key is a constant, so a second
    # bootstrap is a constraint violation at the storage tier rather than a
    # check someone can race past: two concurrent transactions cannot both
    # commit, and the loser learns it lost instead of creating a second first
    # administrator.
    #
    # Holds no secret. The plaintext key exists only in the command's output.
    "admin_bootstrap",
    metadata,
    Column("id", String(16), primary_key=True),
    Column("principal_id", String(128), nullable=False),
    Column("key_id", String(64), nullable=False),
    Column("command_version", String(32), nullable=False),
    Column("recorded_at", UtcDateTime, nullable=False),
)

api_idempotency_table = Table(
    # Durable, cross-process idempotency. The per-process dictionary this
    # replaces protected a single worker against its own retries and nothing
    # else: two workers behind one load balancer received the same retried
    # request and both wrote it, which is the case a feed adapter actually
    # produces.
    #
    # The primary key is (principal, key). Scoping to the principal is a
    # security property, not tidiness: a global key space would let one client
    # replay another client's response by guessing a key, and would let one
    # client deny another the use of a key it had chosen.
    #
    # Uniqueness is enforced here rather than by a read-then-write check in the
    # application. Two concurrent requests both find no row, both proceed, and
    # exactly one commits; the loser learns it lost from the constraint instead
    # of creating a duplicate claim.
    "api_idempotency",
    metadata,
    Column("principal_id", String(128), primary_key=True),
    Column("idempotency_key_hash", String(64), primary_key=True),
    # The key itself is never stored. A client chooses it and it can carry
    # anything - an internal ticket reference, a subject's name - and this table
    # is read by people investigating incidents rather than by the client.
    Column("request_hash", String(64), nullable=False),
    Column("response_status", Integer, nullable=False),
    Column("response_body", JSON, nullable=False),
    Column("claim_id", String(64), nullable=True, index=True),
    Column("created_at", UtcDateTime, nullable=False, index=True),
    Column("expires_at", UtcDateTime, nullable=True),
)

audit_events_table = Table(
    "audit_events",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("actor_id", String(128), nullable=False, index=True),
    Column("credential_id", String(128), nullable=False),
    Column("principal_kind", String(16), nullable=False),
    Column("operation", String(48), nullable=False),
    Column("outcome", String(16), nullable=False, index=True),
    Column("subject_id", String(64), nullable=True, index=True),
    Column("detail", Text, nullable=False, default=""),
    Column("recorded_at", UtcDateTime, nullable=False, index=True),
)


# --- Entity resolution ------------------------------------------------------
#
# `entities` holds only what was true at creation. Everything the system learns
# afterwards - alternative names, provider identifiers, a date of birth that
# arrived in a later payload - lives in its own insert-only child table rather
# than as a mutable column. See ADR-0011: a learned attribute is an
# observation, and observations accumulate.

entities_table = Table(
    "entities",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("display_name", String(200), nullable=False),
    Column("kind", String(32), nullable=False, index=True),
    Column("created_at", UtcDateTime, nullable=False),
)

entity_names_table = Table(
    "entity_names",
    metadata,
    Column("entity_id", String(64), ForeignKey("entities.id"), primary_key=True),
    Column("name", String(200), primary_key=True),
    Column("recorded_at", UtcDateTime, nullable=False),
)

entity_external_refs_table = Table(
    "entity_external_refs",
    metadata,
    Column("entity_id", String(64), ForeignKey("entities.id"), primary_key=True),
    Column("external_ref", String(200), primary_key=True),
    Column("recorded_at", UtcDateTime, nullable=False),
)

entity_dates_of_birth_table = Table(
    # More than one row per entity is possible and is not an error: it means
    # two payloads disagreed. The earliest observation wins on load, and the
    # disagreement stays visible instead of being silently overwritten.
    "entity_dates_of_birth",
    metadata,
    Column("entity_id", String(64), ForeignKey("entities.id"), primary_key=True),
    Column("date_of_birth", String(10), primary_key=True),
    Column("recorded_at", UtcDateTime, nullable=False),
)

entity_merges_table = Table(
    "entity_merges",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("left_entity_id", String(64), ForeignKey("entities.id"), nullable=False),
    Column("right_entity_id", String(64), ForeignKey("entities.id"), nullable=False),
    Column("decision", String(32), nullable=False),
    Column("actor_id", String(128), nullable=True),
    Column("recorded_at", UtcDateTime, nullable=False),
)

entity_splits_table = Table(
    "entity_splits",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("merge_id", String(64), ForeignKey("entity_merges.id"), nullable=False),
    Column("reason", Text, nullable=False),
    Column("actor_id", String(128), nullable=True),
    Column("recorded_at", UtcDateTime, nullable=False),
)

entity_review_items_table = Table(
    "entity_review_items",
    metadata,
    Column("entity_id", String(64), ForeignKey("entities.id"), primary_key=True),
    # Nullable because rows written before this column existed have no mention
    # to name. Without it a restored review item carried a freshly minted
    # `MentionId` that no resolution referred to, so `re_resolve` — which clears
    # the queue by mention id — cleared nothing after a restart. The item was
    # then never marked worked, was written back on the next dump, and the
    # entity was reported as awaiting review for ever.
    Column("mention_id", String(64), ForeignKey("entity_mentions.id"), nullable=True, index=True),
    Column("mention_name", String(200), nullable=False),
    Column("mention_kind", String(32), nullable=False),
    Column("decision", String(32), nullable=False),
    Column("score", Float, nullable=True),
    Column("reasons", JSON, nullable=False),
    Column("candidates", JSON, nullable=False),
    Column("recorded_at", UtcDateTime, nullable=False),
)

entity_review_resolutions_table = Table(
    # A worked queue item is marked, never deleted. How long identity decisions
    # sat unreviewed is an operational fact worth keeping.
    "entity_review_resolutions",
    metadata,
    Column("entity_id", String(64), ForeignKey("entities.id"), primary_key=True),
    Column("resolved_at", UtcDateTime, nullable=False),
)


# --- Mentions and resolutions -----------------------------------------------
#
# The audit chain from "what a source said" to "which real person we decided it
# was". Both insert-only.
#
# `entity_review_items` remains the *work queue* and empties as items are
# worked. These two tables are the *record* and only grow. Storing only the
# ambiguous minority that reached a human was backwards: the auto-merges are the
# decisions nobody looked at, so they are the ones whose reasoning has to
# survive (ADR-0020).

entity_mentions_table = Table(
    # Immutable. A mention is what one provider said on one occasion; a later
    # payload saying something different is a new row, never an edit to this
    # one. That is what lets a resolution be re-examined against the evidence
    # that produced it rather than against a rewritten version of it.
    "entity_mentions",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("name", String(200), nullable=False),
    Column("kind", String(32), nullable=False, index=True),
    Column("external_ref", String(200), nullable=True, index=True),
    Column("date_of_birth", String(10), nullable=True),
    Column("club_hint", String(200), nullable=True),
    Column("nationality", String(100), nullable=True),
    Column("source_provider", String(100), nullable=True, index=True),
    Column("observed_at", UtcDateTime, nullable=True),
    # No foreign key to `evidence.id` on purpose. Mentions and the provenance
    # graph are dumped by separate writers with no ordering guarantee between
    # them, and a constraint here would make the audit link a write-ordering
    # problem. The link is asserted by test instead.
    Column("evidence_id", String(64), nullable=True, index=True),
    Column("recorded_at", UtcDateTime, nullable=False),
)

entity_resolutions_table = Table(
    "entity_resolutions",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("mention_id", String(64), ForeignKey("entity_mentions.id"), nullable=False, index=True),
    Column("decision", String(32), nullable=False, index=True),
    Column("selected_entity_id", String(64), ForeignKey("entities.id"), nullable=True, index=True),
    Column("created_new_entity", Boolean, nullable=False, default=False),
    Column("score", Float, nullable=True),
    Column("reasons", JSON, nullable=False, default=list),
    Column("candidate_entity_ids", JSON, nullable=False, default=list),
    Column("resolved_by", String(128), nullable=True),
    # Who *judged*, as against who ran the matcher. Added beside `resolved_by`
    # rather than replacing it, so no stored value changes meaning: historical
    # rows are NULL, which is the honest answer to "did a person decide this"
    # for a column that never distinguished the two.
    Column("decided_by_principal", String(128), nullable=True),
    # The matcher's verdict about the candidate set, which is not the
    # resolution's own decision. An entirely vetoed candidate set resolves to
    # `no_match` — a new entity was created — while the assessment behind it is
    # a `veto`, and only the second says the system actively ruled a candidate
    # out. NULL on historical rows, where the two were indistinguishable.
    Column("assessment_decision", String(32), nullable=True),
    Column("resolver_version", String(64), nullable=False),
    # Self-referential rather than a mutable "active" flag. Which resolution is
    # in force is computed by finding the one nothing supersedes, the same way
    # canonical identity is computed from unreversed merges. A flag can be
    # flipped without trace; a supersession is a row.
    Column(
        "supersedes_resolution_id",
        String(64),
        ForeignKey("entity_resolutions.id"),
        nullable=True,
    ),
    Column("recorded_at", UtcDateTime, nullable=False, index=True),
    # At most one *initial* resolution per mention, enforced here rather than by
    # a read-then-write check in the application.
    #
    # Found by a concurrency test in M6.3.1: three simultaneous adjudications of
    # one mention all committed, because each minted a fresh resolution id and
    # each created its own new entity. The result was one mention with three
    # decisions, three entities, and "which is in force" settled by list order.
    # Identity is exactly the thing this system must not decide by accident.
    #
    # Partial rather than plain: a supersession chain is many rows for one
    # mention and is correct. What must be unique is the row at the head of the
    # chain — the first adjudication, the one with nothing behind it.
    Index(
        "uq_entity_resolutions_initial_per_mention",
        "mention_id",
        unique=True,
        sqlite_where=text("supersedes_resolution_id IS NULL"),
        postgresql_where=text("supersedes_resolution_id IS NULL"),
    ),
)


# --- Typed relationships ----------------------------------------------------
#
# Two tiers, and the boundary between them is ADR-0012.
#
# `relationship_claims` is authoritative and insert-only. It records what a
# claim asserts in structured form and nothing else; it carries no status,
# because the status of the relationship is the status of the claim.
#
# `relationship_projection_builds` and `relationship_edges` are derived. They
# are written only by the projection builder, and dropping both loses nothing -
# rerunning the builder over the same graph reproduces them (ADR-0016).

# Retired in M5.1.1 (ADR-0019). Declarations named a subject, predicate, object
# and interval and pointed at a justifying claim; the pointer could point at the
# wrong claim, which is how a stadium naming-rights announcement projected an
# employment edge. What a claim asserts is part of the claim now.
#
# The rows are archived rather than dropped. A declaration was the authoritative
# record of what somebody said a claim asserted, and some of these rows are the
# evidence that the laundering path was real; destroying them would erase the
# only account of what the system believed before the correction.
#
# No foreign keys: an archive must survive its referents being corrected or
# superseded, and a constraint would make preserving history conditional on the
# present. Nothing writes it outside the archive migration.
relationship_claims_archive_table = Table(
    "relationship_claims_archive",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("claim_id", String(64), nullable=False),
    Column("relationship", String(48), nullable=False),
    Column("subject_entity_id", String(64), nullable=False),
    Column("object_entity_id", String(64), nullable=False),
    Column("valid_from", UtcDateTime, nullable=True),
    Column("valid_to", UtcDateTime, nullable=True),
    Column("asserted_at", UtcDateTime, nullable=False),
    Column("recorded_at", UtcDateTime, nullable=False),
)

relationship_projection_builds_table = Table(
    "relationship_projection_builds",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("builder_version", String(64), nullable=False),
    Column("built_at", UtcDateTime, nullable=False, index=True),
    Column("built_from", UtcDateTime, nullable=True),
    Column("content_hash", String(64), nullable=False),
)

relationship_edges_table = Table(
    "relationship_edges",
    metadata,
    Column("id", String(64), primary_key=True),
    Column(
        "build_id",
        String(64),
        ForeignKey("relationship_projection_builds.id"),
        nullable=False,
        index=True,
    ),
    Column("relationship", String(48), nullable=False, index=True),
    Column("subject_entity_id", String(64), nullable=False, index=True),
    Column("object_entity_id", String(64), nullable=False, index=True),
    Column("valid_from", UtcDateTime, nullable=True),
    Column("valid_to", UtcDateTime, nullable=True),
    Column("asserted_at", UtcDateTime, nullable=False),
    Column("recorded_at", UtcDateTime, nullable=False),
    Column("confirmed_at", UtcDateTime, nullable=False),
    # Published beside the claim count so neither can be mistaken for the other:
    # three claims tracing to one press release are three claims and one
    # lineage, and only the second is corroboration.
    Column("independent_lineages", Integer, nullable=False, default=1),
    Column("confidence", Float, nullable=False),
)

relationship_edge_claims_table = Table(
    # The back-reference from ADR-0012, as a join rather than a JSON blob: "what
    # evidence supports this relationship" has to be answerable in one traversal
    # or the projection is not worth building.
    "relationship_edge_claims",
    metadata,
    Column("edge_id", String(64), ForeignKey("relationship_edges.id"), primary_key=True),
    Column("claim_id", String(64), ForeignKey("claims.id"), primary_key=True),
)


claim_propositions_table = Table(
    # One row per claim, at most. The primary key on `claim_id` is where "at
    # most one proposition" is enforced at the storage tier: a second row for
    # the same claim is a constraint violation, not a variant to reconcile at
    # read time.
    #
    # Endpoints carry foreign keys to `entity_mentions` because a proposition
    # naming a mention that does not exist is a relationship about nobody. The
    # cost is a write-ordering requirement - mentions must be stored before a
    # claim carrying a proposition that names them - and that is the correct
    # trade: an ordering bug is loud, a dangling endpoint is silent.
    "claim_propositions",
    metadata,
    Column("claim_id", String(64), ForeignKey("claims.id"), primary_key=True),
    Column(
        "subject_mention_id",
        String(64),
        ForeignKey("entity_mentions.id"),
        nullable=False,
        index=True,
    ),
    Column("predicate", String(48), nullable=False, index=True),
    Column(
        "object_mention_id",
        String(64),
        ForeignKey("entity_mentions.id"),
        nullable=False,
        index=True,
    ),
    Column("valid_from", UtcDateTime, nullable=True),
    Column("valid_to", UtcDateTime, nullable=True),
    CheckConstraint("subject_mention_id <> object_mention_id", name="ck_proposition_endpoints"),
    CheckConstraint(
        "valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from",
        name="ck_proposition_interval",
    ),
)


# --- The match domain (M6.5-B) ----------------------------------------------
#
# Insert-only like everything above, and carrying no status column of any kind.
# A `TruthStatus`-shaped column here would be the second adjudication machine
# ADR-0022 refuses, reintroduced at the storage tier where no domain test would
# be looking for it.
#
# Every table stores exactly what the frozen M6.5-A record holds and nothing
# more. There is no score, no canonical flag, no provider priority and no
# `is_head`. The first three would decide between providers; the fourth would
# need a second write after the append, and the window between them is a crash
# window in which storage holds a revision no reader can see.
#
# **What "one head per chain" is enforced by, precisely.** It is three
# properties, and the constraints below implement the first two:
#
#   1. one opening revision per chain — the partial unique indexes named
#      `uq_*_opening`, over the record's provenance lineage;
#   2. no fork — the `unique=True` on every `supersedes` column, so one
#      revision cannot have two successors;
#   3. exactly one head — which follows from (1) and (2) over a finite
#      append-only chain, and from neither alone.
#
# `entity_resolutions` enforces only (1). It permits two rows superseding one
# resolution, so a chain there can fork and present two heads; nothing in the
# match domain wants a branching revision chain for one provider, so (2) is
# added here.
#
# **A successor stays inside its own chain**, enforced by a composite foreign
# key rather than by a read-then-write check in the application: a revision may
# only supersede a record with the same provenance lineage, and for an
# observation the same fixture and the same kind as well. Without it, one
# provider's clock revision can supersede another provider's — reconciliation
# performed by an INSERT, in the increment that is forbidden to reconcile.
#
# What storage deliberately does **not** enforce: one revision per fixture, one
# team sheet per side, one state per fixture. Each would discard the second
# provider's account at the point of capture, and unstored data cannot be
# recovered by an append.


def _provenance_columns() -> list[Column[Any]]:
    """The four columns every match record carries, with no default and no NULL.

    A factory because a `Column` belongs to one table. Written once because a
    nullable provenance column anywhere in this domain makes fabrication a
    one-line backfill: somebody fills the gap with a plausible source and
    nothing fails.
    """
    return [
        Column("source_id", String(64), ForeignKey("sources.id"), nullable=False, index=True),
        Column("evidence_id", String(64), ForeignKey("evidence.id"), nullable=False, index=True),
        Column("published_at", UtcDateTime, nullable=False),
        Column("ingested_at", UtcDateTime, nullable=False),
    ]


match_competitions_table = Table(
    "match_competitions",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("competition_mention_id", String(64), nullable=False, index=True),
    Column("asserted_name", String(200), nullable=False),
    Column("supersedes", String(64), nullable=True, unique=True),
    *_provenance_columns(),
    UniqueConstraint("id", "source_id", name="uq_match_competitions_lineage"),
    ForeignKeyConstraint(
        ["supersedes", "source_id"],
        ["match_competitions.id", "match_competitions.source_id"],
        name="fk_match_competitions_same_lineage",
    ),
)

match_seasons_table = Table(
    "match_seasons",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("competition_id", String(64), ForeignKey("match_competitions.id"), nullable=False),
    Column("asserted_label", String(64), nullable=False),
    Column("supersedes", String(64), nullable=True, unique=True),
    *_provenance_columns(),
    UniqueConstraint("id", "source_id", name="uq_match_seasons_lineage"),
    ForeignKeyConstraint(
        ["supersedes", "source_id"],
        ["match_seasons.id", "match_seasons.source_id"],
        name="fk_match_seasons_same_lineage",
    ),
)

match_venues_table = Table(
    "match_venues",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("venue_mention_id", String(64), nullable=True, index=True),
    Column("asserted_name", String(200), nullable=False),
    Column("supersedes", String(64), nullable=True, unique=True),
    *_provenance_columns(),
    UniqueConstraint("id", "source_id", name="uq_match_venues_lineage"),
    ForeignKeyConstraint(
        ["supersedes", "source_id"],
        ["match_venues.id", "match_venues.source_id"],
        name="fk_match_venues_same_lineage",
    ),
)

match_fixtures_table = Table(
    # No unique key over the clubs and the kickoff, and no opening index.
    #
    # Two providers filing the same match produce two fixtures, and both are
    # kept: that is the disagreement M6.5 exists to model, and a constraint
    # here would resolve it by refusing the second write. Recognising that two
    # fixture records describe one match is identity, and identity is M6.5-D.
    #
    # Which leaves one real gap, stated rather than papered over: this table
    # cannot tell a duplicate from a disagreement, because a `Fixture` carries
    # no feed key to tell them apart with. M6.5-C closes exactly that gap for
    # observations, by keying ingestion on the provider's own external key —
    # and it does **not** close it for fixtures, because fixture ingestion is
    # not built. A redelivered calendar payload therefore creates a second
    # fixture today. Recorded in `docs/engineering-contract.md` as an open gap.
    "match_fixtures",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("season_id", String(64), ForeignKey("match_seasons.id"), nullable=True),
    Column("venue_id", String(64), ForeignKey("match_venues.id"), nullable=True),
    Column("home_club_mention_id", String(64), nullable=False, index=True),
    Column("away_club_mention_id", String(64), nullable=False, index=True),
    Column("scheduled_kickoff", UtcDateTime, nullable=True),
    Column("supersedes", String(64), nullable=True, unique=True),
    *_provenance_columns(),
    UniqueConstraint("id", "source_id", name="uq_match_fixtures_lineage"),
    ForeignKeyConstraint(
        ["supersedes", "source_id"],
        ["match_fixtures.id", "match_fixtures.source_id"],
        name="fk_match_fixtures_same_lineage",
    ),
    CheckConstraint(
        "home_club_mention_id <> away_club_mention_id",
        name="ck_match_fixtures_two_clubs",
    ),
)

match_teams_table = Table(
    # `(fixture_id, side)` is deliberately not unique — two providers filing
    # different XIs produce two records, and deciding between them is M6.5-D.
    "match_teams",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("fixture_id", String(64), ForeignKey("match_fixtures.id"), nullable=False, index=True),
    Column("side", String(8), nullable=False),
    Column("club_mention_id", String(64), nullable=False, index=True),
    Column("asserted_name", String(200), nullable=False),
    Column("asserted_formation", String(32), nullable=True),
    Column("supersedes", String(64), nullable=True, unique=True),
    *_provenance_columns(),
    UniqueConstraint("id", "fixture_id", "source_id", name="uq_match_teams_lineage"),
    ForeignKeyConstraint(
        ["supersedes", "fixture_id", "source_id"],
        ["match_teams.id", "match_teams.fixture_id", "match_teams.source_id"],
        name="fk_match_teams_same_lineage",
    ),
)

match_team_slots_table = Table(
    # One row per name on a team sheet. `slot_index` is the position in the
    # sheet as filed, not a shirt number and not a rank: it exists so the sheet
    # reconstructs in the order the provider sent it, because a reordered XI is
    # a different assertion about who was named first.
    "match_team_slots",
    metadata,
    Column("match_team_id", String(64), ForeignKey("match_teams.id"), primary_key=True),
    Column("slot_index", Integer, primary_key=True),
    Column("player_mention_id", String(64), nullable=False, index=True),
    Column("asserted_name", String(200), nullable=False),
    Column("asserted_shirt_number", Integer, nullable=True),
    Column("role", String(16), nullable=False),
    Column("position_as_filed", String(64), nullable=True),
)

match_observations_table = Table(
    # Fixture-state revisions and match-clock readings are both rows here,
    # separated by `kind` rather than by table. Two tables would need two head
    # rules, and the second one written would be the one that drifts.
    #
    # The clock is stored flattened into three columns rather than as JSON so
    # that a reading is queryable and a malformed one is a constraint violation
    # instead of a parse failure at read time. `event_at` sits beside it and is
    # never derived from it: a goal at 62:14 has a match clock and an event
    # time, and they are independent facts (ADR-0022).
    "match_observations",
    metadata,
    Column("id", String(64), primary_key=True),
    Column("fixture_id", String(64), ForeignKey("match_fixtures.id"), nullable=False, index=True),
    Column("kind", String(32), nullable=False, index=True),
    Column("provider_event_ref", String(200), nullable=False, index=True),
    Column("reading_period", String(32), nullable=True),
    Column("reading_elapsed_seconds", Integer, nullable=True),
    Column("reading_added_time_seconds", Integer, nullable=True),
    # Not `precision`: it is a reserved word in several dialects, and a column
    # that needs quoting somewhere gets unquoted somewhere else.
    Column("clock_precision", String(16), nullable=False),
    Column("clock_running", Boolean, nullable=True),
    Column("kick_index", Integer, nullable=True),
    Column("event_at", UtcDateTime, nullable=True),
    Column("match_team_id", String(64), ForeignKey("match_teams.id"), nullable=True),
    Column("subject_mention_id", String(64), nullable=True, index=True),
    Column("related_mention_id", String(64), nullable=True),
    Column("fixture_state", String(16), nullable=True),
    Column("supersedes", String(64), nullable=True, unique=True),
    *_provenance_columns(),
    UniqueConstraint("id", "fixture_id", "source_id", "kind", name="uq_match_observations_lineage"),
    ForeignKeyConstraint(
        ["supersedes", "fixture_id", "source_id", "kind"],
        [
            "match_observations.id",
            "match_observations.fixture_id",
            "match_observations.source_id",
            "match_observations.kind",
        ],
        name="fk_match_observations_same_lineage",
    ),
    CheckConstraint(
        # A reading is present or absent as a whole. Half a reading would let a
        # row carry added time with no period to attach it to, which sorts
        # nowhere and renders as nothing.
        "(reading_period IS NULL AND reading_added_time_seconds IS NULL) "
        "OR (reading_period IS NOT NULL AND reading_added_time_seconds IS NOT NULL)",
        name="ck_match_observations_reading_is_whole",
    ),
    CheckConstraint(
        "reading_elapsed_seconds IS NULL OR reading_elapsed_seconds >= 0",
        name="ck_match_observations_elapsed_non_negative",
    ),
    CheckConstraint(
        "reading_added_time_seconds IS NULL OR reading_added_time_seconds >= 0",
        name="ck_match_observations_added_time_non_negative",
    ),
    CheckConstraint(
        # The M6.5-A model validator, restated where a direct writer cannot
        # bypass it: only a state change may name a state, and it must.
        "(kind = 'fixture_state_change') = (fixture_state IS NOT NULL)",
        name="ck_match_observations_state_only_where_it_belongs",
    ),
    # One opening revision per chain.
    #
    # The predicate was `supersedes IS NULL AND provider_event_ref IS NOT NULL`,
    # and the second clause was load-bearing in the wrong direction: SQL treats
    # NULLs as distinct, so two ref-less openings for one (fixture, source,
    # kind) were both accepted and the chain acquired two derived heads. The
    # column is now NOT NULL, which removes the case rather than excluding it
    # from the index — an exclusion only holds while nobody writes the excluded
    # shape.
    Index(
        "uq_match_observations_opening",
        "fixture_id",
        "source_id",
        "provider_event_ref",
        "kind",
        unique=True,
        sqlite_where=text("supersedes IS NULL"),
        postgresql_where=text("supersedes IS NULL"),
    ),
)

match_observation_ingestions_table = Table(
    # M6.5-C. The index that makes provider redelivery safe, and the only place
    # a payload's identity is recorded.
    #
    # Not a record of what a source asserted — that is `match_observations`,
    # and this row points at one. It carries no `published_at` or `ingested_at`
    # of its own for exactly that reason: its provenance is the evidence node
    # it names, and a second set of timestamps here would be a second answer to
    # "when did the source say it".
    #
    # The key is (source, namespace, external key), and all three parts carry
    # weight. Without `source_id`, two providers' accounts of one incident
    # collide and the second write is discarded at the point of capture — the
    # failure this milestone exists to prevent. Without `provider_namespace`,
    # a provider's event keys collide with its own fixture keys, or with those
    # of a feed it later migrated to.
    #
    # `payload_digest` is what separates a replay from a revision, and the
    # uniqueness below is the whole idempotency guarantee: two concurrent
    # deliveries of one payload both find nothing, both insert, and exactly one
    # commits. A read-then-write check in the application loses that race by
    # design, and the loser would create a second evidence node — which the
    # independence engine would then count as a second report.
    "match_observation_ingestions",
    metadata,
    Column("evidence_id", String(64), ForeignKey("evidence.id"), primary_key=True),
    Column("source_id", String(64), ForeignKey("sources.id"), nullable=False, index=True),
    Column("provider_namespace", String(100), nullable=False),
    Column("external_event_key", String(200), nullable=False),
    Column("payload_digest", String(64), nullable=False),
    Column("claim_id", String(64), ForeignKey("claims.id"), nullable=False, index=True),
    Column(
        "observation_id",
        String(64),
        ForeignKey("match_observations.id"),
        nullable=False,
        unique=True,
    ),
    # Same shape as every revision chain in the match schema: unique, so one
    # payload cannot be replaced twice, which is what keeps the chain's head
    # derivable rather than arbitrary.
    Column(
        "predecessor_evidence_id",
        String(64),
        ForeignKey("match_observation_ingestions.evidence_id"),
        nullable=True,
        unique=True,
    ),
    Column("recorded_at", UtcDateTime, nullable=False),
    UniqueConstraint(
        "source_id",
        "provider_namespace",
        "external_event_key",
        "payload_digest",
        name="uq_match_observation_ingestions_payload",
    ),
    Index(
        "uq_match_observation_ingestions_opening",
        "source_id",
        "provider_namespace",
        "external_event_key",
        unique=True,
        sqlite_where=text("predecessor_evidence_id IS NULL"),
        postgresql_where=text("predecessor_evidence_id IS NULL"),
    ),
)

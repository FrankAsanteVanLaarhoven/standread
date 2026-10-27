"""One request, one transaction, and the database is the authority.

Until M6.3 an API write mutated an in-memory graph and stopped there. Storage
was reached only by an explicit dump command, so the honest description of a
successful ``201`` was *we will remember this until the process restarts*. That
is not a durability gap in the usual sense — nothing was silently lost during
normal operation — it is worse than that: the system looked durable, answered
consistently, and discarded everything on a deploy.

Three roles, stated once so nothing has to infer them:

* **The database is the source of durable state.** A write is not a write until
  it commits here.
* **The in-memory graph is a reconstructable operational representation.** It is
  rebuilt from storage at startup and holds nothing storage does not.
* **The projection is a disposable materialisation.** It is recomputed from the
  other two and never reconciled.

**Commit first, then apply in memory.** The order is the whole design and it is
the opposite of what the in-memory unit of work did in M6.2. Applying first
meant a storage failure left records in memory that had to be unwound, which
needed a removal primitive on an append-only store — defensible, but a primitive
whose only justification was the ordering that created the need for it. With
this ordering there is nothing to unwind: a failed transaction leaves memory
untouched because memory was never touched.

The residual failure is a process that dies between commit and apply. Storage
holds the record, memory does not, and the next startup reconciles by replaying
storage. That is the correct direction to fail in — the durable record survives
and the volatile view catches up — and it is why the appends performed after
commit must be ones that cannot themselves fail.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy import insert, select
from sqlalchemy.engine import Connection

from nqfin.auth.audit import AuditEvent
from nqfin.domain.models import Assertion, Claim
from nqfin.entities.models import EntityMention
from nqfin.persistence.tables import (
    api_idempotency_table,
    assertions_table,
    audit_events_table,
    claim_propositions_table,
    claims_table,
    entity_mentions_table,
)


class PersistenceUnavailableError(RuntimeError):
    """No durable store is configured, so a write cannot be accepted.

    Raised rather than falling back to memory. A deployment that accepted
    structured writes and held them nowhere would return the same ``201`` as a
    working one, and the difference would only surface on the next restart —
    after a newsroom had filed a day's reports.
    """


@dataclass(frozen=True, slots=True)
class WriteRecord:
    """Everything one request commits, gathered so it can be written at once.

    Assembled by the caller and handed over whole. A unit of work that accepted
    incremental calls would have a partially-populated state that somebody could
    commit by accident; this one cannot be committed until it has been described
    completely.
    """

    mentions: tuple[EntityMention, ...] = ()
    claim: Claim | None = None
    assertions: tuple[Assertion, ...] = ()
    audit_events: tuple[AuditEvent, ...] = ()
    idempotency: IdempotencyRecord | None = None


@dataclass(frozen=True, slots=True)
class IdempotencyRecord:
    """A completed write, keyed so a retry finds it from any process."""

    principal_id: str
    key_hash: str
    request_hash: str
    response_status: int
    response_body: Any
    claim_id: str | None
    created_at: datetime
    expires_at: datetime | None = None


def _mention_row(mention: EntityMention, recorded_at: datetime) -> dict[str, Any]:
    return {
        "id": mention.id,
        "name": mention.name,
        "kind": mention.kind.value,
        "external_ref": mention.external_ref.key() if mention.external_ref else None,
        "date_of_birth": mention.date_of_birth.isoformat() if mention.date_of_birth else None,
        "club_hint": mention.club_hint,
        "nationality": mention.nationality,
        "source_provider": mention.source_provider,
        "observed_at": mention.observed_at,
        "evidence_id": mention.evidence_id,
        "recorded_at": recorded_at,
    }


def commit_write(conn: Connection, record: WriteRecord, *, recorded_at: datetime) -> None:
    """Write everything in ``record`` on one connection, in dependency order.

    Called inside a transaction the caller owns. It performs no commit of its
    own: the whole point is that the audit row and the claim it describes either
    both land or neither does, and a nested commit here would break exactly
    that.

    Ordering is dictated by the schema's foreign keys. ``claim_propositions``
    references ``entity_mentions``, so mentions precede the claim; assertions
    reference the claim. The ordering requirement is deliberate — a dangling
    proposition endpoint is silent, and an ordering bug is loud.
    """
    if record.mentions:
        conn.execute(
            insert(entity_mentions_table),
            [_mention_row(m, recorded_at) for m in record.mentions],
        )

    claim = record.claim
    if claim is not None:
        conn.execute(
            insert(claims_table),
            {
                "id": claim.id,
                "statement": claim.statement,
                "status": claim.status.value,
                # Written as the empty list it is. The deprecated column keeps
                # its NOT NULL contract without this write path ever putting a
                # value in it (ADR-0020).
                "subject_actor_ids": list(claim.subject_actor_ids),
                "deal_id": claim.deal_id,
                "revision": claim.revision,
                "created_at": claim.created_at,
            },
        )
        proposition = claim.proposition
        if proposition is not None:
            conn.execute(
                insert(claim_propositions_table),
                {
                    "claim_id": claim.id,
                    "subject_mention_id": proposition.subject_mention_id,
                    "predicate": proposition.predicate.value,
                    "object_mention_id": proposition.object_mention_id,
                    "valid_from": proposition.valid_from,
                    "valid_to": proposition.valid_to,
                },
            )

    if record.assertions:
        conn.execute(
            insert(assertions_table),
            [
                {
                    "id": a.id,
                    "claim_id": a.claim_id,
                    "evidence_id": a.evidence_id,
                    "stance": a.stance.value,
                    "asserted_at": a.asserted_at,
                    "asserted_by": a.asserted_by,
                }
                for a in record.assertions
            ],
        )

    if record.audit_events:
        conn.execute(
            insert(audit_events_table),
            [
                {
                    "id": e.id,
                    "actor_id": e.actor_id,
                    "credential_id": e.credential_id,
                    "principal_kind": e.principal_kind.value,
                    "operation": e.operation.value,
                    "outcome": e.outcome.value,
                    "subject_id": e.subject_id,
                    "detail": e.detail,
                    "recorded_at": e.recorded_at,
                }
                for e in record.audit_events
            ],
        )

    if record.idempotency is not None:
        entry = record.idempotency
        # No pre-check. Two concurrent requests with one key both find nothing
        # and both arrive here; the primary key decides, and the loser gets an
        # integrity error rather than a duplicate claim. A read-then-write guard
        # in the application would lose that race by design.
        conn.execute(
            insert(api_idempotency_table),
            {
                "principal_id": entry.principal_id,
                "idempotency_key_hash": entry.key_hash,
                "request_hash": entry.request_hash,
                "response_status": entry.response_status,
                "response_body": entry.response_body,
                "claim_id": entry.claim_id,
                "created_at": entry.created_at,
                "expires_at": entry.expires_at,
            },
        )


@dataclass(frozen=True, slots=True)
class StoredIdempotency:
    """What a previous request with this key committed."""

    request_hash: str
    response_status: int
    response_body: Any


def read_idempotency(
    conn: Connection, *, principal_id: str, key_hash: str
) -> StoredIdempotency | None:
    """The outcome a previous request stored under this key, from any process."""
    row = conn.execute(
        select(
            api_idempotency_table.c.request_hash,
            api_idempotency_table.c.response_status,
            api_idempotency_table.c.response_body,
        ).where(
            api_idempotency_table.c.principal_id == principal_id,
            api_idempotency_table.c.idempotency_key_hash == key_hash,
        )
    ).first()
    if row is None:
        return None
    return StoredIdempotency(
        request_hash=row.request_hash,
        response_status=row.response_status,
        response_body=row.response_body,
    )


@dataclass
class AppliedWrite:
    """The in-memory half, performed only after storage has committed.

    Every operation here is an append whose preconditions were checked before
    the transaction opened, so this cannot fail against a record that just
    committed. That matters: this runs *after* the point of no return, and an
    exception here would leave storage ahead of memory until the next restart.
    """

    graph: Any
    registry: Any
    _applied: list[str] = field(default_factory=list)

    def apply(self, record: WriteRecord) -> None:
        for mention in record.mentions:
            self.registry.observe(mention)
        if record.claim is not None:
            self.graph.add_claim(record.claim)
        for assertion in record.assertions:
            self.graph.add_assertion(assertion)


def existing_mention_ids(conn: Connection, mention_ids: Sequence[str]) -> set[str]:
    """Which of these mentions storage already holds.

    Used to keep a retry that reached storage but not the client from inserting
    the same mention twice.
    """
    if not mention_ids:
        return set()
    rows = conn.execute(
        select(entity_mentions_table.c.id).where(entity_mentions_table.c.id.in_(mention_ids))
    ).all()
    return {row.id for row in rows}


__all__ = [
    "AppliedWrite",
    "IdempotencyRecord",
    "PersistenceUnavailableError",
    "StoredIdempotency",
    "WriteRecord",
    "commit_write",
    "existing_mention_ids",
    "read_idempotency",
]

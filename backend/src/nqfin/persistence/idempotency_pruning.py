"""Removing idempotency records that have outlived their promise.

The one place in this system where deleting a row is correct, and it is worth
saying why that is not a contradiction of the append-only guarantee.

An idempotency record is not a recorded fact about football. It is a **promise
with a stated expiry**: *for the next N hours, a retry of this exact request will
receive this exact response instead of writing again*. Once the promise has
expired the row asserts nothing, and keeping it forever would mean a table that
grows with request volume rather than with what is known — the only table in the
schema for which that is true.

The claim, the mentions, the assertions and the audit row that the request
created are untouched. What expires is the shortcut back to the response, not
the thing the response described.

Three properties this has to have, and each is one a naive `DELETE ... WHERE
expires_at < now` does not:

**A replay racing a prune must not lose its response.** Both run concurrently;
the prune must never remove a row a request is about to read and act on. The
guarantee here is a boundary, not a lock: only rows already past `expires_at` are
eligible, and a replay of an expired key was never entitled to the stored
response in the first place — it falls through to a normal write, which is the
documented behaviour at the end of the retention window.

**Pruning is bounded.** An unbounded delete over a large table takes a lock
proportional to how long it has been since anyone ran it, which means the first
run in production is the worst one. Every call removes at most a stated number
of rows and reports whether more remain.

**Pruning is observable.** It returns what it did rather than logging it, so a
caller decides whether that is a metric, an audit line or nothing at all.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import Engine, delete, func, select
from sqlalchemy.engine import Connection

from nqfin.persistence.tables import api_idempotency_table

#: Rows removed per call unless a caller says otherwise. Small enough that the
#: transaction is short on any backend, which matters because this may run
#: beside live traffic.
DEFAULT_BATCH = 500


@dataclass(frozen=True, slots=True)
class PruneReport:
    """What one pruning pass did. Returned, never logged from inside.

    A function that logged would decide for every caller that this is worth a
    log line. A scheduled sweep wants a metric, an operator running it by hand
    wants a number, and a test wants neither.
    """

    removed: int
    remaining_expired: int
    """Expired rows still present because the batch limit was reached. A caller
    that ignores this and runs once a day will fall permanently behind without
    anything failing, which is why it is on the report rather than inferred."""

    scanned_at: datetime

    @property
    def more_to_do(self) -> bool:
        return self.remaining_expired > 0


def expired_count(conn: Connection, *, now: datetime) -> int:
    """How many records are past their expiry.

    Rows with no `expires_at` are never counted and never pruned: a null expiry
    means the promise has no stated end, and inventing one here would silently
    shorten a retention window somebody chose.
    """
    return int(
        conn.execute(
            select(func.count())
            .select_from(api_idempotency_table)
            .where(
                api_idempotency_table.c.expires_at.is_not(None),
                api_idempotency_table.c.expires_at <= now,
            )
        ).scalar_one()
    )


def prune_expired(engine: Engine, *, now: datetime, batch: int = DEFAULT_BATCH) -> PruneReport:
    """Remove up to ``batch`` expired idempotency records.

    Eligibility is decided entirely by ``expires_at <= now``. There is no other
    condition, and that is deliberate: any rule involving "recently used" or
    "probably finished" would make the retention window a guess rather than the
    contract it was published as.

    Selects the keys first and deletes exactly those. A bare `DELETE ... LIMIT`
    is not portable, and more importantly the two-step form makes the batch
    boundary an explicit set of rows rather than whatever the backend happened to
    reach — so the count returned is the count removed.
    """
    if batch < 1:
        raise ValueError("batch must be at least 1")

    with engine.begin() as conn:
        doomed = conn.execute(
            select(
                api_idempotency_table.c.principal_id,
                api_idempotency_table.c.idempotency_key_hash,
            )
            .where(
                api_idempotency_table.c.expires_at.is_not(None),
                api_idempotency_table.c.expires_at <= now,
            )
            .order_by(api_idempotency_table.c.expires_at)
            .limit(batch)
        ).all()

        removed = 0
        for row in doomed:
            result = conn.execute(
                delete(api_idempotency_table).where(
                    api_idempotency_table.c.principal_id == row.principal_id,
                    api_idempotency_table.c.idempotency_key_hash == row.idempotency_key_hash,
                    # Re-checked inside the delete. Between the select above and
                    # this statement another process may have pruned the same
                    # row; the predicate makes that a no-op rather than a
                    # miscount, and keeps a row whose expiry somehow moved.
                    api_idempotency_table.c.expires_at.is_not(None),
                    api_idempotency_table.c.expires_at <= now,
                )
            )
            removed += result.rowcount or 0

        remaining = expired_count(conn, now=now)

    return PruneReport(removed=removed, remaining_expired=remaining, scanned_at=now)


def prune_until_clear(
    engine: Engine, *, now: datetime, batch: int = DEFAULT_BATCH, max_batches: int = 100
) -> PruneReport:
    """Run bounded passes until nothing expired remains, or the cap is reached.

    ``max_batches`` is a backstop, not a target. Without it a sweep against a
    clock that keeps moving forward could run indefinitely, and an operational
    job that never returns is worse than one that leaves work for the next run.
    """
    total = 0
    report = PruneReport(removed=0, remaining_expired=0, scanned_at=now)
    for _ in range(max_batches):
        report = prune_expired(engine, now=now, batch=batch)
        total += report.removed
        if not report.more_to_do:
            break
    return PruneReport(removed=total, remaining_expired=report.remaining_expired, scanned_at=now)


__all__ = ["DEFAULT_BATCH", "PruneReport", "expired_count", "prune_expired", "prune_until_clear"]

"""The write seam every route goes through.

One shape, applied everywhere:

```
validate            → raises before anything is touched
begin transaction   → append this act's rows, and its audit row
commit              → the point of no return
apply to memory     → appends whose preconditions were settled by the validation
```

**Validation before the transaction, not inside it.** A route that opened a
transaction and then discovered the write was illegal would hold a connection
for the duration of a domain check, and would have to distinguish "the storage
refused" from "the act was never allowed" after the fact. The two get different
status codes and only one is worth retrying.

**Memory last.** M6.2 applied first and unwound on failure, which needed a
removal primitive on an append-only store. Reversing the order removed the need;
this module is what keeps it removed. If the transaction fails, memory is
untouched because memory was never touched.

**Nothing here scans.** M6.3 made writes durable by syncing the whole in-memory
state after each request — correct, and the wrong shape, because the cost of
recording one source grew with the size of the graph. Each caller supplies the
rows its act creates, through :mod:`nqfin.persistence.repositories`.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime

from fastapi import HTTPException
from sqlalchemy import Engine
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from nqfin.api.deps import AppState
from nqfin.auth.audit import AuditEvent, AuditLog, AuditOutcome
from nqfin.auth.policy import Operation
from nqfin.auth.principal import Principal
from nqfin.persistence.repositories import append_audit_event
from nqfin.persistence.unit_of_work import PersistenceUnavailableError


class WriteConflictCode:
    """Stable codes for a write that lost a race.

    Distinct from validation failures on purpose. A validation failure will fail
    the same way forever; a conflict means somebody else got there first, and the
    caller's correct response is usually to re-read and decide again rather than
    to retry blindly. A single generic 500 would leave them unable to tell.
    """

    STALE_REVISION = "STALE_REVISION"
    """The claim was corrected between this request reading it and committing."""

    CONCURRENT_ADJUDICATION = "CONCURRENT_ADJUDICATION"
    """Another resolution for this mention committed first."""

    MERGE_STATE_CHANGED = "MERGE_STATE_CHANGED"
    """The merge or split this request assumed is no longer the current one."""

    TRANSACTION_CONFLICT = "TRANSACTION_CONFLICT"
    """A storage constraint refused the write and no more specific cause is known."""


#: Which conflict a failed operation reports. Written per operation rather than
#: guessed from the database's error text, which differs by backend and is not a
#: contract anyone should parse.
_CONFLICT_BY_OPERATION: dict[Operation, str] = {
    Operation.TRANSITION_CLAIM: WriteConflictCode.STALE_REVISION,
    Operation.RESOLVE_ENTITY: WriteConflictCode.CONCURRENT_ADJUDICATION,
    Operation.MERGE_ENTITIES: WriteConflictCode.MERGE_STATE_CHANGED,
}


def engine_of(state: AppState) -> Engine:
    """The durable store, or a refusal.

    Writes fail closed. A deployment that accepted them and held them nowhere
    would answer exactly like a working one until the next restart.
    """
    if state.engine is None:
        raise PersistenceUnavailableError(
            "no durable store is configured; this deployment cannot accept a write it "
            "would not survive a restart"
        )
    return state.engine


def audit_event(
    principal: Principal,
    operation: Operation,
    *,
    at: datetime,
    subject_id: str | None = None,
    detail: str = "",
) -> AuditEvent:
    return AuditLog.build(
        principal, operation, AuditOutcome.PERMITTED, at, subject_id=subject_id, detail=detail
    )


def commit_and_apply(
    state: AppState,
    *,
    operation: Operation,
    rows: Callable[[Connection], None],
    apply: Callable[[], object],
    event: AuditEvent,
) -> None:
    """Persist one act, then make it visible in memory.

    ``rows`` writes exactly what this act creates. ``apply`` performs the
    in-memory appends, and runs only after the commit — so it can never be asked
    to undo anything. Its return value is discarded: the domain methods hand back
    what they appended, and a caller that needed it already has the object it
    passed in.
    """
    engine = engine_of(state)
    try:
        with engine.begin() as conn:
            rows(conn)
            append_audit_event(conn, event)
    except IntegrityError as error:
        raise HTTPException(
            status_code=409,
            detail={
                "code": _CONFLICT_BY_OPERATION.get(
                    operation, WriteConflictCode.TRANSACTION_CONFLICT
                ),
                "detail": (
                    "a concurrent write committed first; re-read the current state before "
                    "deciding again"
                ),
            },
        ) from error
    except SQLAlchemyError as error:
        raise HTTPException(
            status_code=500,
            detail={
                "code": "TRANSACTION_ROLLED_BACK",
                "detail": (
                    "the write did not commit and nothing was recorded; the request is safe "
                    "to retry"
                ),
            },
        ) from error
    apply()
    state.audit.append(event)


__all__ = ["WriteConflictCode", "audit_event", "commit_and_apply", "engine_of"]

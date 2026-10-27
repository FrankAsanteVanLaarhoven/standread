"""Persistence for credentials and the audit log.

Both are insert-only, matching the provenance schema. Revocation is a row in
``api_key_revocations`` rather than a column update on ``api_keys``, so a
credential cannot be quietly un-revoked and the timing of a revocation survives
as evidence.
"""

from __future__ import annotations

from sqlalchemy import insert, select
from sqlalchemy.engine import Connection

from nqfin.auth.audit import AuditEvent, AuditLog, AuditOutcome
from nqfin.auth.keys import ApiKeyRecord, ApiKeyStore
from nqfin.auth.policy import Operation
from nqfin.auth.principal import PrincipalKind
from nqfin.auth.scopes import Role
from nqfin.domain.ids import PrincipalId
from nqfin.persistence.tables import (
    api_key_revocations_table,
    api_keys_table,
    audit_events_table,
)


def dump_api_keys(store: ApiKeyStore, conn: Connection) -> None:
    """Persist keys and revocations not already stored. Idempotent."""
    known = {row[0] for row in conn.execute(select(api_keys_table.c.key_id))}
    new_rows = [
        {
            "key_id": r.key_id,
            "actor_id": r.actor_id,
            "display_name": r.display_name,
            "roles": sorted(role.value for role in r.roles),
            "secret_hash": r.secret_hash,
            "created_at": r.created_at,
            "expires_at": r.expires_at,
        }
        for r in store.all_records().values()
        if r.key_id not in known
    ]
    if new_rows:
        conn.execute(insert(api_keys_table), new_rows)

    revoked = {row[0] for row in conn.execute(select(api_key_revocations_table.c.key_id))}
    revocations = [
        {"key_id": r.key_id, "revoked_at": r.revoked_at}
        for r in store.all_records().values()
        if r.revoked_at is not None and r.key_id not in revoked
    ]
    if revocations:
        conn.execute(insert(api_key_revocations_table), revocations)


def load_api_keys(conn: Connection) -> ApiKeyStore:
    """Rebuild the key store, applying revocations."""
    revocations = {
        row["key_id"]: row["revoked_at"]
        for row in conn.execute(select(api_key_revocations_table)).mappings()
    }
    store = ApiKeyStore()
    for row in conn.execute(select(api_keys_table)).mappings():
        store.add(
            ApiKeyRecord(
                key_id=row["key_id"],
                actor_id=PrincipalId(row["actor_id"]),
                display_name=row["display_name"],
                roles=frozenset(Role(value) for value in row["roles"]),
                secret_hash=row["secret_hash"],
                created_at=row["created_at"],
                expires_at=row["expires_at"],
                revoked_at=revocations.get(row["key_id"]),
            )
        )
    return store


def dump_audit(log: AuditLog, conn: Connection) -> None:
    """Append audit events not already stored. Idempotent by event id."""
    known = {row[0] for row in conn.execute(select(audit_events_table.c.id))}
    rows = [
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
        for e in log.events()
        if e.id not in known
    ]
    if rows:
        conn.execute(insert(audit_events_table), rows)


def load_audit(conn: Connection) -> AuditLog:
    """Rebuild the audit log in recorded order."""
    log = AuditLog()
    log.extend(
        [
            AuditEvent(
                id=row["id"],
                actor_id=PrincipalId(row["actor_id"]),
                credential_id=row["credential_id"],
                principal_kind=PrincipalKind(row["principal_kind"]),
                operation=Operation(row["operation"]),
                outcome=AuditOutcome(row["outcome"]),
                subject_id=row["subject_id"],
                detail=row["detail"],
                recorded_at=row["recorded_at"],
            )
            for row in conn.execute(
                select(audit_events_table).order_by(audit_events_table.c.recorded_at)
            ).mappings()
        ]
    )
    return log

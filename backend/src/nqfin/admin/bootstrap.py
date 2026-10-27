"""Create the first administrator, once, atomically.

Three properties matter more than the convenience.

**The plaintext exists only in the return value.** It is generated, hashed, and
the hash is stored; the secret itself is never persisted, never audited and
never logged. A key recoverable from storage is a key an attacker recovers from
storage.

**One transaction or none.** The principal's key record, the singleton marker
and the audit event commit together. A partial bootstrap that left a key without
an audit trail, or an audit trail claiming success without a key, would be worse
than a failed one — the first is an unaccountable credential and the second is a
false record.

**The race is settled by the storage tier.** ``admin_bootstrap`` has a constant
primary key, so two concurrent attempts cannot both commit. A process-local flag
would be checked by each process separately and let both through.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum, unique

from sqlalchemy import insert, select
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError

from nqfin.auth.audit import AuditEvent, AuditOutcome
from nqfin.auth.keys import issue_key
from nqfin.auth.policy import Operation
from nqfin.auth.principal import PrincipalKind
from nqfin.auth.scopes import Role, Scope, scopes_for
from nqfin.domain.errors import NQFinError
from nqfin.domain.ids import PrincipalId
from nqfin.persistence.tables import admin_bootstrap_table, api_keys_table, audit_events_table

#: Identifies the command that wrote a bootstrap row, so a later operator can
#: tell which version of this logic ran.
COMMAND_VERSION = "bootstrap/1"

#: The constant primary key. One row means one bootstrap.
_SINGLETON = "singleton"

#: The first administrator gets read access and credential management, and
#: nothing else. Not editorial authority, not source protection, not
#: publication: a bootstrap credential exists to create the credentials that
#: carry those, and granting them here would make the one key nobody chose the
#: most powerful key in the system.
BOOTSTRAP_ROLE = Role.ADMIN


@unique
class BootstrapError(StrEnum):
    """Machine-readable failures. A caller scripts against these, not prose."""

    ALREADY_COMPLETED = "BOOTSTRAP_ALREADY_COMPLETED"
    CONCURRENT_CONFLICT = "BOOTSTRAP_CONCURRENT_CONFLICT"
    INVALID_PRINCIPAL_ID = "INVALID_PRINCIPAL_ID"
    INVALID_CONFIGURATION = "INVALID_CONFIGURATION"
    CREDENTIAL_CREATION_FAILED = "CREDENTIAL_CREATION_FAILED"
    AUDIT_WRITE_FAILED = "AUDIT_WRITE_FAILED"
    ROLLED_BACK = "BOOTSTRAP_ROLLED_BACK"


class BootstrapRefusedError(NQFinError):
    """Raised when bootstrap cannot proceed. Carries a stable code."""

    def __init__(self, code: BootstrapError, message: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True, slots=True)
class BootstrapResult:
    """What the operator is told. The plaintext appears here and nowhere else."""

    principal_id: PrincipalId
    key_id: str
    api_key: str
    """Shown once. Not stored, not audited, not logged."""

    def redacted(self) -> dict[str, str]:
        """Everything except the secret, for anything that might be recorded."""
        return {"principal_id": self.principal_id, "key_id": self.key_id}


def already_bootstrapped(conn: Connection) -> bool:
    """Whether this deployment has an administrator already.

    Two conditions, not one. The marker row is the authoritative answer, but a
    deployment can hold admin credentials issued before this command existed —
    so an empty marker table alone does not mean "fresh". Inferring freshness
    from one table while another already holds administrator keys is how a
    second first-administrator gets created on a live system.
    """
    if conn.execute(select(admin_bootstrap_table.c.id)).first() is not None:
        return True
    for row in conn.execute(select(api_keys_table.c.roles)).mappings():
        roles = {Role(value) for value in (row["roles"] or [])}
        if any(Scope.ADMIN in scopes_for(frozenset({role})) for role in roles):
            return True
    return False


def bootstrap_admin(
    conn: Connection,
    *,
    principal_id: str,
    display_name: str,
    now: datetime,
    expires_at: datetime | None = None,
) -> BootstrapResult:
    """Create the first administrator and issue its key, atomically.

    The caller supplies the connection and owns the transaction, so the whole
    unit commits or none of it does. Nothing here catches and continues: a
    partial bootstrap is the outcome this function exists to make impossible.
    """
    if not principal_id.strip():
        raise BootstrapRefusedError(
            BootstrapError.INVALID_PRINCIPAL_ID, "a principal id is required"
        )
    if ":" not in principal_id:
        raise BootstrapRefusedError(
            BootstrapError.INVALID_PRINCIPAL_ID,
            f"{principal_id!r} is not a scheme-qualified principal, e.g. svc:admin",
        )
    if not display_name.strip():
        raise BootstrapRefusedError(
            BootstrapError.INVALID_CONFIGURATION, "a display name is required"
        )
    if already_bootstrapped(conn):
        raise BootstrapRefusedError(
            BootstrapError.ALREADY_COMPLETED,
            "initial bootstrap has already completed; use the documented "
            "administrator recovery procedure",
        )

    issued = issue_key(
        actor_id=PrincipalId(principal_id),
        display_name=display_name,
        roles=frozenset({BOOTSTRAP_ROLE}),
        now=now,
        expires_at=expires_at,
    )
    record = issued.record

    try:
        # The marker first: if two attempts race, the loser fails here before
        # writing a credential rather than after.
        conn.execute(
            insert(admin_bootstrap_table),
            [
                {
                    "id": _SINGLETON,
                    "principal_id": principal_id,
                    "key_id": record.key_id,
                    "command_version": COMMAND_VERSION,
                    "recorded_at": now,
                }
            ],
        )
    except IntegrityError as error:
        raise BootstrapRefusedError(
            BootstrapError.CONCURRENT_CONFLICT,
            "another bootstrap completed first; exactly one initial administrator exists",
        ) from error

    conn.execute(
        insert(api_keys_table),
        [
            {
                "key_id": record.key_id,
                "actor_id": record.actor_id,
                "display_name": record.display_name,
                "roles": sorted(role.value for role in record.roles),
                "secret_hash": record.secret_hash,
                "created_at": record.created_at,
                "expires_at": record.expires_at,
            }
        ],
    )

    event = AuditEvent(
        id=f"aud_{record.key_id}",
        actor_id=PrincipalId(principal_id),
        credential_id=record.key_id,
        principal_kind=PrincipalKind.SERVICE,
        operation=Operation.BOOTSTRAP_ADMIN,
        outcome=AuditOutcome.PERMITTED,
        subject_id=record.key_id,
        # Deliberately names the key by id and never by secret. An audit log
        # that recorded the credential would be a credential store.
        detail=f"INITIAL_ADMIN_BOOTSTRAP {COMMAND_VERSION} role={BOOTSTRAP_ROLE.value}",
        recorded_at=now,
    )
    conn.execute(
        insert(audit_events_table),
        [
            {
                "id": event.id,
                "actor_id": event.actor_id,
                "credential_id": event.credential_id,
                "principal_kind": event.principal_kind.value,
                "operation": event.operation.value,
                "outcome": event.outcome.value,
                "subject_id": event.subject_id,
                "detail": event.detail,
                "recorded_at": event.recorded_at,
            }
        ],
    )

    return BootstrapResult(
        principal_id=PrincipalId(principal_id),
        key_id=record.key_id,
        api_key=issued.plaintext,
    )

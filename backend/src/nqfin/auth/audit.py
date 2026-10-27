"""Editorial audit log.

The provenance graph records *what* is known and on whose word. This records
*who operated the system*: which identity, using which credential, performed
which act, and whether it was permitted.

Denied attempts are recorded as well as permitted ones. A log containing only
successes cannot answer the question that matters after an incident — what did
the compromised credential try to do before it was stopped.

Append-only, like everything else. An audit log that can be edited is not an
audit log.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum, unique

from nqfin.auth.policy import Operation
from nqfin.auth.principal import Principal, PrincipalKind
from nqfin.domain.ids import PrincipalId


@unique
class AuditOutcome(StrEnum):
    PERMITTED = "permitted"
    DENIED = "denied"


@dataclass(frozen=True, slots=True)
class AuditEvent:
    """One attempted editorial act."""

    id: str
    actor_id: PrincipalId
    credential_id: str
    principal_kind: PrincipalKind
    operation: Operation
    outcome: AuditOutcome
    subject_id: str | None
    detail: str
    recorded_at: datetime


@dataclass
class AuditLog:
    """In-memory audit log.

    Reference implementation; a deployment backs this with the ``audit_events``
    table. Reads are provided for incident response, not for the hot path.
    """

    _events: list[AuditEvent] = field(default_factory=list)

    @staticmethod
    def build(
        principal: Principal,
        operation: Operation,
        outcome: AuditOutcome,
        recorded_at: datetime,
        subject_id: str | None = None,
        detail: str = "",
    ) -> AuditEvent:
        """Construct an event without logging it.

        Separated from :meth:`record` so a durable write can put the audit row
        in the same transaction as the act it describes. An audit entry written
        outside that transaction is either a record of something that did not
        happen or a missing record of something that did, and both are worse
        than no log at all.
        """
        return AuditEvent(
            id=f"aud_{uuid.uuid4().hex[:24]}",
            actor_id=principal.actor_id,
            credential_id=principal.credential_id,
            principal_kind=principal.kind,
            operation=operation,
            outcome=outcome,
            subject_id=subject_id,
            detail=detail,
            recorded_at=recorded_at,
        )

    def append(self, event: AuditEvent) -> AuditEvent:
        """Add an already-constructed event to the in-memory view."""
        self._events.append(event)
        return event

    def record(
        self,
        principal: Principal,
        operation: Operation,
        outcome: AuditOutcome,
        recorded_at: datetime,
        subject_id: str | None = None,
        detail: str = "",
    ) -> AuditEvent:
        return self.append(
            self.build(principal, operation, outcome, recorded_at, subject_id, detail)
        )

    def events(self) -> tuple[AuditEvent, ...]:
        return tuple(self._events)

    def for_subject(self, subject_id: str) -> tuple[AuditEvent, ...]:
        return tuple(e for e in self._events if e.subject_id == subject_id)

    def for_actor(self, actor_id: PrincipalId) -> tuple[AuditEvent, ...]:
        return tuple(e for e in self._events if e.actor_id == actor_id)

    def denials(self) -> tuple[AuditEvent, ...]:
        """Every refused attempt. The first thing to read after an incident."""
        return tuple(e for e in self._events if e.outcome is AuditOutcome.DENIED)

    def extend(self, events: Sequence[AuditEvent]) -> None:
        """Load persisted events, e.g. when rebuilding from storage."""
        self._events.extend(events)

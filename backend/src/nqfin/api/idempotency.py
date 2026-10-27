"""Idempotency keys for write routes.

A feed adapter retries. A network times out after the server committed. Without
a key, the safe client behaviour — retry until you get an answer — creates a
duplicate claim every time, and a duplicate claim is not a harmless extra row:
it is a second lineage about the same event, which inflates the corroboration
count that the whole platform's credibility rests on.

Three outcomes, and the third is the one that matters:

* **New key.** Do the work, remember the answer.
* **Same key, same payload.** Return the remembered answer. The client's retry
  was correct and cost nothing.
* **Same key, different payload.** Refuse. This is a client bug — a key reused
  across two different requests — and guessing which one was meant would either
  drop a real claim or return the wrong identifiers for one.

The payload is compared by **digest, never stored**. A request body carries
statements about real people and, for a protected source, context that
identifies them; keeping the bytes so that a later retry can be compared would
put a second copy of that outside the graph, where none of the redaction rules
reach it.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any


class IdempotencyConflictError(Exception):
    """A key was reused for a different request."""


def fingerprint(payload: Any) -> str:
    """A stable digest of a request body.

    Canonical JSON with sorted keys, so a client that serialises its fields in a
    different order on retry is recognised as sending the same request rather
    than a conflicting one.
    """
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def key_digest(key: str) -> str:
    """What is stored and logged in place of the key itself.

    A client-chosen key can carry anything — an internal ticket reference, a
    subject's name — and both the audit log and the idempotency table are read
    by people investigating incidents rather than by the client that chose it.

    The **full** digest, not a prefix. This value is half of a uniqueness
    constraint: two distinct keys that collide would hand one client another
    client's stored response, and there is no reason to spend collision
    resistance on shortening a column that is already sized for it.
    """
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


@dataclass(frozen=True, slots=True)
class Replayed:
    """A stored outcome, and when it was first produced."""

    response: Any
    recorded_at: datetime


@dataclass
class IdempotencyStore:
    """In-memory record of completed writes, keyed by client-supplied key.

    Reference implementation, and its limits are deliberate rather than
    overlooked: it does not survive a restart, and it is not shared between
    processes. A retry that crosses either boundary falls through to a normal
    write and creates a duplicate. That is a property of running the reference
    store in memory, not of the contract — see
    ``docs/product/m6.2-structured-ingestion.md``.
    """

    _entries: dict[str, tuple[str, Replayed]] = field(default_factory=dict)

    def lookup(self, key: str, payload_fingerprint: str) -> Replayed | None:
        """The stored outcome for this key, or ``None`` if it is new.

        Raises:
            IdempotencyConflictError: if the key is known and the payload differs.
        """
        found = self._entries.get(key)
        if found is None:
            return None
        stored_fingerprint, replayed = found
        if stored_fingerprint != payload_fingerprint:
            raise IdempotencyConflictError(
                "this idempotency key was used for a different request; reusing one across "
                "two payloads would either drop a claim or return another claim's identifiers"
            )
        return replayed

    def remember(self, key: str, payload_fingerprint: str, response: Any, at: datetime) -> None:
        """Store the outcome, recorded only after the write succeeded.

        Remembering before the write would make a failed request permanently
        un-retryable: the client's correct response to a 500 is to retry, and it
        would get the stored failure forever.
        """
        self._entries[key] = (payload_fingerprint, Replayed(response=response, recorded_at=at))

    def __len__(self) -> int:
        return len(self._entries)


__all__ = [
    "IdempotencyConflictError",
    "IdempotencyStore",
    "Replayed",
    "fingerprint",
    "key_digest",
]

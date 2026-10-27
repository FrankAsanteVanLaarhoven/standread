"""Playback slots, counted from durable state rather than from the caller.

`RightsRequest` has carried an `active_device_count` since the rights engine
was written, and the production route never supplied it — so
`count >= max_concurrent_devices` evaluated `0 >= n` on every request the API
served, and both the device and seat limits were dead. A gate reading a request
field nobody populates is the same defect as a column no writer fills, and this
module exists so the counts have one authoritative source.

**A slot is a lease, not a flag.** It is active while it has not been revoked
and its lease has not expired. Nothing has to notice a client that crashes: its
lease simply stops counting. The alternative — a stored `active` boolean and a
reaper — has a window in which storage holds a slot no reader can see, and a
counter that drifts from the rows it claims to count.

**The clock is the application's, in one place.** Expiry is a predicate on
every count and renewal writes a new expiry; if those two read different clocks,
a slot can be renewed and expired at the same instant under skew. `now` is
threaded in rather than read here, for the same reason `as_of` is required
everywhere else in this system.

**Capacity is enforced by storage, not by a check.** :func:`reserve` does not
count free slots and then insert one: two tiles opening *different* fixtures
would both count one free, both insert, and a four-stream grant would play
five. The existing `uq_active_stream_sessions_live` index does not catch that —
it only refuses a second slot for the same tile. So every slot carries a
`slot_index` below the grant's capacity, unique among the grant's unrevoked
slots, and the last free index is contested at the database boundary where
exactly one writer can win. A limit that is checked rather than enforced is the
defect this file was written to close, in a new place.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import and_, func, insert, or_, select
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError
from sqlalchemy.sql.elements import ColumnElement

from nqfin.customers.models import GrantUsage
from nqfin.customers.tables import active_stream_sessions_table as slots

#: How many times :func:`reserve` will re-read the occupied indexes after losing
#: a race for one. Bounded rather than unbounded: under real contention the
#: honest answer is "somebody else took the last slot", and retrying forever to
#: avoid saying so is how a request hangs instead of failing.
_CONTENTION_ATTEMPTS = 3


@dataclass(frozen=True, slots=True)
class ReservedSlot:
    """A held slot, and which of the grant's indexes it holds."""

    id: str
    slot_index: int
    lease_expires_at: datetime
    renewed: bool
    """True when this extended a slot the caller already held for this tile,
    rather than taking a new one. A client that retries a start rather than a
    renewal must not consume a second slot — and must not be told it failed."""


def _live(now: datetime) -> ColumnElement[bool]:
    """The predicate that defines an active slot. One definition, one place."""
    return and_(slots.c.revoked_at.is_(None), slots.c.lease_expires_at > now)


def _grant(connection_id: str | None, licence_id: str | None) -> ColumnElement[bool]:
    if (connection_id is None) == (licence_id is None):
        raise ValueError("count against exactly one grant: a connection or a licence")
    return (
        slots.c.connection_id == connection_id
        if connection_id is not None
        else slots.c.licence_id == licence_id
    )


def _same_tile(device_id: str | None, content_id: str) -> ColumnElement[bool]:
    """The one slot a request would renew rather than add to.

    NULL-safe on `device_id`, because a slot with no device is a real slot and
    `device_id = NULL` would never match it — which would let a caller with no
    device identifier take a fresh slot on every request.
    """
    return and_(
        slots.c.device_id.is_not_distinct_from(device_id),
        slots.c.content_id == content_id,
    )


def concurrency_for(
    conn: Connection,
    *,
    customer_id: str,
    connection_id: str | None = None,
    licence_id: str | None = None,
    now: datetime,
    device_id: str | None = None,
    content_id: str | None = None,
) -> GrantUsage:
    """Slots in use against one grant, at one instant, from one request's view.

    Scoped to a single grant on purpose. Counting a customer's broadcaster
    entitlement and NQ-FIN's own licence together would let one grant's capacity
    be consumed by the other's viewers, which is not a limit either provider
    agreed to.

    The grant is named by *connection* rather than by provider-entitlement row.
    A refresh appends a new entitlement row with a new identifier, so counting
    per row would reset a member's usage to zero every time they refreshed a
    provider — a capacity limit anyone could double with a button the product
    puts in front of them.

    **The two numbers exclude different things, because they answer different
    questions, and one predicate for both is wrong in a way that reads as a
    licence problem.**

    `streams` omits the one slot this request would *renew* — the same device on
    the same content — so it answers "how many would still be held if this
    request took its own slot". Without that, a tile counts its own live stream
    against the capacity it is asking to occupy and refuses itself on its first
    re-render.

    `devices` omits the requesting device *entirely*, on every content. A second
    tile on a device that is already streaming adds no device, so counting it
    would refuse a member their second stream with `CONCURRENCY_LIMIT_REACHED`
    while three of four were free — and send them to disconnect a device that
    was never the constraint. With the device unnamed, nothing is excluded: a
    request that cannot say which device it is cannot claim another's seat.
    """
    base = and_(slots.c.customer_id == customer_id, _grant(connection_id, licence_id), _live(now))

    stream_where = base if content_id is None else and_(base, ~_same_tile(device_id, content_id))
    device_where = and_(
        base,
        slots.c.device_id.is_not(None),
        ~slots.c.device_id.is_not_distinct_from(device_id),
    )

    streams = conn.execute(select(func.count()).select_from(slots).where(stream_where)).scalar_one()
    devices = conn.execute(
        select(func.count(func.distinct(slots.c.device_id))).where(device_where)
    ).scalar_one()
    return GrantUsage(devices=int(devices), streams=int(streams))


def usage_for_grants(
    conn: Connection,
    *,
    customer_id: str,
    connection_ids: tuple[str, ...] = (),
    licence_ids: tuple[str, ...] = (),
    now: datetime,
    device_id: str | None = None,
    content_id: str | None = None,
) -> dict[str, GrantUsage]:
    """Usage for every named grant, keyed the way `RightsRequest.usage` is.

    Every key asked for is present in the result, holding zeros where nothing is
    held. That is what makes the missing-key case in :func:`~nqfin.customers.rights.decide`
    mean *the caller did not establish usage* rather than *the caller looked and
    found none* — two answers a single mapping could not otherwise distinguish,
    and the difference between refusing and permitting.
    """
    request = {"device_id": device_id, "content_id": content_id}
    usage = {
        connection_id: concurrency_for(
            conn, customer_id=customer_id, connection_id=connection_id, now=now, **request
        )
        for connection_id in connection_ids
    }
    usage.update(
        {
            licence_id: concurrency_for(
                conn, customer_id=customer_id, licence_id=licence_id, now=now, **request
            )
            for licence_id in licence_ids
        }
    )
    return usage


def active_slots(conn: Connection, *, customer_id: str, now: datetime) -> int:
    """Every live slot a customer holds, across all grants.

    For surfaces that report "7 of 10 streams active" to the member. The rights
    decision itself never uses this — it counts per grant, because capacity is
    granted per grant.
    """
    return int(
        conn.execute(
            select(func.count())
            .select_from(slots)
            .where(and_(slots.c.customer_id == customer_id, _live(now)))
        ).scalar_one()
    )


def live_slots(conn: Connection, *, customer_id: str, now: datetime) -> list[dict[str, Any]]:
    """The live slots themselves, oldest first.

    A member who reloads has to be able to reconcile the tiles on screen with
    the slots storage says they hold; without this they can only guess, and a
    guess that says a slot is free when it is not is how a grid opens a stream
    it has already paid for and cannot use.
    """
    rows = conn.execute(
        select(slots)
        .where(and_(slots.c.customer_id == customer_id, _live(now)))
        .order_by(slots.c.started_at, slots.c.id)
    ).all()
    return [dict(row._mapping) for row in rows]


def lapse_expired(conn: Connection, *, customer_id: str, now: datetime) -> int:
    """Stamp slots whose lease ran out, so their index can be taken again.

    **This is not a reaper, and no count depends on it.** Every reader here
    defines "live" as unrevoked *and* unexpired, so an expired slot has already
    stopped consuming capacity whether or not this has run. What it cannot stop
    on its own is holding its `slot_index`: the uniqueness that enforces
    capacity is a database index, and a database index cannot read a clock.

    So the stamp is written on the path that needs the index — a reservation —
    rather than by a background job, and a deployment that never runs one
    behaves identically.

    It records `revoked_at = lease_expires_at`, which is when the slot actually
    ended. A slot given back has `revoked_at < lease_expires_at`; a slot that
    lapsed has them equal. Stamping `now` instead would say a member released a
    stream at a moment they may have been offline for an hour.
    """
    result = conn.execute(
        slots.update()
        .where(
            and_(
                slots.c.customer_id == customer_id,
                slots.c.revoked_at.is_(None),
                slots.c.lease_expires_at <= now,
            )
        )
        .values(revoked_at=slots.c.lease_expires_at)
    )
    return int(result.rowcount)


def reserve(
    conn: Connection,
    *,
    slot_id: str,
    customer_id: str,
    connection_id: str | None = None,
    licence_id: str | None = None,
    provider_id: str | None = None,
    device_id: str | None,
    content_id: str,
    rights_decision_id: str,
    capacity: int,
    lease: timedelta,
    now: datetime,
) -> ReservedSlot | None:
    """Take a playback slot against one grant, or return `None` if it is full.

    Runs inside the caller's transaction, which is what makes the index scan and
    the insert one decision rather than two.

    `None` means *capacity reached*, and is a first-class answer: it is what a
    twenty-tile workspace on a four-stream licence must get for its fifth tile,
    and the tile degrades to score, timeline and intelligence rather than
    reporting a fault.
    """
    grant = _grant(connection_id, licence_id)
    if capacity <= 0:
        # A grant that permits no streams cannot be raced for one. Refusing here
        # rather than falling through keeps the zero case — multiview granted
        # with no stated capacity — from depending on the index arithmetic below.
        return None

    # Free any index a dead client is still holding, before looking for one.
    lapse_expired(conn, customer_id=customer_id, now=now)

    held = conn.execute(
        select(slots)
        .where(
            and_(
                slots.c.customer_id == customer_id,
                slots.c.revoked_at.is_(None),
                _same_tile(device_id, content_id),
            )
        )
        .limit(1)
    ).first()
    if held is not None:
        same_grant = (
            held.connection_id == connection_id
            if connection_id is not None
            else held.licence_id == licence_id
        )
        if same_grant:
            # A retried start, or a renewal. Extend the lease it already holds
            # rather than consuming a second slot for one tile — the failure
            # that exhausts a four-stream grant on a twenty-tile first render.
            conn.execute(
                slots.update()
                .where(slots.c.id == held.id)
                .values(lease_expires_at=now + lease, rights_decision_id=rights_decision_id)
            )
            return ReservedSlot(
                id=str(held.id),
                slot_index=int(held.slot_index),
                lease_expires_at=now + lease,
                renewed=True,
            )
        # The same tile, now authorised by a different grant — NQ-FIN acquired a
        # licence for something the member was watching through their own
        # broadcaster, say. The old slot is given back rather than silently
        # re-labelled, so which licence a stream was drawn on stays answerable.
        release(conn, customer_id=customer_id, slot_id=str(held.id), now=now)

    for _ in range(_CONTENTION_ATTEMPTS):
        occupied = {
            int(row.slot_index)
            for row in conn.execute(
                select(slots.c.slot_index).where(
                    and_(slots.c.customer_id == customer_id, grant, slots.c.revoked_at.is_(None))
                )
            ).all()
        }
        if len(occupied) >= capacity:
            # Bound the count, not only the index. The unique index guarantees
            # one live slot per index value; it cannot know what `capacity` is,
            # so after a rights holder lowers one, slots sitting at indexes at
            # or above the new limit are invisible to the scan below and the
            # grant could be pushed past its own ceiling. Playing streams are
            # left alone — ending them is not this function's decision — but no
            # new one is granted until the grant is back inside its licence.
            return None
        free = next((index for index in range(capacity) if index not in occupied), None)
        if free is None:
            return None
        try:
            # A savepoint, so losing the race for an index leaves the caller's
            # transaction usable. Without one, the failed INSERT would abort
            # everything the route had already done.
            with conn.begin_nested():
                conn.execute(
                    insert(slots),
                    {
                        "id": slot_id,
                        "customer_id": customer_id,
                        "connection_id": connection_id,
                        "licence_id": licence_id,
                        "provider_id": provider_id,
                        "device_id": device_id,
                        "content_id": content_id,
                        "slot_index": free,
                        "rights_decision_id": rights_decision_id,
                        "started_at": now,
                        "lease_expires_at": now + lease,
                        "revoked_at": None,
                    },
                )
        except IntegrityError:
            # Somebody else took this index between the scan and the insert.
            # Look again: either a lower one has since been freed, or the grant
            # is now full and the next pass says so.
            continue
        return ReservedSlot(
            id=slot_id, slot_index=free, lease_expires_at=now + lease, renewed=False
        )
    return None


def release(conn: Connection, *, customer_id: str, slot_id: str, now: datetime) -> bool:
    """Give a slot back. Returns whether this call was the one that did it.

    Scoped to the owner. A release that took only a slot identifier would let
    any signed-in member end any other member's stream, which is a denial of
    service written as a convenience — the identifier is the only thing a caller
    supplies and it is not a secret.

    A revocation stamp rather than a delete: how long a stream was held, and by
    which decision, is operational evidence — and the same reasoning that keeps
    a worked review item on the record.
    """
    result = conn.execute(
        slots.update()
        .where(
            and_(
                slots.c.id == slot_id,
                slots.c.customer_id == customer_id,
                slots.c.revoked_at.is_(None),
            )
        )
        .values(revoked_at=now)
    )
    return int(result.rowcount) == 1


def release_grant(
    conn: Connection,
    *,
    customer_id: str,
    connection_id: str | None = None,
    licence_id: str | None = None,
    now: datetime,
) -> int:
    """Give back every slot held against one grant. Returns how many.

    Called when a grant's identity is retired — a re-link or a disconnect
    supersedes a connection and mints a new one — and it is what keeps
    per-connection keying honest.

    Without it a relink is a way to double capacity. The old connection's slots
    stay live but are counted against an identifier nothing reads any more, the
    new connection starts at zero, and a one-stream broadcaster grant holds two
    live streams. Reproduced end to end before this existed.

    It also matters on disconnect for a different reason: `disconnect_provider`
    promises that every rights decision after it fails closed, and a live lease
    granted under authority the member has since withdrawn is that promise not
    being kept for as long as the lease runs.
    """
    result = conn.execute(
        slots.update()
        .where(
            and_(
                slots.c.customer_id == customer_id,
                _grant(connection_id, licence_id),
                slots.c.revoked_at.is_(None),
            )
        )
        .values(revoked_at=now)
    )
    return int(result.rowcount)


def expired_or_revoked(conn: Connection, *, customer_id: str, now: datetime) -> int:
    """Slots that are no longer active. Exposed so a test can prove a lease
    stops counting without anything having run to clean it up."""
    return int(
        conn.execute(
            select(func.count())
            .select_from(slots)
            .where(
                and_(
                    slots.c.customer_id == customer_id,
                    or_(slots.c.revoked_at.is_not(None), slots.c.lease_expires_at <= now),
                )
            )
        ).scalar_one()
    )


__all__ = [
    "ReservedSlot",
    "active_slots",
    "concurrency_for",
    "expired_or_revoked",
    "lapse_expired",
    "live_slots",
    "release",
    "release_grant",
    "reserve",
    "usage_for_grants",
]

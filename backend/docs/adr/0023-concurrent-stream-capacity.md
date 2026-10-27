# ADR-0023 — Concurrent-stream capacity is a licence term, and an absent one is not zero

**Status:** Accepted (M6.4-C) · **Date:** 2026-08-08 · **Extends:** ADR-0022

## Context

ADR-0022 named the gap before the grid that needs it was built:

> `ProviderEntitlement.multiview` is a **boolean**: it answers "may this member
> use multiview at all", not "how many tiles may play". A grid that asks
> `ViewingAction.MULTIVIEW` once per tile therefore receives the same answer
> twenty times, and every tile plays or none does.

Closing it exposed a second, worse problem in the same area. `RightsRequest`
carried `active_device_count: int = 0`; the production route never supplied it;
so `count >= max_concurrent_devices` and `count >= max_concurrent_seats`
evaluated `0 >= n` on every request the API had ever served. **Both limits were
dead** — not weak, not approximate, inert. That is the same shape as a column no
writer fills, and it is the third instance this repository has found.

## Decisions

**1. Capacity is a stated number, and its absence is refused rather than
inferred.** `max_concurrent_streams` is `int | None` on both grant types.
`stream_capacity()` is the only reader. `None` never means "unlimited".

**2. An absent number on a multiview grant means one stream, not zero.** This
supersedes the answer given when the value was implemented and nothing read it.

Zero is the wrong kind of cautious. A grant reading
`live_view=True, multiview=True, max_concurrent_streams=NULL` has plainly
licensed live viewing; answering zero denies it, so *setting the multiview flag
would remove a member's video* — a permission taking a capability away. That
fails safe without being right, and the failure is invisible because it looks
like a licence problem. One is the largest number consistent with what was
actually stated: multiview adds nothing it did not state, and every tile past
the first is refused with `STREAM_CAPACITY_REACHED`.

Capacity can never open a stream nobody licensed, whatever it returns — an
action still has to pass `grants()` and the tier check. **Capacity bounds how
many, never whether.** That is what makes one safe.

This decision makes the system *more willing to assert* than the implementation
it replaces, which is why it is recorded here rather than as a tuning change.

**3. Usage is per grant, required, and unknown is refused.**
`RightsRequest.usage` is a mapping from grant identifier to `GrantUsage`, with no
default. A grant missing from it is refused with `CONCURRENCY_NOT_ESTABLISHED`.

A single scalar could not be right: `decide` considers several grants in one
pass, and one number applied to all of them lets one rights holder's capacity be
consumed by another's viewers. Requiring the field is what stops the original
defect recurring — a caller that has not established usage can no longer express
that it has.

**4. Streams and devices exclude different things.** `streams` omits the slot
this request would renew, so a tile does not count its own stream against the
capacity it is asking to occupy. `devices` omits the requesting device entirely,
because a second tile on a device that is already streaming adds no device.
Using one predicate for both refused a member their second stream with
`CONCURRENCY_LIMIT_REACHED` while three of four were free.

**5. A request that opens a stream must name its device.** `device_id` is
nullable and a slot with no device is invisible to `count(distinct device_id)`,
so an omitted field reproduced `0 >= n` exactly. Refused with
`CONCURRENCY_NOT_ESTABLISHED`. Actions that open no stream are unaffected.

**6. Capacity is keyed on the grant identity that survives a refresh, and a
retired grant gives its slots back.** For a broadcaster link that identity is the
**connection**, never the provider-entitlement row: `append_entitlement` mints a
new row on every refresh, so keying on it would zero a member's usage each time
they pressed refresh. Correspondingly, superseding a connection — a re-link or a
disconnect — revokes its slots in the same transaction, or a re-link becomes a
way to double a limit and a disconnect leaves leases running on withdrawn
authority.

**7. Capacity is enforced by storage, not by a check.** Every slot carries a
`slot_index` below its grant's capacity, unique among that grant's unrevoked
slots. A read-then-write loses the race it exists to win: two tiles opening
*different* fixtures both count one stream free and both insert.
`uq_active_stream_sessions_live` does not catch that — it only refuses a second
slot for the same tile.

The index is over `coalesce(connection_id, licence_id)`. Indexing both columns
would treat every licence-held slot as distinct from every other, because
exactly one is NULL and NULLs do not compare equal in a unique index on
PostgreSQL — the constraint would permit the duplicates it exists to refuse.

Because an index cannot read a clock, the *count* is bounded too: a rights
holder lowering a capacity leaves slots above the new limit that a scan for a
free index below it cannot see. Playing streams are left alone; no new one is
granted until the grant is back inside its licence.

**8. A slot is a lease, and expiry is a predicate rather than a job.** A slot is
live while unrevoked and unexpired, so a crashed client stops holding capacity
with nothing having noticed. The one thing a lease cannot release on its own is
its `slot_index`, so a reservation stamps lapsed slots on its way past —
`revoked_at = lease_expires_at`, which is when the slot actually ended. A slot
given back has `revoked_at < lease_expires_at`. No count depends on the stamp
having run.

**9. No `NO_LICENSED_SOURCE`.** `NO_APPLICABLE_VIDEO_ENTITLEMENT` beside
`DecisionOutcome.FALLBACK` already carries that meaning, and a synonym would
split one vocabulary in two. A capacity refusal reports
`STREAM_CAPACITY_REACHED` and **never** `NO_APPLICABLE_VIDEO_ENTITLEMENT`
alongside it: the licence does cover the fixture and is merely full, and telling
a member otherwise is the false statement they would act on, by buying a second
subscription for a match they are already entitled to watch.

## Consequences

A workspace may hold twenty match contexts while the rights engine permits video
on four; the other sixteen degrade to score, timeline and intelligence with a
server-supplied reason. That is ADR-0022's product ceiling made true rather than
described — the tile count is a UI ceiling and never an entitlement.

`active_stream_sessions` gains a production writer and reader
(`POST /v1/rights/reserve`, `DELETE /v1/rights/reservations/{id}`,
`GET /v1/rights/reservations`), so it is `PRODUCTION_PROVEN` rather than
`IMPLEMENTED_NOT_REACHABLE`.

Existing rows carry `max_concurrent_streams = NULL`, deliberately: a backfilled
default would be a migration inventing a licence term. Under decision 2 those
grants permit one stream, so no member loses video they had — but a rights
holder who has licensed more must state the number before a grid can use it.

## Rejected

| Considered | Why not |
| --- | --- |
| `NULL` means unlimited | reading absence as permission is how a twenty-tile grid claims a licence nobody holds |
| `NULL` on a multiview grant means zero | denies the single stream the same grant licenses through `live_view`; a permission that removes a capability |
| Keep one `active_device_count` scalar and populate it | one number across several grants lets one rights holder's capacity be consumed by another's viewers |
| Key capacity on the provider-entitlement row | a refresh mints a new row, so any member could double their capacity with a button the product offers them |
| Key capacity on `(customer_id, provider_id)` | NQ-FIN never sees a broadcaster account identifier, so this silently merges two different accounts at one provider |
| Count free slots, then insert | loses the race for the last slot across different tiles, which is the case a grid actually produces |
| A row lock as a mutex instead of `slot_index` | correct only while every writer remembers to take it, and no test notices when one does not — the contract's "bind a policy to the output, never to the carrier" |
| A reaper for expired leases | a background job that, if it never runs, silently changes the answer; lapsing on the reservation path makes a deployment without one behave identically |
| Refuse a telestration overlay when streams are full | it draws on one of those very streams: prevents no breach, breaks the feature, restrictive rather than cautious |
| Return 403 for a capacity refusal | metadata-only is a first-class product state, not an error a client has to translate into a sentence of its own |

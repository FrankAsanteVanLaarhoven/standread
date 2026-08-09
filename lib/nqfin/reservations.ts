/**
 * `/v1/rights/reserve` and `/v1/rights/reservations` — taking and giving back slots.
 *
 * Reservation is atomic on the backend: decide, record and slot-insert share one
 * transaction (customers.py:1360) and capacity is enforced by a partial unique
 * index on `(customer_id, grant, slot_index)` (tables.py:531), not by a
 * read-then-check. So the correct client behaviour is to ask and handle the
 * answer — never to check capacity first and then reserve, which reintroduces
 * exactly the race the index exists to close.
 */
import { call, PREFIX } from "./server.ts"
import type { TransportDeps } from "./server.ts"
import type { RightsDecision, RightsRequest } from "./rights.ts"

/** `ReservationOut` — customers.py:1338. */
export interface ReservationOutcome {
  readonly reserved: boolean
  readonly slot_id: string | null
  /** True when this renewed an existing lease rather than taking a new slot. */
  readonly renewed: boolean
  readonly lease_expires_at: string | null
  /** The decision that authorised (or refused) this reservation. */
  readonly decision: RightsDecision
}

/** `ReservationRow` — customers.py:1417. */
export interface ReservationRow {
  readonly slot_id: string
  readonly content_id: string
  readonly device_id: string | null
  readonly provider_id: string | null
  readonly grant_id: string
  readonly started_at: string
  readonly lease_expires_at: string
  readonly rights_decision_id: string
}

/** `ReleaseOut` — customers.py:1444. Note `streams_in_use` here is across ALL
 *  grants, unlike the per-grant figure on a decision (customers.py:1464-1465). */
export interface ReleaseOutcome {
  readonly released: boolean
  readonly streams_in_use: number
}

/**
 * Take a playback slot.
 *
 * A refusal is a normal outcome, not an error: `reserved: false` arrives with
 * the decision that explains it, and the tile becomes intelligence-only rather
 * than disappearing.
 */
export function reserve(
  body: RightsRequest,
  csrf: string,
  deps: TransportDeps,
): Promise<ReservationOutcome> {
  return call<ReservationOutcome>(`${PREFIX}/rights/reserve`, { method: "POST", body, csrf }, deps)
}

/** The slots this member holds right now. */
export function list(deps: TransportDeps): Promise<ReservationRow[]> {
  return call<ReservationRow[]>(`${PREFIX}/rights/reservations`, {}, deps)
}

/**
 * Give a slot back so its capacity frees immediately rather than when the lease
 * lapses. Scoped to the owner server-side — a slot id travels through a client
 * and is not a secret.
 */
export function release(slotId: string, csrf: string, deps: TransportDeps): Promise<ReleaseOutcome> {
  return call<ReleaseOutcome>(
    `${PREFIX}/rights/reservations/${encodeURIComponent(slotId)}`,
    { method: "DELETE", csrf },
    deps,
  )
}

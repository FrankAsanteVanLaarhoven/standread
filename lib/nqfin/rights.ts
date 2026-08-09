/**
 * `/v1/rights/decide` — may this member watch this, and how much capacity is left.
 *
 * This is the authority. The frontend does not re-derive any part of it: not
 * the licence check, not the coverage check, not the capacity arithmetic. The
 * backend states why in `ReserveIn` (customers.py:488-496) — *"a reserve path
 * that consulted a different set of facts would be a second rights
 * implementation, which is the one thing `nqfin.customers.rights` exists to
 * prevent"* — and the same argument forbids a TypeScript copy over here.
 *
 * In particular: never compute `available = capacity - openTiles`. The numbers
 * come from stored leases (customers.py:480-482), and a client-side tally is
 * wrong the moment the member has a second device open.
 */
import { call, PREFIX } from "./server.ts"
import type { TransportDeps } from "./server.ts"

/** `ViewingAction` — models.py:139-145. */
export type ViewingAction =
  | "LIVE_VIEW"
  | "REPLAY"
  | "RECORD"
  | "EXPORT_CLIP"
  | "MULTIVIEW"
  | "TELESTRATION_OVERLAY"

/** `RightsIn` — customers.py. */
export interface RightsRequest {
  readonly fixture_id: string
  readonly competition_id: string
  /** ISO territory. The backend validates length, not membership. */
  readonly jurisdiction: string
  readonly requested_action: ViewingAction
  readonly device_id?: string
  readonly commercial_use?: boolean
  readonly content_id?: string
}

export type DecisionOutcome = "ALLOW" | "DENY" | "DEGRADE"

/** `RightsOut` — customers.py:457-485. */
export interface RightsDecision {
  readonly decision: DecisionOutcome
  readonly mode: string
  readonly provider: string | null
  readonly permissions: Readonly<Record<string, boolean>>
  /** Why. Order is the backend's. Never collapse these — see `errors.ts`. */
  readonly reason_codes: readonly string[]
  readonly expires_at: string | null
  readonly notes: readonly string[]
  /** Quotable identifier for the decision the member was actually given. */
  readonly decision_id: string
  readonly evaluated_at: string

  /* Capacity, per resolved grant. Both zero on every fallback — which is the
   * truth rather than a placeholder: no grant applied, so no capacity did. */
  readonly stream_capacity: number
  readonly streams_in_use: number
  readonly streams_available: number
}

export function decide(body: RightsRequest, deps: TransportDeps): Promise<RightsDecision> {
  // No CSRF: the audited contract lists no required header for this route
  // (worksheet §3, open item 1). Sending one would be harmless, but claiming
  // this route is CSRF-protected when it is not would be worse than the gap.
  return call<RightsDecision>(`${PREFIX}/rights/decide`, { method: "POST", body }, deps)
}

/**
 * True when the decision denies video for a reason more capacity would fix.
 *
 * The distinction matters at the tile: capacity is recoverable by closing
 * another stream, coverage is not recoverable at all.
 */
export function isCapacityRefusal(decision: RightsDecision): boolean {
  return decision.reason_codes.includes("STREAM_CAPACITY_REACHED")
}

/**
 * Capacity as reported, never as computed.
 *
 * Returned as-is precisely so no caller is tempted to recompute it. Note the
 * scope: these are per-grant figures (`rights.py:81`), so a wall aggregating
 * several broadcasters cannot sum them into one honest "N of M" — there is no
 * account-wide total at rest today (worksheet §3, open item 2).
 */
export function capacity(decision: RightsDecision): {
  capacity: number
  inUse: number
  available: number
  scope: "per-grant"
} {
  return {
    capacity: decision.stream_capacity,
    inUse: decision.streams_in_use,
    available: decision.streams_available,
    scope: "per-grant",
  }
}

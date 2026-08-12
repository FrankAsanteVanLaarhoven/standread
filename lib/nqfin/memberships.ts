/**
 * `/v1/memberships/*` and `/v1/entitlements`.
 *
 * Read this module alongside the capability register: `membership` is PARTIAL,
 * and the reason is load-bearing. `submitUpgradeRequest` does exactly what its
 * name says — it *submits a request*. It cannot grant a tier, because the
 * backend path behind it structurally cannot write a subscription
 * (customers.py:1699-1703) and `SUBMITTED` is the only status anything ever
 * writes (customers.py:1762). Tier assignment is an operator action
 * (`nqfin admin assign-tier`, admin/cli.py:75).
 *
 * A UI built on this must therefore say "requested", never "upgraded". The
 * frontend's current `updateTier` (app/actions/profile.ts:87) does grant, with
 * no payment and no approver, and replacing it with a request is a deliberate
 * loss of a capability that should never have existed.
 */
import { call, PREFIX } from "./server.ts"
import type { TransportDeps } from "./server.ts"
import type { MembershipTier } from "./customers.ts"

export interface PlanOut {
  readonly tier: MembershipTier
  readonly display_name: string
  readonly capabilities: readonly string[]
  /** The backend carries no prices by design (models.py:170-173). Pricing stays
   *  frontend-owned until an anonymous priced-plan endpoint exists. */
  readonly price?: never
}

/**
 * One membership the account has held. Mirrors `SubscriptionOut`
 * (`customers.py:1665`), built by `_subscription_out` at `:1720`.
 *
 * `capabilities` is resolved by the backend — `_subscription_out` calls
 * `capabilities_of(tier)` and ships the result. It is not a hint to be
 * recomputed here: a second tier→capability map in the client would be a second
 * opinion about what a tier means, and the two would diverge the first time one
 * is corrected. Read this list; do not derive one.
 *
 * `started_at` is nullable on the wire. The previous declaration typed it
 * non-null and added `ended_at`, which the backend has never sent — a field
 * that would read `undefined` on every real response.
 */
export interface SubscriptionOut {
  readonly tier: MembershipTier
  /** Server-resolved. Do not reconstruct from `tier`. */
  readonly capabilities: readonly string[]
  readonly started_at: string | null
  readonly expires_at: string | null
  /** The operator who assigned it, when one did. */
  readonly assigned_by: string | null
}

/**
 * `CurrentMembershipOut` — `customers.py:1675`.
 *
 * `history` is every tier the account has held, oldest first: a downgrade must
 * not erase what was true before it.
 */
export interface CurrentMembership {
  readonly current: SubscriptionOut
  readonly history: readonly SubscriptionOut[]
}

export interface AccessRequestOut {
  readonly request_id: string
  /** Only ever `SUBMITTED` today — see the module note. */
  readonly status: string
  readonly requested_tier: MembershipTier
  readonly submitted_at: string
}

export interface EntitlementOut {
  readonly grant_id: string
  readonly source: string
  readonly permissions: Readonly<Record<string, boolean>>
  readonly expires_at: string | null
}

/**
 * The plan catalogue.
 *
 * Requires a session (`CustomerDep`, customers.py:1643), so this cannot back an
 * anonymous pricing page. That is a backend gap, not a client one.
 */
export function plans(deps: TransportDeps): Promise<PlanOut[]> {
  return call<PlanOut[]>(`${PREFIX}/memberships/plans`, {}, deps)
}

export function current(deps: TransportDeps): Promise<CurrentMembership> {
  return call<CurrentMembership>(`${PREFIX}/memberships/current`, {}, deps)
}

export function requests(deps: TransportDeps): Promise<AccessRequestOut[]> {
  return call<AccessRequestOut[]>(`${PREFIX}/memberships/requests`, {}, deps)
}

/**
 * Ask for a different tier. Does not grant one.
 *
 * Requires a CSRF token: `customers.py:1915` calls `require_csrf(...)` before
 * submitting the request. An earlier note here said the contract did not
 * require one — that was stale, and the call was doing the right thing for the
 * wrong reason. A CSRF failure must surface as a failure; it must never fall
 * back to a local tier write.
 */
export function submitUpgradeRequest(
  body: { requested_tier: MembershipTier; note?: string },
  csrf: string,
  deps: TransportDeps,
): Promise<AccessRequestOut> {
  return call<AccessRequestOut>(`${PREFIX}/memberships/upgrade-requests`, { method: "POST", body, csrf }, deps)
}

/**
 * What licences this member holds.
 *
 * PARTIAL: the response drops every capacity field, so a wall header cannot be
 * built from this alone — capacity comes back on a rights decision instead.
 */
export function entitlements(deps: TransportDeps): Promise<EntitlementOut[]> {
  return call<EntitlementOut[]>(`${PREFIX}/entitlements`, {}, deps)
}

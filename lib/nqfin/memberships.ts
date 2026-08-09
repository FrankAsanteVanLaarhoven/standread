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

export interface SubscriptionOut {
  readonly tier: MembershipTier
  readonly started_at: string
  readonly ended_at: string | null
}

/** `CurrentMembership` — customers.py:1672. */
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
 * Takes a CSRF token even though the audited contract does not currently
 * require it on this route (worksheet §1, B4). Sending it is free and correct;
 * when the backend closes the gap this call already complies.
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

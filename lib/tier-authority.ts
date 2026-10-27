/**
 * Profile tier-change authority.
 * ------------------------------
 * Commercial entitlement is NQ-FIN's, not this app's. `membership_subscriptions`
 * is the authority, `nqfin admin assign-tier` is its only runtime writer, and
 * `/v1/memberships/upgrade-requests` lets a member *ask* — it grants nothing.
 * The profile row is a preference record: writing `pro` onto it must never be
 * what makes someone a Pro. Standread's gates do not read this row. They read
 * `standread_seat`, which the account page sets. That row is not
 * `membership_subscriptions`, and this function does not govern it.
 *
 * The rule lives here as a pure function rather than inline in the server action
 * so it can be proven by direct invocation. A server action is an HTTP endpoint
 * whether or not a button calls it, so removing the control from the UI is not a
 * fix — and a guard reachable only through an authenticated request is a guard
 * nobody tests.
 *
 * Dependency-free (only `import type`) so it is unit/mutation-testable with
 * `node --experimental-strip-types --test`.
 */
import type { Tier } from "@/lib/tiers"

/** Is this string one of the known tier ids? */
export function isTier(v: string): v is Tier {
  return v === "free" || v === "pro" || v === "enterprise"
}

/** Tiers a member may never grant themselves. */
export const PAID_TIERS: readonly Tier[] = ["pro", "enterprise"]

/**
 * Refuse any self-assigned tier that is not `free`.
 *
 * `free` is permitted, and only because billing does not exist yet: today it
 * carries no commercial meaning. Once paid subscriptions exist, choosing `free`
 * becomes a cancellation — a subscription operation — and it must move under the
 * same canonical authority as the upgrade. Revisit this exemption then; it is
 * contingent, not principled.
 *
 * Throws rather than returning a boolean so a caller cannot accidentally ignore
 * the verdict, and narrows to `"free"` so the permitted write is provable at the
 * type level.
 */
export function assertProfileTierChangeAllowed(tier: string): asserts tier is "free" {
  if (!isTier(tier)) throw new Error("Invalid tier")
  if (PAID_TIERS.includes(tier)) {
    throw new Error(
      "Paid tiers are granted by NQ-FIN membership authority, not by profile update. " +
        "Submit an upgrade request instead.",
    )
  }
}

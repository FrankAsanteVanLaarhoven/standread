/**
 * The plan Standread uses for capability gates.
 *
 * `profile.tier` is a preference. `changeTier` and `completeOnboarding` still
 * refuse to write `pro` or `enterprise` onto it. The account page and the
 * shell both read `standread_seat` instead. A missing or unrecognised row is
 * Supporter. Choosing a plan does not take a charge.
 */
import { isTier } from "./tier-authority.ts"
import type { Tier } from "./tiers.ts"

/** Map a stored seat to a plan. Anything else is Supporter. */
export function planFromSeat(stored: string | null | undefined): Tier {
  if (stored && isTier(stored)) return stored
  return "free"
}

/**
 * Mutation tests for the profile tier-change authority.
 * -----------------------------------------------------
 * These call `assertProfileTierChangeAllowed` directly rather than driving the
 * server action, so the refusal is proven without standing up a session, a
 * database, or an HTTP request. The point of the extraction is that this is
 * possible at all.
 *
 * The suite is mutation-sensitive by construction: delete the `PAID_TIERS`
 * branch and the pro/enterprise cases fail; delete the `isTier` branch and the
 * malformed-input cases fail; add a tier to `lib/tiers.ts` without deciding who
 * may grant it and the exhaustiveness case fails. Run with:
 *
 *   node --experimental-strip-types --test lib/tier-authority.test.ts
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import { PAID_TIERS, assertProfileTierChangeAllowed, isTier } from "./tier-authority.ts"
import { TIER_ORDER } from "./tiers.ts"

/** The refusal a member gets when they try to grant themselves a paid tier. */
const REFUSAL = /granted by NQ-FIN membership authority/

/* ---------- the permitted case ------------------------------------ */

test("free is permitted — it carries no commercial meaning yet", () => {
  assert.doesNotThrow(() => assertProfileTierChangeAllowed("free"))
})

/* ---------- the refusals ------------------------------------------ */

test("pro cannot be self-assigned", () => {
  assert.throws(() => assertProfileTierChangeAllowed("pro"), REFUSAL)
})

test("enterprise cannot be self-assigned", () => {
  assert.throws(() => assertProfileTierChangeAllowed("enterprise"), REFUSAL)
})

test("the refusal names the sanctioned route instead of just denying", () => {
  assert.throws(() => assertProfileTierChangeAllowed("pro"), /Submit an upgrade request/)
})

test("every paid tier is refused, not just the one we thought of", () => {
  for (const tier of PAID_TIERS) {
    assert.throws(() => assertProfileTierChangeAllowed(tier), REFUSAL, `${tier} was not refused`)
  }
})

/**
 * The decisive property: `free` is the ONLY self-assignable tier. A tier added
 * to `lib/tiers.ts` is refused whether it lands in `PAID_TIERS` (paid-tier
 * refusal) or is left out of `isTier` (invalid-tier refusal) — so this cannot
 * be satisfied by forgetting to classify it.
 */
test("free is the only tier a member may grant themselves", () => {
  for (const tier of TIER_ORDER) {
    if (tier === "free") continue
    assert.throws(() => assertProfileTierChangeAllowed(tier), Error, `${tier} was not refused`)
  }
})

/* ---------- malformed input --------------------------------------- */

test("an unknown tier id is refused as invalid", () => {
  assert.throws(() => assertProfileTierChangeAllowed("elite"), /Invalid tier/)
})

test("the tier check is exact — no case-folding, no trimming", () => {
  for (const forged of ["Free", "FREE", " free", "free "]) {
    assert.throws(() => assertProfileTierChangeAllowed(forged), /Invalid tier/, `${forged} was accepted`)
  }
})

test("an empty tier is refused", () => {
  assert.throws(() => assertProfileTierChangeAllowed(""), /Invalid tier/)
})

/* ---------- the coercion guard the profile reads still depend on --- */

/**
 * `isTier` moved here with the policy, but `getMyProfile` and
 * `completeOnboarding` still use it to coerce an unrecognised stored tier down
 * to `free` *without* throwing. That is a different job from the refusal above,
 * and this pins it so the extraction cannot quietly change onboarding.
 */
test("isTier accepts exactly the known tiers", () => {
  for (const tier of TIER_ORDER) {
    assert.equal(isTier(tier), true, `${tier} was rejected`)
  }
})

test("isTier rejects anything else, returning false rather than throwing", () => {
  for (const junk of ["", "elite", "Free", "admin", "null"]) {
    assert.equal(isTier(junk), false, `${junk} was accepted`)
  }
})

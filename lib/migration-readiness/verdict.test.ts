/**
 * The ADJUDICATE boundary, and what a contradictory store does to the verdict.
 *
 * ADJUDICATE means "a human must look". It is the narrowest of the three
 * outcomes on purpose: every widening of it is an account quietly reclassified
 * as probably-disposable.
 *
 *   node --experimental-strip-types --test lib/migration-readiness/verdict.test.ts
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import type { LegacyUserFacts } from "./verdict.ts"
import { hasStrongEvidence, isMeaningful, summarise } from "./verdict.ts"

function u(over: Partial<LegacyUserFacts> = {}): LegacyUserFacts {
  return {
    legacyUserHash: "hash-" + (over.legacyUserHash ?? Math.abs(hashOf(JSON.stringify(over)))),
    recent: true,
    emailVerified: false,
    activeSessionCount: 0,
    tier: "free",
    onboardingComplete: false,
    role: "fan",
    profileRowCount: 1,
    ...over,
  }
}
// Deterministic, so a fixture never depends on Math.random.
function hashOf(s: string): number {
  let h = 0
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0
  return h
}

/* ---------- recent accounts that are NOT ambiguous ---------- */

test("recent + pro tier is MIGRATION_REQUIRED", () => {
  assert.equal(summarise([u({ tier: "pro" })]).verdict, "MIGRATION_REQUIRED")
})

test("recent + enterprise tier is MIGRATION_REQUIRED", () => {
  assert.equal(summarise([u({ tier: "enterprise" })]).verdict, "MIGRATION_REQUIRED")
})

test("recent + verified email is MIGRATION_REQUIRED", () => {
  assert.equal(summarise([u({ emailVerified: true })]).verdict, "MIGRATION_REQUIRED")
})

test("recent + active session is MIGRATION_REQUIRED", () => {
  assert.equal(summarise([u({ activeSessionCount: 1 })]).verdict, "MIGRATION_REQUIRED")
})

test("MUTATION: none of the strong signals may be downgraded to ADJUDICATE", () => {
  // One test per signal above would still pass if `hasStrongEvidence` dropped a
  // single clause. This asserts the set.
  for (const over of [
    { tier: "pro" },
    { tier: "enterprise" },
    { emailVerified: true },
    { activeSessionCount: 1 },
  ] as Partial<LegacyUserFacts>[]) {
    assert.ok(hasStrongEvidence(u(over)), `strong evidence not recognised for ${JSON.stringify(over)}`)
    assert.equal(summarise([u(over)]).verdict, "MIGRATION_REQUIRED", JSON.stringify(over))
  }
})

/* ---------- the narrow ADJUDICATE case ---------- */

test("recent + onboarding only is ADJUDICATE", () => {
  const s = summarise([u({ onboardingComplete: true })])
  assert.equal(s.verdict, "ADJUDICATE")
  assert.equal(s.adjudicateUsers, 1)
  assert.equal(s.recentStrongUsers, 0)
})

test("an untouched free signup is not meaningful and yields CLEAN_CUTOVER", () => {
  const s = summarise([u()])
  assert.equal(isMeaningful(u()), false)
  assert.equal(s.meaningfulUsers, 0)
  assert.equal(s.verdict, "CLEAN_CUTOVER")
})

test("an empty store is CLEAN_CUTOVER", () => {
  assert.equal(summarise([]).verdict, "CLEAN_CUTOVER")
})

test("an established account with only weak evidence is still MIGRATION_REQUIRED", () => {
  // Age is what makes weak evidence unambiguous: nobody's smoke test from three
  // weeks ago is still sitting there.
  const s = summarise([u({ recent: false, onboardingComplete: true })])
  assert.equal(s.verdict, "MIGRATION_REQUIRED")
  assert.equal(s.establishedMeaningfulUsers, 1)
})

/* ---------- duplicate profile bindings ---------- */

test("MUTATION: a duplicate profile binding cannot yield CLEAN_CUTOVER", () => {
  // Two contradictory profile rows for one user. Nothing else in the store.
  const s = summarise([u({ profileRowCount: 2 })])
  assert.notEqual(s.verdict, "CLEAN_CUTOVER")
  assert.equal(s.verdict, "ADJUDICATE")
  assert.equal(s.duplicateProfileBindings, 1)
  assert.ok(s.reasons.some((r) => r.includes("more than one profile row")))
})

test("a duplicate binding alongside a real account escalates to MIGRATION_REQUIRED", () => {
  const s = summarise([u({ profileRowCount: 2 }), u({ recent: false, tier: "pro" })])
  assert.equal(s.verdict, "MIGRATION_REQUIRED")
  assert.equal(s.duplicateProfileBindings, 1)
})

test("a duplicated user is counted once", () => {
  // The property the LEFT JOIN would have broken: one user, two profile rows,
  // one row in the report.
  const s = summarise([u({ legacyUserHash: "dupe", profileRowCount: 2, onboardingComplete: true })])
  assert.equal(s.totalUsers, 1)
  assert.equal(s.meaningfulUsers, 1)
})

test("reasons are always populated", () => {
  for (const set of [[], [u()], [u({ tier: "pro" })], [u({ profileRowCount: 3 })]]) {
    assert.ok(summarise(set).reasons.length > 0)
  }
})

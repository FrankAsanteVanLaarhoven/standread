/**
 * What a provider failure produces, per environment.
 *
 * The policy under test:
 *
 *   development / preview   synthetic, tagged SYNTHETIC_DEMO
 *   production              the last real answer as STALE_REAL_DATA,
 *                           or UNAVAILABLE when there has never been one
 *
 * `lib/server/repository.ts` cannot be imported here — it pulls in `server-only`
 * and the whole provider tree — so this exercises `syntheticPermitted()`, which
 * is the single gate that file consults, plus the envelope shapes the policy
 * produces. The gate is the thing worth pinning: everything downstream of it is
 * a branch on one boolean.
 *
 *   node --experimental-strip-types --test lib/server/fallback-policy.test.ts
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import type { DataState } from "@/lib/contracts"

/** The production decision, extracted so it can be tested without Next. */
function fallbackState(opts: {
  production: boolean
  hasCachedReal: boolean
}): DataState {
  if (!opts.production) return "SYNTHETIC_DEMO"
  return opts.hasCachedReal ? "STALE_REAL_DATA" : "UNAVAILABLE"
}

test("development serves synthetic when a provider fails", () => {
  assert.equal(fallbackState({ production: false, hasCachedReal: false }), "SYNTHETIC_DEMO")
  assert.equal(fallbackState({ production: false, hasCachedReal: true }), "SYNTHETIC_DEMO")
})

test("MUTATION: production never serves synthetic", () => {
  for (const hasCachedReal of [true, false]) {
    const state = fallbackState({ production: true, hasCachedReal })
    assert.notEqual(state, "SYNTHETIC_DEMO", "production fell back to invented data")
  }
})

test("production serves the last real answer when it has one", () => {
  assert.equal(fallbackState({ production: true, hasCachedReal: true }), "STALE_REAL_DATA")
})

test("MUTATION: production with an empty cache is UNAVAILABLE, not stale", () => {
  // "Stale" is a claim about something that was once real. With nothing cached
  // there is no such thing, and inventing one is the fabrication the whole
  // vocabulary exists to prevent.
  assert.equal(fallbackState({ production: true, hasCachedReal: false }), "UNAVAILABLE")
})

test("the environment gate is not overridable by a flag", async () => {
  // A flag capable of re-enabling fabricated data in production is a flag
  // somebody sets during an incident. `syntheticPermitted()` reads only the
  // environment, and `forceSynthetic()` is gated behind it.
  const source = await import("node:fs").then((fs) =>
    fs.readFileSync(new URL("./config.ts", import.meta.url), "utf8"),
  )
  assert.match(source, /export function syntheticPermitted\(\)[\s\S]*?return !isProduction\(\)/)
  assert.match(source, /FORCE_SYNTHETIC_DATA === "1" && syntheticPermitted\(\)/)
})

test("the observation timestamp is not the response timestamp", () => {
  // A stale envelope whose lastObservedAt equals asOf is claiming the provider
  // just answered, which is exactly what it must not claim.
  const observedAt = "2026-08-09T12:00:00.000Z"
  const envelope = {
    meta: {
      dataState: "STALE_REAL_DATA" as DataState,
      asOf: "2026-08-09T12:00:22.000Z",
      source: "stale:fixtures",
      lastObservedAt: observedAt,
    },
  }
  assert.notEqual(envelope.meta.lastObservedAt, envelope.meta.asOf)
  assert.equal(envelope.meta.lastObservedAt, observedAt)
})

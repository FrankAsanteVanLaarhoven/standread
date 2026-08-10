/**
 * Mutation tests for STALE_REAL_DATA.
 *
 * The state exists so a provider outage can serve the last real answer instead
 * of an invented one. That is only safe while two things hold: a stale value
 * can never be manufactured from something that was never real, and it can
 * never be promoted back to live. Both are properties of the rank map and the
 * lineage constructor, and both are cheap to break by "tidying" either.
 *
 *   node --experimental-strip-types --test lib/contracts/stale.test.ts
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import type { FieldLineage, Provenance } from "@/lib/contracts"

import {
  DATASTATE_RANK,
  buildLineage,
  checkLineage,
  checkNonStrengthening,
  deriveMethodState,
  isRealOrigin,
} from "./invariants.ts"
import { exportBlockReasons, isFieldExportable } from "./export-policy.ts"

function prov(over: Partial<Provenance> = {}): Provenance {
  return {
    sourceId: "src-a",
    sourceName: "Source A",
    assertedAt: "2026-01-01T00:00:00.000Z",
    independentLineages: 1,
    protected: false,
    warnings: [],
    ...over,
  }
}

function field(over: Partial<FieldLineage> = {}): FieldLineage {
  return buildLineage({
    fieldId: "identity.name",
    label: "Name",
    valueDisplay: "Northbridge United",
    observability: "PROVIDER_REPORTED",
    confidence: "PARTIALLY_CORROBORATED",
    dataState: "REAL_DATA",
    family: "PUBLIC_RECORDS",
    method: "Read from provider record.",
    provenance: [prov()],
    ...over,
  })
}

/* ---------------- the ordering ---------------- */

test("stale sits between synthetic and live", () => {
  assert.ok(DATASTATE_RANK.SYNTHETIC_DEMO < DATASTATE_RANK.STALE_REAL_DATA)
  assert.ok(DATASTATE_RANK.STALE_REAL_DATA < DATASTATE_RANK.REAL_DATA)
})

test("real may weaken to stale — the provider stopped answering", () => {
  const before = field({ dataState: "REAL_DATA" })
  const after = field({ dataState: "STALE_REAL_DATA" })
  assert.deepEqual(checkNonStrengthening(before, after), [])
})

test("MUTATION: stale may not be promoted back to live", () => {
  const before = field({ dataState: "STALE_REAL_DATA" })
  const after = field({ dataState: "REAL_DATA" })
  const violations = checkNonStrengthening(before, after)
  assert.ok(
    violations.some((v) => v.code === "SYNTHETIC_TO_LIVE"),
    "a stale value was allowed to become live again",
  )
})

test("MUTATION: synthetic may not be aged into stale", () => {
  const before = field({
    dataState: "SYNTHETIC_DEMO",
    observability: "MODEL_INFERRED",
    confidence: "UNVERIFIABLE",
    provenance: [prov({ sourceId: "nqfin-model", independentLineages: 0 })],
  })
  const after = field({ dataState: "STALE_REAL_DATA" })

  const violations = checkNonStrengthening(before, after)
  assert.ok(
    violations.some((v) => v.code === "SYNTHETIC_TO_LIVE"),
    "invented data was relabelled as aged real data",
  )
})

/* ---------------- constructional rule ---------------- */

test("MUTATION: stale cannot be built from nothing", () => {
  // No real lineage: there is no observation this is stale *from*.
  const fabricated = field({
    dataState: "STALE_REAL_DATA",
    observability: "MODEL_INFERRED",
    confidence: "UNVERIFIABLE",
    provenance: [prov({ sourceId: "nqfin-model", independentLineages: 0 })],
  })

  const violations = checkLineage(fabricated)
  assert.ok(
    violations.some((v) => v.code === "STALE_WITHOUT_OBSERVATION"),
    "a stale value with no real source was accepted",
  )
})

test("MUTATION: a model guess does not become an aged observation", () => {
  const guess = field({
    dataState: "STALE_REAL_DATA",
    observability: "MODEL_INFERRED",
    provenance: [prov({ independentLineages: 1 })],
  })
  assert.ok(checkLineage(guess).some((v) => v.code === "MODEL_LABELLED_REAL"))
})

test("a stale value backed by a real observation is internally consistent", () => {
  assert.deepEqual(checkLineage(field({ dataState: "STALE_REAL_DATA" })), [])
})

/* ---------------- derived posture ---------------- */

test("a stale value was measured, not demonstrated", () => {
  assert.equal(deriveMethodState("STALE_REAL_DATA", "PROVIDER_REPORTED"), "MEASURED")
  assert.equal(deriveMethodState("SYNTHETIC_DEMO", "PROVIDER_REPORTED"), "DEMONSTRATION_ONLY")
  assert.ok(isRealOrigin("STALE_REAL_DATA"))
  assert.ok(!isRealOrigin("SYNTHETIC_DEMO"))
})

test("stale is not exportable — a report loses the badge and the timestamp", () => {
  const stale = field({ dataState: "STALE_REAL_DATA" })
  assert.equal(isFieldExportable(stale), false)
  assert.ok(exportBlockReasons(stale).some((r) => r.includes("STALE_REAL_DATA")))
  // ...while a live value still is, so the guard discriminates.
  assert.equal(isFieldExportable(field({ dataState: "REAL_DATA" })), true)
})

/**
 * Mutation tests for the epistemic invariants + export policy.
 * ------------------------------------------------------------
 * Each test starts from a VALID baseline, applies ONE mutation that should
 * break exactly one rule, and asserts the corresponding invariant catches it.
 * A passing suite proves the guards actually bite (not just that valid data
 * passes). Run with:
 *
 *   node --experimental-strip-types --test lib/contracts/invariants.test.ts
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import type { FieldLineage, MoneyEstimate, Provenance } from "@/lib/contracts"
import {
  checkContainerNonStrengthening,
  checkLineage,
  checkNonStrengthening,
  clampConfidence,
  independentLineageCount,
  maxSupportedConfidence,
  safeContainerPosture,
} from "./invariants.ts"
import {
  assertNoSyntheticInExport,
  isFieldExportable,
  redactFieldForExport,
  sanitizeMoneyForExport,
} from "./export-policy.ts"

/* ---------- factories --------------------------------------------- */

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

/** A valid REAL, provider-reported, single-lineage field. */
function realField(over: Partial<FieldLineage> = {}): FieldLineage {
  return {
    fieldId: "identity.name",
    label: "Name",
    valueDisplay: "Vale City",
    observability: "PROVIDER_REPORTED",
    confidence: "PARTIALLY_CORROBORATED",
    dataState: "REAL_DATA",
    family: "PUBLIC_RECORDS",
    method: "Read from provider record.",
    methodState: "MEASURED",
    commercialUse: "PERMITTED",
    redacted: false,
    provenance: [prov()],
    inputs: [],
    warnings: [],
    ...over,
  }
}

/** A valid SYNTHETIC, model-inferred field. */
function synthField(over: Partial<FieldLineage> = {}): FieldLineage {
  return {
    fieldId: "valuation.marketValue",
    label: "Market value",
    valueDisplay: "€82.0M",
    observability: "MODEL_INFERRED",
    confidence: "UNVERIFIABLE",
    dataState: "SYNTHETIC_DEMO",
    family: "EDITORIAL_OBSERVATIONS",
    method: "Heuristic estimate.",
    methodState: "DEMONSTRATION_ONLY",
    commercialUse: "PROHIBITED",
    redacted: false,
    provenance: [prov({ sourceId: "nqfin-model", independentLineages: 0 })],
    inputs: ["age", "position"],
    warnings: [],
    ...over,
  }
}

function money(over: Partial<MoneyEstimate> = {}): MoneyEstimate {
  return {
    amount: 82_000_000,
    currency: "EUR",
    display: "€82.0M",
    asOf: "2026-01-01",
    method: "Heuristic estimate.",
    observability: "MODEL_INFERRED",
    dataState: "SYNTHETIC_DEMO",
    ...over,
  }
}

const codes = (v: { code: string }[]) => v.map((x) => x.code)

/* ---------- checkLineage: valid baselines pass -------------------- */

test("valid real + synthetic baselines are internally consistent", () => {
  assert.deepEqual(checkLineage(realField()), [])
  assert.deepEqual(checkLineage(synthField()), [])
})

/* ---------- checkLineage: one mutation each ----------------------- */

test("CORROBORATED with a single lineage is caught", () => {
  const l = realField({ confidence: "CORROBORATED" }) // still 1 lineage
  assert.ok(codes(checkLineage(l)).includes("CONFIDENCE_EXCEEDS_LINEAGE"))
})

test("observed tier with no verifiable source is caught", () => {
  const l = realField({ provenance: [prov({ independentLineages: 0 })] })
  assert.ok(codes(checkLineage(l)).includes("OBSERVED_WITHOUT_SOURCE"))
})

test("model-inferred value labelled REAL_DATA is caught", () => {
  const l = synthField({ dataState: "REAL_DATA" })
  assert.ok(codes(checkLineage(l)).includes("MODEL_LABELLED_REAL"))
})

test("synthetic value not marked demonstration-only is caught", () => {
  const l = synthField({ methodState: "MEASURED" })
  assert.ok(codes(checkLineage(l)).includes("SYNTHETIC_NOT_DEMO"))
})

test("synthetic value marked commercially usable is caught", () => {
  const l = synthField({ commercialUse: "PERMITTED" })
  assert.ok(codes(checkLineage(l)).includes("SYNTHETIC_COMMERCIAL"))
})

/* ---------- checkNonStrengthening: one mutation each -------------- */

test("weakening (or holding) never violates non-strengthening", () => {
  const prev = realField({ observability: "PROVIDER_REPORTED", confidence: "PARTIALLY_CORROBORATED" })
  const next = realField({ observability: "DERIVED", confidence: "UNVERIFIABLE", dataState: "SYNTHETIC_DEMO", methodState: "DEMONSTRATION_ONLY", commercialUse: "PROHIBITED", provenance: [prov({ independentLineages: 0 })] })
  assert.deepEqual(checkNonStrengthening(prev, next), [])
})

test("derived → observed is caught", () => {
  const prev = synthField({ observability: "DERIVED" })
  const next = synthField({ observability: "PROVIDER_REPORTED" })
  assert.ok(codes(checkNonStrengthening(prev, next)).includes("DERIVED_TO_OBSERVED"))
})

test("observability strengthened within a tier is caught", () => {
  const prev = realField({ observability: "PROVIDER_REPORTED" })
  const next = realField({ observability: "OFFICIAL_RECORD" })
  assert.ok(codes(checkNonStrengthening(prev, next)).includes("OBSERVABILITY_STRENGTHENED"))
})

test("single lineage → corroborated is caught", () => {
  const prev = realField({ confidence: "PARTIALLY_CORROBORATED" })
  const next = realField({ confidence: "CORROBORATED" }) // still 1 lineage
  assert.ok(codes(checkNonStrengthening(prev, next)).includes("SINGLE_TO_CORROBORATED"))
})

test("synthetic → live is caught", () => {
  const prev = synthField({ dataState: "SYNTHETIC_DEMO" })
  const next = synthField({ dataState: "REAL_DATA" })
  assert.ok(codes(checkNonStrengthening(prev, next)).includes("SYNTHETIC_TO_LIVE"))
})

test("protected source → identifiable is caught", () => {
  const prev = realField({ provenance: [prov({ protected: true })] })
  const next = realField({ provenance: [prov({ protected: false })] })
  assert.ok(codes(checkNonStrengthening(prev, next)).includes("PROTECTED_TO_IDENTIFIABLE"))
})

test("redacted → unredacted is caught", () => {
  const prev = realField({ redacted: true })
  const next = realField({ redacted: false })
  assert.ok(codes(checkNonStrengthening(prev, next)).includes("REDACTED_TO_UNREDACTED"))
})

/* ---------- container non-strengthening --------------------------- */

test("safe container posture is weakest-wins over its fields", () => {
  // A match with a REAL scoreline but an UNAVAILABLE goal minute and a
  // SYNTHETIC stat: the container may advertise no more than the weakest.
  const fields = [
    realField({ fieldId: "score.line", observability: "PROVIDER_REPORTED", dataState: "REAL_DATA" }),
    realField({
      fieldId: "pulse.g.minute",
      observability: "UNAVAILABLE",
      dataState: "UNAVAILABLE",
      confidence: "UNVERIFIABLE",
      provenance: [],
    }),
    synthField({ fieldId: "stats.shots" }),
  ]
  const posture = safeContainerPosture(fields)
  assert.equal(posture.observability, "UNAVAILABLE") // weakest observability
  assert.equal(posture.dataState, "UNAVAILABLE") // weakest data state
})

test("a container advertising the safe posture never strengthens a field", () => {
  const fields = [
    realField({ fieldId: "score.line", observability: "PROVIDER_REPORTED", dataState: "REAL_DATA" }),
    realField({ fieldId: "pulse.g.minute", observability: "UNAVAILABLE", dataState: "UNAVAILABLE", provenance: [] }),
  ]
  const posture = safeContainerPosture(fields)
  assert.deepEqual(checkContainerNonStrengthening({ label: "match", ...posture }, fields), [])
})

test("a live match strengthening an unavailable minute is caught", () => {
  // The exact defect the invariant freezes: a "live"/observed container state
  // applied over a field whose own state is UNAVAILABLE.
  const minute = realField({
    fieldId: "pulse.g.minute",
    observability: "UNAVAILABLE",
    dataState: "UNAVAILABLE",
    confidence: "UNVERIFIABLE",
    provenance: [],
  })
  const container = { label: "live match", observability: "DIRECTLY_OBSERVED" as const, dataState: "REAL_DATA" as const }
  const v = codes(checkContainerNonStrengthening(container, [minute]))
  assert.ok(v.includes("CONTAINER_STRENGTHENS_OBSERVABILITY"))
  assert.ok(v.includes("CONTAINER_STRENGTHENS_DATASTATE"))
})

test("a container must not lift a model estimate to the scoreline's source status", () => {
  // model-derived win probability must never inherit PROVIDER_REPORTED.
  const winprob = synthField({ fieldId: "winprob.line", observability: "DERIVED", dataState: "SYNTHETIC_DEMO" })
  const container = { label: "match", observability: "PROVIDER_REPORTED" as const, dataState: "REAL_DATA" as const }
  const v = codes(checkContainerNonStrengthening(container, [winprob]))
  assert.ok(v.includes("CONTAINER_STRENGTHENS_OBSERVABILITY"))
  assert.ok(v.includes("CONTAINER_STRENGTHENS_DATASTATE"))
})

/* ---------- lineage-count helpers --------------------------------- */

test("independent lineage count sums only real lineages", () => {
  assert.equal(independentLineageCount([prov(), prov({ sourceId: "b" })]), 2)
  assert.equal(independentLineageCount([prov({ independentLineages: 0 })]), 0)
})

test("clampConfidence caps single-lineage assertions at partially corroborated", () => {
  assert.equal(clampConfidence("OFFICIALLY_CONFIRMED", [prov()]), "PARTIALLY_CORROBORATED")
  assert.equal(clampConfidence("CORROBORATED", [prov(), prov({ sourceId: "b" })]), "CORROBORATED")
  assert.equal(maxSupportedConfidence([prov()]), "PARTIALLY_CORROBORATED")
})

/* ---------- export policy ----------------------------------------- */

test("real permitted field is exportable; synthetic is not", () => {
  assert.equal(isFieldExportable(realField()), true)
  assert.equal(isFieldExportable(synthField()), false)
})

test("assertNoSyntheticInExport throws on a synthetic field, passes on real", () => {
  assert.doesNotThrow(() => assertNoSyntheticInExport([realField()]))
  assert.throws(() => assertNoSyntheticInExport([realField(), synthField()]), /Export blocked/)
})

test("redactFieldForExport wipes a blocked value's display", () => {
  const red = redactFieldForExport(synthField())
  assert.ok(red.redacted)
  assert.notEqual(red.valueDisplay, "€82.0M")
  // A real field passes through untouched.
  assert.equal(redactFieldForExport(realField()).valueDisplay, "Vale City")
})

test("sanitizeMoneyForExport zeroes a synthetic estimate", () => {
  const s = sanitizeMoneyForExport(money())
  assert.equal(s.amount, 0)
  assert.notEqual(s.display, "€82.0M")
  const real = money({ dataState: "REAL_DATA" })
  assert.equal(sanitizeMoneyForExport(real).amount, 82_000_000)
})

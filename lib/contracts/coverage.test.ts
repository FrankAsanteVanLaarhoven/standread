import assert from "node:assert/strict"
import { test } from "node:test"
import type { FieldLineage } from "./index.ts"
import { computeCoverage, facetOf } from "./coverage.ts"

function lin(fieldId: string, over: Partial<FieldLineage> = {}): FieldLineage {
  return {
    fieldId,
    label: fieldId,
    valueDisplay: "x",
    observability: "PROVIDER_REPORTED",
    confidence: "PARTIALLY_CORROBORATED",
    dataState: "REAL_DATA",
    family: "PUBLIC_RECORDS",
    method: "m",
    provenance: [
      { sourceId: "s", sourceName: "S", assertedAt: "2026-01-01", independentLineages: 1, warnings: [] },
    ],
    inputs: [],
    warnings: [],
    ...over,
  }
}

test("facetOf takes the segment before the first dot", () => {
  assert.equal(facetOf("valuation.clubValue"), "valuation")
  assert.equal(facetOf("identity"), "identity")
})

test("coverage groups fields by facet", () => {
  const rows = computeCoverage({
    "valuation.clubValue": lin("valuation.clubValue"),
    "valuation.squadValue": lin("valuation.squadValue"),
    "identity.name": lin("identity.name"),
  })
  assert.equal(rows.length, 2)
  const val = rows.find((r) => r.facet === "valuation")!
  assert.equal(val.fields, 2)
})

test("coverage reports the WEAKEST confidence and observability in a facet", () => {
  const rows = computeCoverage({
    "valuation.a": lin("valuation.a", { confidence: "CORROBORATED", observability: "OFFICIAL_RECORD" }),
    "valuation.b": lin("valuation.b", { confidence: "UNVERIFIABLE", observability: "MODEL_INFERRED" }),
  })
  const val = rows.find((r) => r.facet === "valuation")!
  // Weakest wins — a facet is only as strong as its least-supported field.
  assert.equal(val.coverageState, "UNVERIFIABLE")
  assert.equal(val.observability, "MODEL_INFERRED")
})

test("coverage counts fields backed by at least one real (verifiable) lineage", () => {
  const modelProv = [
    { sourceId: "m", sourceName: "model", assertedAt: "2026-01-01", independentLineages: 0, warnings: [] },
  ]
  const rows = computeCoverage({
    // Real provider lineage → verifiable.
    "perf.a": lin("perf.a", { observability: "PROVIDER_REPORTED" }),
    // Model-only lineages (independentLineages: 0) → not verifiable.
    "perf.b": lin("perf.b", { observability: "MODEL_INFERRED", dataState: "SYNTHETIC_DEMO", provenance: modelProv }),
    "perf.c": lin("perf.c", { observability: "DERIVED", dataState: "SYNTHETIC_DEMO", provenance: modelProv }),
  })
  const perf = rows.find((r) => r.facet === "perf")!
  assert.equal(perf.fields, 3)
  assert.equal(perf.verifiableFields, 1) // only perf.a has a real source lineage
})

test("coverage rows are ordered strongest facet first", () => {
  const rows = computeCoverage({
    "weak.a": lin("weak.a", { confidence: "UNVERIFIABLE", observability: "MODEL_INFERRED" }),
    "strong.a": lin("strong.a", { confidence: "CORROBORATED", observability: "OFFICIAL_RECORD" }),
  })
  assert.equal(rows[0].facet, "strong")
  assert.equal(rows[1].facet, "weak")
})

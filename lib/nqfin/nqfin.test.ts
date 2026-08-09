/**
 * Mutation tests for the NQ-FIN transport seam.
 * ---------------------------------------------
 * Same discipline as `lib/contracts/invariants.test.ts`: each test starts from
 * a VALID baseline, applies ONE mutation that SHOULD be caught, and asserts the
 * guard bites. A suite that only proves valid input passes proves nothing.
 *
 * The five mutations required of INT-1:
 *   remove synthetic flag      → fail
 *   promote single lineage     → fail
 *   unredact protected source  → fail
 *   collapse rights errors     → fail
 *   invent missing endpoint    → fail
 *
 *   node --experimental-strip-types --test lib/nqfin/nqfin.test.ts
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import type { FieldLineage, Provenance } from "@/lib/contracts"

import { admitLineage, lineageFromBackend } from "./lineage.ts"
import { CAPABILITIES, CapabilityUnavailableError, capabilitiesInState, requireAvailable } from "./capabilities.ts"
import { NqFinApiError, RIGHTS_REFUSAL_CODES, describeFailure, isRightsRefusal } from "./errors.ts"
import { call } from "./server.ts"
import type { TransportDeps } from "./server.ts"
import { loadConfig } from "./config.ts"

/* ---------- factories ---------------------------------------------- */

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

function realField(over: Partial<FieldLineage> = {}): FieldLineage {
  return {
    fieldId: "identity.name",
    label: "Name",
    valueDisplay: "Northbridge United",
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

function synthField(over: Partial<FieldLineage> = {}): FieldLineage {
  return {
    fieldId: "valuation.marketValue",
    label: "Market value",
    valueDisplay: "€82.0M",
    observability: "MODEL_INFERRED",
    confidence: "UNVERIFIABLE",
    dataState: "SYNTHETIC_DEMO",
    family: "EDITORIAL_OBSERVATIONS",
    method: "Seeded model stand-in.",
    methodState: "DEMONSTRATION_ONLY",
    commercialUse: "PROHIBITED",
    redacted: false,
    provenance: [prov({ sourceId: "nqfin-model", independentLineages: 0 })],
    inputs: [],
    warnings: [],
    ...over,
  }
}

function deps(fetchImpl: typeof fetch): TransportDeps {
  return {
    config: { apiBaseUrl: "https://api.test.invalid" },
    fetchImpl,
    cookieHeader: async () => "nqfin_session=abc",
  }
}

/* ================================================================== */
/* MUTATION 1 — remove synthetic flag                                  */
/* ================================================================== */

test("MUTATION: a synthetic value cannot become REAL_DATA because transport changed", () => {
  const previous = synthField()
  // The mutation: the same field arrives from the backend claiming to be real.
  const incoming = synthField({ dataState: "REAL_DATA", observability: "PROVIDER_REPORTED" })

  const result = admitLineage(incoming, previous)

  assert.equal(result.lineage.dataState, "SYNTHETIC_DEMO", "transport strengthened a synthetic value to real")
  assert.equal(result.weakened, true)
  assert.ok(
    result.refused.some((v) => v.code === "SYNTHETIC_TO_LIVE"),
    "the strengthening attempt was not recorded",
  )
  // And the derived posture follows the weakened state, not the incoming claim.
  assert.equal(result.lineage.methodState, "DEMONSTRATION_ONLY")
  assert.equal(result.lineage.commercialUse, "PROHIBITED")
})

test("a value the backend cannot source is not made real by arriving over HTTP", () => {
  const lineage = lineageFromBackend({
    fieldId: "valuation.marketValue",
    label: "Market value",
    valueDisplay: "€82.0M",
    family: "EDITORIAL_OBSERVATIONS",
    method: "Backend returned a figure with no supporting source.",
    provenance: [], // the mutation: no evidence at all
  })

  assert.equal(lineage.dataState, "UNAVAILABLE")
  assert.equal(lineage.observability, "MODEL_INFERRED")
  assert.equal(lineage.confidence, "UNVERIFIABLE")
})

/* ================================================================== */
/* MUTATION 2 — promote single lineage                                 */
/* ================================================================== */

test("MUTATION: one independent lineage cannot be admitted as CORROBORATED", () => {
  const incoming = realField({ confidence: "CORROBORATED", provenance: [prov()] })

  const result = admitLineage(incoming)

  assert.equal(result.lineage.confidence, "PARTIALLY_CORROBORATED", "single lineage was promoted to corroborated")
  assert.equal(result.weakened, true)
})

test("MUTATION: confidence cannot be strengthened against a prior claim", () => {
  const previous = realField({ confidence: "PARTIALLY_CORROBORATED" })
  const incoming = realField({
    confidence: "OFFICIALLY_CONFIRMED",
    provenance: [prov(), prov({ sourceId: "src-b" })], // two lineages: internally valid
  })

  const result = admitLineage(incoming, previous)

  // Internally the incoming claim was legitimate. Relative to what the UI already
  // held it is still a strengthening, and transport is not allowed to do that.
  assert.equal(result.lineage.confidence, "PARTIALLY_CORROBORATED")
})

test("two genuinely independent lineages still support corroboration", () => {
  const incoming = realField({
    confidence: "CORROBORATED",
    provenance: [prov(), prov({ sourceId: "src-b" })],
  })

  // No previous claim to strengthen — the guard must not fire on valid evidence,
  // or it would be refusing everything rather than refusing the wrong thing.
  assert.equal(admitLineage(incoming).lineage.confidence, "CORROBORATED")
})

/* ================================================================== */
/* MUTATION 3 — unredact protected source                              */
/* ================================================================== */

test("MUTATION: a protected source cannot be made identifiable by a later fetch", () => {
  const previous = realField({ provenance: [prov({ sourceId: "src-x", protected: true })] })
  // The mutation: the backend returned the same source without its protection.
  const incoming = realField({ provenance: [prov({ sourceId: "src-x", protected: false })] })

  const result = admitLineage(incoming, previous)

  const source = result.lineage.provenance.find((p) => p.sourceId === "src-x")
  assert.ok(source, "the source vanished")
  assert.equal(source.protected, true, "a protected source was unprotected by transport")
})

test("MUTATION: a redacted field cannot be un-redacted by transport", () => {
  const previous = realField({ redacted: true })
  const incoming = realField({ redacted: false })

  assert.equal(admitLineage(incoming, previous).lineage.redacted, true)
})

test("observability cannot be strengthened from derived to observed", () => {
  const previous = realField({ observability: "DERIVED" })
  const incoming = realField({ observability: "OFFICIAL_RECORD" })

  const result = admitLineage(incoming, previous)

  assert.equal(result.lineage.observability, "DERIVED")
  assert.ok(result.refused.some((v) => v.code === "DERIVED_TO_OBSERVED"))
})

/* ================================================================== */
/* MUTATION 4 — collapse rights errors                                 */
/* ================================================================== */

test("MUTATION: rights refusals must not collapse to one message", () => {
  const rendered = RIGHTS_REFUSAL_CODES.map((code) =>
    describeFailure(new NqFinApiError(code, 403, "refused")),
  )

  const messages = new Set(rendered.map((r) => r.message))
  assert.equal(
    messages.size,
    RIGHTS_REFUSAL_CODES.length,
    "two rights refusals share a sentence — the Live Wall cannot distinguish them",
  )
  for (const r of rendered) {
    assert.equal(r.kind, "RIGHTS")
    assert.notEqual(r.message, "That request could not be completed.")
  }
})

test("MUTATION: capacity and coverage refusals lead to different remedies", () => {
  const capacity = describeFailure(new NqFinApiError("STREAM_CAPACITY_REACHED", 403, "x"))
  const coverage = describeFailure(new NqFinApiError("COMPETITION_NOT_COVERED", 403, "x"))

  // Capacity is recoverable by the member; coverage never is. Collapsing these
  // would tell somebody to close a stream that will not help.
  assert.equal(capacity.remedy, "release-slot")
  assert.equal(coverage.remedy, null)
})

test("an unrecognised refusal keeps its own identity", () => {
  const described = describeFailure(new NqFinApiError("SOME_NEW_BACKEND_CODE", 403, "x"))

  assert.equal(described.code, "SOME_NEW_BACKEND_CODE")
  assert.match(described.message, /SOME_NEW_BACKEND_CODE/)
  assert.equal(described.kind, "UNKNOWN")
})

test("every declared rights refusal is recognised as one", () => {
  for (const code of RIGHTS_REFUSAL_CODES) assert.ok(isRightsRefusal(code), `${code} not recognised`)
  assert.equal(isRightsRefusal("INVALID_CREDENTIALS"), false)
})

/* ================================================================== */
/* MUTATION 5 — invent missing endpoint                                */
/* ================================================================== */

test("MUTATION: an UNAVAILABLE capability throws rather than returning data", () => {
  for (const name of capabilitiesInState("UNAVAILABLE")) {
    assert.throws(
      () => requireAvailable(name),
      CapabilityUnavailableError,
      `${name} did not refuse — a stub here would enter the UI as a real answer`,
    )
  }
})

test("the domains with no backend are all declared UNAVAILABLE", () => {
  // If a future edit quietly flips one of these to AVAILABLE without a route
  // existing, this fails — which is the point.
  for (const name of [
    "decisions",
    "tactical_tracking",
    "investigations",
    "workspace_persistence",
    "evidence_time_machine",
    "media_playback",
  ] as const) {
    assert.equal(CAPABILITIES[name].state, "UNAVAILABLE", `${name} claims a backend it does not have`)
  }
})

test("every capability record explains itself", () => {
  for (const [name, record] of Object.entries(CAPABILITIES)) {
    assert.ok(record.evidence.length > 0, `${name} has no evidence citation`)
    if (record.state !== "AVAILABLE") {
      assert.ok(record.limitation.length > 0, `${name} is ${record.state} but does not say why`)
    }
  }
})

/* ================================================================== */
/* Transport                                                           */
/* ================================================================== */

test("a backend reason code survives the transport intact", async () => {
  const fake: typeof fetch = async () =>
    new Response(JSON.stringify({ detail: { code: "STREAM_CAPACITY_REACHED", grant: "g-1" } }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    })

  await assert.rejects(
    () => call("/v1/rights/reserve", { method: "POST" }, deps(fake)),
    (error: unknown) => {
      assert.ok(error instanceof NqFinApiError)
      assert.equal(error.code, "STREAM_CAPACITY_REACHED")
      assert.equal(error.status, 403)
      assert.equal(error.field("grant"), "g-1")
      return true
    },
  )
})

test("an unreachable backend is distinguishable from a refusal", async () => {
  const fake: typeof fetch = async () => {
    throw new TypeError("connect ECONNREFUSED")
  }

  await assert.rejects(
    () => call("/v1/customers/me", {}, deps(fake)),
    (error: unknown) => {
      assert.ok(error instanceof NqFinApiError)
      assert.equal(error.code, "UPSTREAM_UNREACHABLE")
      assert.equal(error.status, 503)
      return true
    },
  )
})

test("the session cookie and CSRF header are relayed", async () => {
  let seen: Record<string, string> = {}
  const fake: typeof fetch = async (_url, init) => {
    seen = (init?.headers ?? {}) as Record<string, string>
    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  }

  await call("/v1/rights/reserve", { method: "POST", body: {}, csrf: "tok-1" }, deps(fake))

  assert.equal(seen.Cookie, "nqfin_session=abc")
  assert.equal(seen["X-NQFIN-CSRF"], "tok-1")
})

test("configuration fails closed rather than guessing an origin", () => {
  assert.throws(() => loadConfig({}), /NQFIN_API_BASE_URL is not set/)
  assert.throws(() => loadConfig({ NQFIN_API_BASE_URL: "not-a-url" }), /not a valid absolute URL/)
  assert.equal(loadConfig({ NQFIN_API_BASE_URL: "https://api.example.com/" }).apiBaseUrl, "https://api.example.com")
})

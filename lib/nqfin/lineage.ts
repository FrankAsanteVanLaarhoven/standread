/**
 * The epistemic seam.
 * -------------------
 * Everything NQ-FIN returns passes through here before the UI can render it,
 * and the rule in one line is:
 *
 *   Transport may WEAKEN certainty when backend evidence is incomplete.
 *   Transport may NEVER strengthen it.
 *
 * That direction matters because switching a surface from the synthetic
 * repository to a real endpoint is exactly the moment a value can silently gain
 * authority it never earned. A hash-seeded valuation
 * (`lib/server/providers/entities/valuation.ts:29`) must not become REAL_DATA
 * because the transport changed; a single provider record must not become
 * CORROBORATED because it now arrives over HTTP; a redacted source must not
 * become identifiable because a different layer fetched it.
 *
 * The rules themselves are NOT re-implemented here. `lib/contracts/invariants.ts`
 * already encodes them, is already mutation-tested, and is already used by every
 * facet builder — a second copy in the transport layer would be a second
 * authority that could drift. This module composes those functions and adds only
 * the clamping direction transport needs.
 */
import type { ConfidenceState, DataState, FieldLineage, Observability, Provenance } from "@/lib/contracts"

import {
  CONFIDENCE_RANK,
  DATASTATE_RANK,
  OBSERVABILITY_RANK,
  buildLineage,
  checkLineage,
  checkNonStrengthening,
  clampConfidence,
  independentLineageCount,
} from "../contracts/invariants.ts"
import type { Violation } from "../contracts/invariants.ts"

/* ------------------------------------------------------------------ */
/* Pointwise weakening                                                 */
/* ------------------------------------------------------------------ */

function weakerObservability(a: Observability, b: Observability): Observability {
  return OBSERVABILITY_RANK[a] <= OBSERVABILITY_RANK[b] ? a : b
}

function weakerConfidence(a: ConfidenceState, b: ConfidenceState): ConfidenceState {
  return CONFIDENCE_RANK[a] <= CONFIDENCE_RANK[b] ? a : b
}

function weakerDataState(a: DataState, b: DataState): DataState {
  return DATASTATE_RANK[a] <= DATASTATE_RANK[b] ? a : b
}

/**
 * Carry protection forward.
 *
 * A source the previous lineage marked `protected` stays protected even if the
 * backend returned it plainly. Protection is a promise already made to a
 * source; a later fetch is not consent to break it.
 */
function preserveProtection(previous: Provenance[], incoming: Provenance[]): Provenance[] {
  const protectedIds = new Set(previous.filter((p) => p.protected).map((p) => p.sourceId))
  return incoming.map((p) => (protectedIds.has(p.sourceId) && !p.protected ? { ...p, protected: true } : p))
}

/* ------------------------------------------------------------------ */
/* Admission                                                           */
/* ------------------------------------------------------------------ */

export interface AdmissionResult {
  /** The lineage the UI may render. Never stronger than either input. */
  readonly lineage: FieldLineage
  /** True when transport had to weaken the incoming claim to admit it. */
  readonly weakened: boolean
  /**
   * Violations the incoming lineage would have committed against `previous`,
   * had it been admitted unchanged. Empty on a clean upgrade. Retained for
   * diagnostics — a surface that starts logging these has a backend that is
   * over-claiming, which is worth knowing before it becomes a habit.
   */
  readonly refused: Violation[]
}

/**
 * Admit a backend-derived lineage in place of one the UI already held.
 *
 * The result is the pointwise weaker of the two on every epistemic axis, with
 * protection and redaction carried forward, and confidence re-clamped to the
 * provenance that actually arrived. By construction the result cannot strengthen
 * `previous`; the assertion at the end is a self-check, not a policy.
 */
export function admitLineage(incoming: FieldLineage, previous?: FieldLineage): AdmissionResult {
  if (!previous) {
    // No prior claim to strengthen. Internal consistency still applies: a value
    // arriving with no supporting lineage cannot call itself corroborated.
    const clamped: FieldLineage = {
      ...incoming,
      confidence: clampConfidence(incoming.confidence, incoming.provenance),
    }
    return { lineage: clamped, weakened: clamped.confidence !== incoming.confidence, refused: [] }
  }

  const refused = checkNonStrengthening(previous, incoming)

  const provenance = preserveProtection(previous.provenance, incoming.provenance)
  const observability = weakerObservability(previous.observability, incoming.observability)
  const dataState = weakerDataState(previous.dataState, incoming.dataState)
  const confidence = clampConfidence(
    weakerConfidence(previous.confidence, incoming.confidence),
    provenance,
  )

  // Rebuilt rather than spread, so methodState and commercialUse are re-derived
  // from the weakened dataState instead of inheriting the incoming value's.
  const lineage = buildLineage({
    fieldId: incoming.fieldId,
    label: incoming.label,
    valueDisplay: incoming.valueDisplay,
    observability,
    confidence,
    dataState,
    family: incoming.family,
    method: incoming.method,
    provenance,
    inputs: incoming.inputs,
    warnings: incoming.warnings,
    redacted: previous.redacted || incoming.redacted,
  })

  const selfCheck = checkNonStrengthening(previous, lineage)
  if (selfCheck.length > 0) {
    throw new Error(
      `nqfin/lineage admitted a strengthening result for "${incoming.fieldId}": `
        + selfCheck.map((v) => v.code).join(", "),
    )
  }

  const weakened =
    lineage.observability !== incoming.observability
    || lineage.confidence !== incoming.confidence
    || lineage.dataState !== incoming.dataState
    || lineage.redacted !== incoming.redacted

  return { lineage, weakened, refused }
}

/**
 * Build a lineage for a value that arrived from NQ-FIN.
 *
 * `provenance` is what the backend actually evidenced. When it evidences
 * nothing, the caller gets MODEL_INFERRED / UNVERIFIABLE and a data state that
 * cannot be REAL_DATA — because a value the backend cannot source is not made
 * real by the fact that a backend sent it.
 */
export function lineageFromBackend(input: {
  fieldId: string
  label: string
  valueDisplay: string
  family: FieldLineage["family"]
  method: string
  provenance: Provenance[]
  observability?: Observability
  confidence?: ConfidenceState
  inputs?: string[]
  warnings?: string[]
  redacted?: boolean
}): FieldLineage {
  const sourced = independentLineageCount(input.provenance) >= 1
  const observability: Observability = sourced ? (input.observability ?? "PROVIDER_REPORTED") : "MODEL_INFERRED"
  // An unsourced value cannot be REAL_DATA — `checkLineage` rule (3) would
  // reject it, and it would be a lie besides.
  const dataState: DataState = sourced ? "REAL_DATA" : "UNAVAILABLE"

  return buildLineage({
    fieldId: input.fieldId,
    label: input.label,
    valueDisplay: input.valueDisplay,
    observability,
    confidence: input.confidence ?? (sourced ? "PARTIALLY_CORROBORATED" : "UNVERIFIABLE"),
    dataState,
    family: input.family,
    method: input.method,
    provenance: input.provenance,
    inputs: input.inputs,
    warnings: input.warnings,
    redacted: input.redacted,
  })
}

/** Throw if a lineage about to enter the UI is internally inconsistent. */
export function assertAdmissible(lineage: FieldLineage): void {
  const violations = checkLineage(lineage)
  if (violations.length > 0) {
    throw new Error(
      `nqfin/lineage refused "${lineage.fieldId}": ${violations.map((v) => v.code).join(", ")}`,
    )
  }
}

/**
 * Epistemic invariants.
 * ---------------------
 * The rules that keep every dossier fact defensible. Two jobs:
 *
 *  1. INTERNAL CONSISTENCY — a single FieldLineage cannot claim more than its
 *     evidence supports (e.g. CORROBORATED with only one independent lineage).
 *  2. MONOTONIC NON-STRENGTHENING — as facet builders and the orchestrator
 *     merge/refine lineage, they may only WEAKEN or preserve epistemic state,
 *     never strengthen it. A model estimate cannot quietly become observed; a
 *     synthetic value cannot become live; a protected/redacted source cannot
 *     become identifiable/visible.
 *
 * This module is intentionally dependency-free (only `import type`, which is
 * erased at runtime) so it can be unit/mutation-tested directly with
 * `node --experimental-strip-types --test` without a bundler or path alias.
 */
import type {
  CommercialUse,
  ConfidenceState,
  DataState,
  EvidenceFamily,
  FieldLineage,
  MethodState,
  Observability,
  Provenance,
} from "@/lib/contracts"

/* ------------------------------------------------------------------ */
/* Ranked vocabularies (local copies — no runtime import of contracts) */
/* ------------------------------------------------------------------ */

/** Strongest → weakest. Higher rank = a stronger claim about origin. */
export const OBSERVABILITY_RANK: Record<Observability, number> = {
  DIRECTLY_OBSERVED: 6,
  OFFICIAL_RECORD: 5,
  PROVIDER_REPORTED: 4,
  EDITORIALLY_CONFIRMED: 3,
  DERIVED: 2,
  MODEL_INFERRED: 1,
  UNAVAILABLE: 0,
}

/** Origin states where a source (not a model) stands behind the value. */
export const OBSERVED_TIER_RANK = OBSERVABILITY_RANK.EDITORIALLY_CONFIRMED // >= this ⇒ observed tier

export function isObservedTier(o: Observability): boolean {
  return OBSERVABILITY_RANK[o] >= OBSERVED_TIER_RANK
}

export const CONFIDENCE_RANK: Record<ConfidenceState, number> = {
  UNVERIFIABLE: 0,
  CONTESTED: 1,
  PARTIALLY_CORROBORATED: 2,
  CORROBORATED: 3,
  OFFICIALLY_CONFIRMED: 4,
}

/**
 * Higher = more "real". Used only to forbid synthetic → live strengthening.
 *
 * `STALE_REAL_DATA` sits between synthetic and live, and two properties fall
 * out of the existing monotonicity rule without any additional code:
 *
 *   REAL_DATA → STALE_REAL_DATA   (4 → 3)  a weakening, and exactly what should
 *                                          happen when a provider stops
 *                                          answering and its last real value
 *                                          keeps being served;
 *   SYNTHETIC_DEMO → STALE_REAL_DATA (2 → 3) a strengthening, refused — so
 *                                          invented data can never be relabelled
 *                                          as aged real data.
 *
 * Renumbering this map is a semantic change, not tidying: `checkNonStrengthening`
 * is entirely a function of these values.
 */
export const DATASTATE_RANK: Record<DataState, number> = {
  UNAVAILABLE: 0,
  PLANNED: 1,
  SYNTHETIC_DEMO: 2,
  STALE_REAL_DATA: 3,
  REAL_DATA: 4,
}

/** Confidence states that structurally REQUIRE ≥ 2 independent lineages. */
const REQUIRES_TWO_LINEAGES: ConfidenceState[] = ["CORROBORATED", "OFFICIALLY_CONFIRMED"]

/* ------------------------------------------------------------------ */
/* Derived measures                                                    */
/* ------------------------------------------------------------------ */

/**
 * How many genuinely independent lineages support an assertion. Each
 * provenance entry contributes its declared `independentLineages` (a model
 * stand-in declares 0, so it never counts toward corroboration).
 */
export function independentLineageCount(provenance: Provenance[]): number {
  return provenance.reduce((n, p) => n + (p.independentLineages ?? 0), 0)
}

/** How many lineages are independently verifiable (a real, non-model source). */
export function verifiableLineageCount(provenance: Provenance[]): number {
  return provenance.filter((p) => (p.independentLineages ?? 0) >= 1).length
}

/**
 * The strongest confidence the evidence can justify. With fewer than two
 * independent lineages, an assertion can be PARTIALLY_CORROBORATED at most —
 * a single provider record cannot corroborate itself.
 */
export function maxSupportedConfidence(provenance: Provenance[]): ConfidenceState {
  return independentLineageCount(provenance) >= 2 ? "OFFICIALLY_CONFIRMED" : "PARTIALLY_CORROBORATED"
}

/** Clamp a desired confidence down to what the evidence actually supports. */
export function clampConfidence(desired: ConfidenceState, provenance: Provenance[]): ConfidenceState {
  const cap = maxSupportedConfidence(provenance)
  return CONFIDENCE_RANK[desired] > CONFIDENCE_RANK[cap] ? cap : desired
}

/* ------------------------------------------------------------------ */
/* Canonical lineage constructor                                       */
/* ------------------------------------------------------------------ */

/**
 * Method posture from data state + origin — the single source of truth reused
 * by every FieldLineage builder (dossier facets AND match objects). A
 * non-real value is demonstration-only; a real DERIVED value is a documented
 * estimate; anything else real is a measurement.
 */
export function deriveMethodState(dataState: DataState, observability: Observability): MethodState {
  // A stale value was really measured; it is simply no longer being confirmed.
  // Calling it demonstration-only would be a different — and false — claim.
  if (!isRealOrigin(dataState)) return "DEMONSTRATION_ONLY"
  return observability === "DERIVED" ? "DERIVED_ESTIMATE" : "MEASURED"
}

/** Whether a data state describes something a real source actually produced. */
export function isRealOrigin(dataState: DataState): boolean {
  return dataState === "REAL_DATA" || dataState === "STALE_REAL_DATA"
}

export interface LineageInput {
  fieldId: string
  label: string
  valueDisplay: string
  observability: Observability
  confidence: ConfidenceState
  dataState: DataState
  family: EvidenceFamily
  method: string
  provenance: Provenance[]
  inputs?: string[]
  warnings?: string[]
  redacted?: boolean
}

/**
 * The canonical FieldLineage constructor. Derives method posture and
 * commercial-use from the data state and clamps confidence to what the
 * provenance supports, so NO caller — dossier facet or match builder — can
 * emit an internally inconsistent fact. Pure and dependency-free.
 */
export function buildLineage(input: LineageInput): FieldLineage {
  // Real-origin covers stale: the observation happened, so commercial use is not
  // prohibited by its age. An export is blocked separately, on `dataState`, by
  // `export-policy.ts` — a stale value must not enter a report where the badge
  // and the observation time are both lost.
  const commercialUse: CommercialUse = isRealOrigin(input.dataState) ? "PERMITTED" : "PROHIBITED"
  return {
    fieldId: input.fieldId,
    label: input.label,
    valueDisplay: input.valueDisplay,
    observability: input.observability,
    // Invariant #1 at the source: confidence never exceeds supporting lineages.
    confidence: clampConfidence(input.confidence, input.provenance),
    dataState: input.dataState,
    family: input.family,
    method: input.method,
    methodState: deriveMethodState(input.dataState, input.observability),
    commercialUse,
    redacted: input.redacted ?? false,
    provenance: input.provenance,
    inputs: input.inputs ?? [],
    warnings: input.warnings ?? [],
  }
}

/* ------------------------------------------------------------------ */
/* Violations                                                          */
/* ------------------------------------------------------------------ */

export interface Violation {
  code: string
  message: string
}

/**
 * INTERNAL CONSISTENCY: a single FieldLineage may not claim more than its
 * evidence supports. Returns every violation found (empty ⇒ consistent).
 */
export function checkLineage(l: FieldLineage): Violation[] {
  const v: Violation[] = []
  const lineages = independentLineageCount(l.provenance)

  // (1) Corroboration requires ≥ 2 independent lineages.
  if (REQUIRES_TWO_LINEAGES.includes(l.confidence) && lineages < 2) {
    v.push({
      code: "CONFIDENCE_EXCEEDS_LINEAGE",
      message: `${l.confidence} requires ≥2 independent lineages but has ${lineages}.`,
    })
  }

  // (2) An observed-tier origin needs at least one real (non-model) source.
  if (isObservedTier(l.observability) && verifiableLineageCount(l.provenance) < 1) {
    v.push({
      code: "OBSERVED_WITHOUT_SOURCE",
      message: `${l.observability} claims a source-backed origin but no verifiable lineage is present.`,
    })
  }

  // (3) A model-inferred / unavailable value must not be labelled real. Stale
  // counts as real here: a model guess does not become an aged observation by
  // sitting in a cache.
  if (l.observability === "MODEL_INFERRED" && isRealOrigin(l.dataState)) {
    v.push({
      code: "MODEL_LABELLED_REAL",
      message: `MODEL_INFERRED value cannot be ${l.dataState}.`,
    })
  }

  // (5) A stale value must point at the observation it is stale from. Without
  // provenance there is nothing that was ever real, and "stale" becomes a way
  // to present an invented value as a formerly-true one.
  if (l.dataState === "STALE_REAL_DATA" && verifiableLineageCount(l.provenance) < 1) {
    v.push({
      code: "STALE_WITHOUT_OBSERVATION",
      message: "STALE_REAL_DATA requires a real lineage; it cannot be built from nothing.",
    })
  }

  // (4) Synthetic values must be marked demonstration-only and non-commercial.
  if (l.dataState === "SYNTHETIC_DEMO") {
    if (l.methodState !== "DEMONSTRATION_ONLY") {
      v.push({ code: "SYNTHETIC_NOT_DEMO", message: "SYNTHETIC_DEMO must be methodState=DEMONSTRATION_ONLY." })
    }
    if (l.commercialUse !== "PROHIBITED") {
      v.push({ code: "SYNTHETIC_COMMERCIAL", message: "SYNTHETIC_DEMO must be commercialUse=PROHIBITED." })
    }
  }

  return v
}

/**
 * MONOTONIC NON-STRENGTHENING: when refining `prev` into `next` (a later facet
 * builder, a merge, an override), the epistemic state may only weaken or hold.
 * Any strengthening is a violation. Returns every violation found.
 */
export function checkNonStrengthening(prev: FieldLineage, next: FieldLineage): Violation[] {
  const v: Violation[] = []

  // derived cannot become observed (origin strengthening).
  if (!isObservedTier(prev.observability) && isObservedTier(next.observability)) {
    v.push({
      code: "DERIVED_TO_OBSERVED",
      message: `Origin strengthened from ${prev.observability} to ${next.observability}.`,
    })
  } else if (OBSERVABILITY_RANK[next.observability] > OBSERVABILITY_RANK[prev.observability]) {
    v.push({
      code: "OBSERVABILITY_STRENGTHENED",
      message: `Observability strengthened from ${prev.observability} to ${next.observability}.`,
    })
  }

  // single lineage cannot become corroborated.
  if (
    CONFIDENCE_RANK[next.confidence] > CONFIDENCE_RANK[prev.confidence] &&
    independentLineageCount(next.provenance) < 2 &&
    REQUIRES_TWO_LINEAGES.includes(next.confidence)
  ) {
    v.push({
      code: "SINGLE_TO_CORROBORATED",
      message: `Confidence strengthened to ${next.confidence} without a second independent lineage.`,
    })
  }

  // synthetic cannot become live.
  if (DATASTATE_RANK[next.dataState] > DATASTATE_RANK[prev.dataState]) {
    v.push({
      code: "SYNTHETIC_TO_LIVE",
      message: `Data state strengthened from ${prev.dataState} to ${next.dataState}.`,
    })
  }

  // protected source cannot become identifiable.
  for (const p of prev.provenance) {
    if (!p.protected) continue
    const same = next.provenance.find((q) => q.sourceId === p.sourceId)
    if (same && !same.protected) {
      v.push({
        code: "PROTECTED_TO_IDENTIFIABLE",
        message: `Protected source ${p.sourceId} was made identifiable.`,
      })
    }
  }

  // redacted cannot become unredacted.
  if (prev.redacted && !next.redacted) {
    v.push({ code: "REDACTED_TO_UNREDACTED", message: "A redacted field was un-redacted." })
  }

  return v
}

/* ------------------------------------------------------------------ */
/* Container non-strengthening                                         */
/* ------------------------------------------------------------------ */

/**
 * A container's advertised epistemic posture — the observability/dataState a
 * grouping (a match, a screen, a wall slot) presents for itself as a whole.
 * This is SEPARATE from a container's lifecycle/liveness (e.g. FixtureState
 * "live"): temporal liveness is not an epistemic claim and is not checked here.
 */
export interface ContainerPosture {
  label: string
  observability: Observability
  dataState: DataState
}

/**
 * The strongest posture a container may HONESTLY advertise about itself: the
 * WEAKEST of its constituents (weakest-wins). A match cannot present itself as
 * more observed/live than its least-observed field. Empty ⇒ UNAVAILABLE.
 */
export function safeContainerPosture(fields: FieldLineage[]): { observability: Observability; dataState: DataState } {
  let observability: Observability = "UNAVAILABLE"
  let dataState: DataState = "UNAVAILABLE"
  let first = true
  for (const f of fields) {
    if (first) {
      observability = f.observability
      dataState = f.dataState
      first = false
      continue
    }
    if (OBSERVABILITY_RANK[f.observability] < OBSERVABILITY_RANK[observability]) observability = f.observability
    if (DATASTATE_RANK[f.dataState] < DATASTATE_RANK[dataState]) dataState = f.dataState
  }
  return { observability, dataState }
}

/**
 * CONTAINER NON-STRENGTHENING: a container may never strengthen the epistemic
 * state of one of its constituent fields. A "live" match must not make an
 * UNAVAILABLE goal minute look live; a model-derived win probability must not
 * inherit the scoreline's PROVIDER_REPORTED source status. Any field whose own
 * state is WEAKER than the container's advertised posture is a violation,
 * because presenting it under the container's banner would strengthen it.
 */
export function checkContainerNonStrengthening(container: ContainerPosture, fields: FieldLineage[]): Violation[] {
  const v: Violation[] = []
  for (const f of fields) {
    if (OBSERVABILITY_RANK[container.observability] > OBSERVABILITY_RANK[f.observability]) {
      v.push({
        code: "CONTAINER_STRENGTHENS_OBSERVABILITY",
        message: `Container "${container.label}" (${container.observability}) would strengthen field "${f.fieldId}" (${f.observability}).`,
      })
    }
    if (DATASTATE_RANK[container.dataState] > DATASTATE_RANK[f.dataState]) {
      v.push({
        code: "CONTAINER_STRENGTHENS_DATASTATE",
        message: `Container "${container.label}" (${container.dataState}) would strengthen field "${f.fieldId}" (${f.dataState}).`,
      })
    }
  }
  return v
}

/** Throw if a lineage is internally inconsistent (dev/CI assertion). */
export function assertLineage(l: FieldLineage): void {
  const v = checkLineage(l)
  if (v.length) {
    throw new Error(`Lineage invariant violated for "${l.fieldId}": ${v.map((x) => x.code).join(", ")}`)
  }
}

/**
 * Throw if a container's advertised posture strengthens any constituent
 * (dev/CI assertion). Use when composing a match/screen aggregate.
 */
export function assertContainerNonStrengthening(container: ContainerPosture, fields: FieldLineage[]): void {
  const v = checkContainerNonStrengthening(container, fields)
  if (v.length) {
    throw new Error(`Container invariant violated for "${container.label}": ${v.map((x) => x.code).join(", ")}`)
  }
}

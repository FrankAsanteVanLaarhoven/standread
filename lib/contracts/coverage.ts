/**
 * Evidence coverage.
 * ------------------
 * Rolls a dossier's flat `LineageMap` up into a per-facet summary for the
 * dossier-wide "Evidence Coverage" section. Pure and dependency-free (only
 * `import type`), so it can be unit-tested with `node --test`.
 *
 * A facet is the fieldId prefix before the first "." — e.g. "valuation.clubValue"
 * and "valuation.squadValue" both roll up into the "valuation" facet.
 */
import type { ConfidenceState, EvidenceFamily, FieldLineage, LineageMap, Observability } from "@/lib/contracts"
import {
  CONFIDENCE_RANK,
  independentLineageCount,
  isObservedTier,
  OBSERVABILITY_RANK,
  verifiableLineageCount,
} from "./invariants.ts"

export interface FacetCoverage {
  /** Facet key, e.g. "valuation". */
  facet: string
  /** Number of inspectable fields in the facet. */
  fields: number
  /** Weakest confidence across the facet's fields (the honest "how corroborated"). */
  coverageState: ConfidenceState
  /** Weakest observability across the facet's fields. */
  observability: Observability
  /** Distinct evidence families backing the facet. */
  families: EvidenceFamily[]
  /** Total independent lineages summed across the facet's fields. */
  independentLineages: number
  /** How many of the facet's fields have at least one verifiable (real) lineage. */
  verifiableFields: number
  /** Whether every field in the facet is a source-backed (observed-tier) origin. */
  fullyObserved: boolean
  /** Most recent assertion timestamp across the facet's provenance (ISO), or null. */
  lastUpdated: string | null
  /** De-duplicated caveats/warnings gathered from the facet's fields. */
  caveats: string[]
}

/** Pick the weaker (lower-ranked) of two confidence states. */
function weakerConfidence(a: ConfidenceState, b: ConfidenceState): ConfidenceState {
  return CONFIDENCE_RANK[a] <= CONFIDENCE_RANK[b] ? a : b
}

/** Pick the weaker (lower-ranked) of two observability states. */
function weakerObservability(a: Observability, b: Observability): Observability {
  return OBSERVABILITY_RANK[a] <= OBSERVABILITY_RANK[b] ? a : b
}

/** The facet key for a fieldId (prefix before the first "."). */
export function facetOf(fieldId: string): string {
  const dot = fieldId.indexOf(".")
  return dot === -1 ? fieldId : fieldId.slice(0, dot)
}

/**
 * Compute the per-facet coverage summary for a dossier's lineage map, sorted
 * by facet name for stable rendering.
 */
export function computeCoverage(lineage: LineageMap): FacetCoverage[] {
  const groups = new Map<string, FieldLineage[]>()
  for (const l of Object.values(lineage)) {
    const key = facetOf(l.fieldId)
    const arr = groups.get(key)
    if (arr) arr.push(l)
    else groups.set(key, [l])
  }

  const out: FacetCoverage[] = []
  for (const [facet, fields] of groups) {
    let coverageState: ConfidenceState = "OFFICIALLY_CONFIRMED"
    let observability: Observability = "DIRECTLY_OBSERVED"
    const families = new Set<EvidenceFamily>()
    const caveats = new Set<string>()
    let independentLineages = 0
    let verifiableFields = 0
    let fullyObserved = true
    let lastUpdated: string | null = null

    for (const f of fields) {
      coverageState = weakerConfidence(coverageState, f.confidence)
      observability = weakerObservability(observability, f.observability)
      families.add(f.family)
      for (const w of f.warnings) caveats.add(w)
      independentLineages += independentLineageCount(f.provenance)
      if (verifiableLineageCount(f.provenance) >= 1) verifiableFields += 1
      if (!isObservedTier(f.observability)) fullyObserved = false
      for (const p of f.provenance) {
        if (p.assertedAt && (!lastUpdated || p.assertedAt > lastUpdated)) lastUpdated = p.assertedAt
      }
    }

    out.push({
      facet,
      fields: fields.length,
      coverageState,
      observability,
      families: [...families],
      independentLineages,
      verifiableFields,
      fullyObserved,
      lastUpdated,
      caveats: [...caveats],
    })
  }

  // Strongest facet first: lead with the most defensible evidence, fall back
  // to observability, then facet name for a stable order.
  return out.sort((a, b) => {
    const c = CONFIDENCE_RANK[b.coverageState] - CONFIDENCE_RANK[a.coverageState]
    if (c !== 0) return c
    const o = OBSERVABILITY_RANK[b.observability] - OBSERVABILITY_RANK[a.observability]
    if (o !== 0) return o
    return a.facet.localeCompare(b.facet)
  })
}

/**
 * `/v1/customer-intelligence/entities/{id}/relationships` — the typed edges.
 *
 * The relationship overlay can be built from this. The *edge inspector* — "why
 * does this edge exist" — cannot: that route is internal-only
 * (`intelligence.py:420`) with no customer counterpart. A graph that renders
 * edges without their reasons is honest; one that invents reasons is not.
 */
import { call } from "./server.ts"
import type { TransportDeps } from "./server.ts"
import { CI } from "./entities.ts"

/**
 * One projected relationship, current or historical.
 *
 * Wire names, not invented ones. The previous declaration described a shape the
 * backend has never sent — `from_entity_id`, `kind`, `ended_at` — so a
 * successful response would have read `undefined` on every field. Mirrors
 * `CustomerEntityRelationshipRow` (`customer_schemas.py:464`).
 */
export interface CustomerRelationshipRow {
  readonly relationship: string
  readonly subject_entity_id: string
  readonly object_entity_id: string
  readonly valid_from: string | null
  /** Null means the interval is open, not that it ended and nobody said when. */
  readonly valid_to: string | null
  readonly asserted_at: string
  readonly recorded_at: string
  /** When the justifying claim reached CONFIRMED_FACT, not when the edge began. */
  readonly confirmed_at: string
  readonly justifying_claim_ids: readonly string[]
  /**
   * Independent evidential lineages, deliberately separate from the claim count:
   * three claims tracing to one press release are three claims and one lineage.
   */
  readonly independent_lineages: number
  readonly confidence: number
}

export interface CustomerPagination {
  readonly next_cursor: string | null
  readonly has_more: boolean
  readonly ordered_by: string
  /** Null when the implementation cannot say. Never estimated. */
  readonly total: number | null
}

export interface CustomerCoverage {
  readonly summary: string
  readonly known_gaps: readonly string[]
}

export interface CustomerRedaction {
  readonly field: string
  readonly reason: string
}

/**
 * The customer envelope, in full.
 *
 * The last four fields are the policy boundary and are not optional decoration:
 * they let a surface distinguish a *narrow* answer from an *empty* one. Dropping
 * them client-side would render a tier-limited result as though the graph held
 * nothing. Mirrors `CustomerEnvelopeBase` (`customer_schemas.py:546`).
 */
export interface RelationshipsResponse {
  readonly rows: readonly CustomerRelationshipRow[]
  readonly clock_name: string
  readonly as_of: string | null
  readonly coverage: CustomerCoverage
  readonly pagination: CustomerPagination
  readonly warnings: readonly string[]
  readonly redactions: readonly CustomerRedaction[]
  readonly membership_tier: string
  readonly capability_applied: string
  readonly redaction_policy: string
}

/**
 * Relationships in force now.
 *
 * One route serves both selections. The backend dispatches on `history`
 * (`customer_intelligence.py:346`) and requires RELATIONSHIP_HISTORY *in
 * addition to* RELATIONSHIP_SUMMARY for the historical read, so the capability
 * check lives in one place. Suffix routes would have duplicated that check, and
 * the internal `/v1/intelligence/*` pair that does have suffixes returns an
 * envelope with no redaction metadata at all — reaching for it would bypass the
 * boundary this facade exists to apply.
 */
export function relationships(entityId: string, deps: TransportDeps): Promise<RelationshipsResponse> {
  return call<RelationshipsResponse>(
    `${CI}/entities/${encodeURIComponent(entityId)}/relationships`,
    {},
    deps,
  )
}

/** The present rather than the record. Same route, default selection. */
export function currentRelationships(entityId: string, deps: TransportDeps): Promise<RelationshipsResponse> {
  return call<RelationshipsResponse>(
    `${CI}/entities/${encodeURIComponent(entityId)}/relationships`,
    {},
    deps,
  )
}

/** Superseded intervals included. Requires the history capability server-side. */
export function relationshipHistory(entityId: string, deps: TransportDeps): Promise<RelationshipsResponse> {
  return call<RelationshipsResponse>(
    `${CI}/entities/${encodeURIComponent(entityId)}/relationships?history=true`,
    {},
    deps,
  )
}

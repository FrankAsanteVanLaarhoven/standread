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

export interface RelationshipEdge {
  readonly edge_id: string
  readonly from_entity_id: string
  readonly to_entity_id: string
  readonly kind: string
  readonly asserted_at: string
  /** Null when the relationship is still in force. */
  readonly ended_at: string | null
}

export interface RelationshipsResponse {
  readonly entity_id: string
  readonly relationships: readonly RelationshipEdge[]
  readonly next_cursor: string | null
}

/** Relationships as they stand now. */
export function relationships(entityId: string, deps: TransportDeps): Promise<RelationshipsResponse> {
  return call<RelationshipsResponse>(
    `${CI}/entities/${encodeURIComponent(entityId)}/relationships`,
    {},
    deps,
  )
}

/** Only those in force, when a surface wants the present rather than the record. */
export function currentRelationships(entityId: string, deps: TransportDeps): Promise<RelationshipsResponse> {
  return call<RelationshipsResponse>(
    `${CI}/entities/${encodeURIComponent(entityId)}/relationships/current`,
    {},
    deps,
  )
}

export function relationshipHistory(entityId: string, deps: TransportDeps): Promise<RelationshipsResponse> {
  return call<RelationshipsResponse>(
    `${CI}/entities/${encodeURIComponent(entityId)}/relationships/history`,
    {},
    deps,
  )
}

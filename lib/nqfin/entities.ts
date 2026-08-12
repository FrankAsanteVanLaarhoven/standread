/**
 * `/v1/customer-intelligence/*` — entities and search.
 *
 * What the backend has: identity, aliases, claims, relationships, search.
 * What it does not have, and what the UI currently fabricates: valuation,
 * contract, wage, sponsorship, representation and work authorisation. Seven of
 * nine dossier facets have no backend module at all (worksheet §2a), so this
 * client offers no function for them. When those domains are built, functions
 * appear here; until then a dossier is honestly incomplete rather than
 * dishonestly full.
 */
import { call } from "./server.ts"
import type { TransportDeps } from "./server.ts"

export const CI = "/v1/customer-intelligence"

export interface EntityRef {
  readonly entity_id: string
  readonly display_name: string
  readonly kind: string
}

export interface EntitySearchResponse {
  readonly results: readonly EntityRef[]
  /** The backend advertises four searchable categories but returns entities
   *  only (customer_intelligence.py:248,277). Read this rather than assuming
   *  the result set covers what it names. */
  readonly categories_searched: readonly string[]
  readonly next_cursor: string | null
}

export interface EntityClaim {
  readonly claim_id: string
  readonly field: string
  readonly value_display: string
  readonly asserted_at: string
  readonly source_count: number
}

export interface EntityClaimsResponse {
  readonly entity_id: string
  readonly claims: readonly EntityClaim[]
  /** Emitted, but no customer route accepts a pagination token yet — the query
   *  type is declared in the backend and used by zero routes. Treat a non-null
   *  value as informational rather than as a page to follow. */
  readonly next_cursor: string | null
}

export function search(
  query: string,
  deps: TransportDeps,
): Promise<EntitySearchResponse> {
  return call<EntitySearchResponse>(`${CI}/search?q=${encodeURIComponent(query)}`, {}, deps)
}

export function entity(entityId: string, deps: TransportDeps): Promise<EntityRef> {
  return call<EntityRef>(`${CI}/entities/${encodeURIComponent(entityId)}`, {}, deps)
}

export function entityClaims(entityId: string, deps: TransportDeps): Promise<EntityClaimsResponse> {
  return call<EntityClaimsResponse>(`${CI}/entities/${encodeURIComponent(entityId)}/claims`, {}, deps)
}

/**
 * Aliases for one entity.
 *
 * Not under `CI`, and not under `/v1` at all: the backend serves this from
 * `/entities/{entity_id}/aliases`. The customer-intelligence path this used to
 * call has never existed, so every call 404'd.
 *
 * The response is a bare array, not an object wrapping one. The previous
 * signature promised `{ aliases }`, which would have read `undefined` off every
 * response had the path resolved — a wrong answer rather than an error, and the
 * reason repointing the path alone would not have been a fix.
 */
export function entityAliases(entityId: string, deps: TransportDeps): Promise<readonly string[]> {
  return call<readonly string[]>(`/entities/${encodeURIComponent(entityId)}/aliases`, {}, deps)
}

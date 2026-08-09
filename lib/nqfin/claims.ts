/**
 * `/v1/customer-intelligence/claims/*` — corroboration, contradiction, supersession.
 *
 * This is the evidence drawer's backend, and it is genuinely good: it answers
 * what else supports a claim, what disagrees with it, and what replaced it,
 * with the tier gate stated up front (PROFESSIONAL and above for corroboration,
 * contradictions and supersession — intelligence_policy.py:86-90).
 *
 * ONE ROUTE HERE IS DEFECTIVE AND IS NOT EXPORTED.
 * `GET /claims/{claim_id}` is documented as "who first asserted *this* claim"
 * but uses `claim_id` only for the existence check (customer_intelligence.py:454)
 * and then calls a query taking no claim parameter (queries/provenance.py:167-173),
 * iterating every claim in force. Wiring an evidence drawer to it would display
 * another claim's provenance under this claim's heading — a provenance error,
 * which is the specific category of error this product exists to prevent. It is
 * left unexported deliberately; `firstAssertion` will be added when the backend
 * is fixed.
 */
import { call } from "./server.ts"
import type { TransportDeps } from "./server.ts"
import { CI } from "./entities.ts"

export interface SourceRef {
  readonly source_id: string
  readonly display_name: string
  /** True when the source is held under a protection promise. Never render an
   *  identifying detail for one of these — see `lineage.ts`. */
  readonly protected: boolean
}

export interface CorroborationResponse {
  readonly claim_id: string
  readonly corroborating: readonly SourceRef[]
  readonly independent_lineages: number
}

export interface ContradictionsResponse {
  readonly claim_id: string
  readonly contradicting: readonly SourceRef[]
  readonly contested: boolean
}

export interface SupersessionResponse {
  readonly claim_id: string
  readonly superseded_by: string | null
  readonly supersedes: readonly string[]
  readonly chain_length: number
}

export function corroboration(claimId: string, deps: TransportDeps): Promise<CorroborationResponse> {
  return call<CorroborationResponse>(`${CI}/claims/${encodeURIComponent(claimId)}/corroboration`, {}, deps)
}

export function contradictions(claimId: string, deps: TransportDeps): Promise<ContradictionsResponse> {
  return call<ContradictionsResponse>(`${CI}/claims/${encodeURIComponent(claimId)}/contradictions`, {}, deps)
}

export function supersession(claimId: string, deps: TransportDeps): Promise<SupersessionResponse> {
  return call<SupersessionResponse>(`${CI}/claims/${encodeURIComponent(claimId)}/supersession`, {}, deps)
}

export function source(sourceId: string, deps: TransportDeps): Promise<SourceRef> {
  return call<SourceRef>(`${CI}/sources/${encodeURIComponent(sourceId)}`, {}, deps)
}

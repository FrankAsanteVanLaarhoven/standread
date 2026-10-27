/**
 * The customer-safe intelligence contract, mirrored.
 *
 * Hand-maintained against `docs/openapi.json` and checked by a test that fails
 * when the two disagree. Written out rather than generated because these are
 * the shapes the whole portal reasons about, and a reader tracing why a
 * protected source shows no reference should find the answer here rather than
 * in a build artefact.
 *
 * **No `any`, anywhere.** A single `any` on a facade response would put the
 * frontend back in the position these models were pinned to prevent: rendering
 * whatever arrives, with redaction becoming a property of what a component
 * remembered not to display.
 *
 * Note what is absent. There is no `name`, `publisher`, `url` or
 * `external_ref` on a source, and no `source_ref` at all when one is
 * protected — so a component cannot render an identity the backend withheld,
 * because the field does not exist to reference.
 */

export interface CustomerCoverage {
  scope: string;
  known_gaps: string[];
}

/**
 * Coverage as a list envelope carries it.
 *
 * The key is `summary`, not `scope`. The facade builds an envelope's coverage
 * from a separate model to the one a source profile and a revision chain carry,
 * and mirroring both with one interface here compiled perfectly while rendering
 * an empty coverage line on every envelope-backed context — which a reader
 * would take to mean nothing was out of scope. Two names because the contract
 * has two.
 */
export interface CustomerEnvelopeCoverage {
  summary: string;
  known_gaps: string[];
}

export interface CustomerRedaction {
  field: string;
  reason: string;
}

/** A source as a member may see it. Counts of things that happened, no score. */
export interface CustomerSourceProfile {
  /** Absent for a protected source. Deliberately not a pseudonym: a stable one
   *  would let a reader correlate claims back to a single hidden source. */
  source_ref: string | null;
  display_label: string;
  source_type: string;
  origin_role: string;
  publication_count: number;
  correction_count: number;
  /** How many independent lineages reported this. */
  independent_lineages: number;
  /** How many of those can actually be checked. A second number on purpose. */
  verifiable_independent_lineages: number;
  redacted: boolean;
  redaction_reason: string | null;
  redactions: CustomerRedaction[];
  coverage: CustomerCoverage;
  warnings: string[];
}

export interface CustomerSourceResponse {
  profile: CustomerSourceProfile;
  membership_tier: string;
  capability_applied: string;
  redaction_policy: string;
  reputation_note: string;
}

export interface CustomerRevisionNode {
  revision_id: string;
  status: string;
  statement_summary: string;
  asserted_at: string | null;
  /** Null means unrecorded, not unpublished — the chain records supersession. */
  published_at: string | null;
  recorded_at: string | null;
  superseded_at: string | null;
  active_as_of: boolean;
}

export interface CustomerRevisionTransition {
  from_revision_id: string;
  to_revision_id: string;
  transition_type: string;
  occurred_at: string | null;
  reason_code: string | null;
}

export interface CustomerRevisionChain {
  claim_id: string;
  lineage_id: string;
  revision_in_force: string;
  nodes: CustomerRevisionNode[];
  transitions: CustomerRevisionTransition[];
  clock_name: string;
  as_of: string | null;
  coverage: CustomerCoverage;
  warnings: string[];
}

export interface CustomerPagination {
  next_cursor: string | null;
  has_more: boolean;
  ordered_by: string;
  total: number | null;
}

/**
 * Where something came from, or the fact that we will not say.
 *
 * `source_ref` is null both when the origin is protected and when it is a stub
 * — earlier reporting exists and nobody can say whose. `redacted` is what tells
 * those apart, and they are genuinely different: one is a decision and the
 * other is the edge of what is known.
 */
export interface CustomerOriginRef {
  source_ref: string | null;
  redacted: boolean;
  redaction_reason: string | null;
}

// --------------------------------------------------------------- the rows
//
// Each list route returns one of these, and the envelope carrying them names
// the type. Until this increment `rows` was `unknown[]`: the contract declared
// an array with no item schema, so no row model reached the portal and every
// component narrowed by hand or printed raw structure.

export interface CustomerEntityRelationshipRow {
  relationship: string;
  subject_entity_id: string;
  object_entity_id: string;
  valid_from: string | null;
  /** Null means the interval is open, not that it ended and nobody said when. */
  valid_to: string | null;
  asserted_at: string;
  recorded_at: string;
  /** What was believed then — not when the relationship began. */
  confirmed_at: string;
  justifying_claim_ids: string[];
  /** Deliberately not the claim count. Three claims tracing to one press
   *  release are three claims and one lineage. */
  independent_lineages: number;
  confidence: number;
}

export interface CustomerEntityClaimRow {
  claim_id: string;
  statement: string;
  status: string;
  predicate: string;
  /** `subject` or `object` — which end of the relationship this entity is. */
  role: string;
  counterpart_entity_id: string | null;
  valid_from: string | null;
  valid_to: string | null;
  recorded_at: string;
  superseded: boolean;
}

export interface CustomerFirstAssertion {
  claim_id: string;
  origin: CustomerOriginRef;
  published_at: string;
  certainty: string;
  republisher_count: number;
  /** False when the origin is a stub. Distinct from a redaction, which is a
   *  decision somebody made. */
  attributable: boolean;
}

/** One independent route to a claim. Counts, never identifiers. */
export interface CustomerLineage {
  source_count: number;
  redacted_source_count: number;
  earliest_published_at: string | null;
  verifiable: boolean;
}

export interface CustomerCorroboration {
  claim_id: string;
  lineages: CustomerLineage[];
  /** Reported through. */
  independent_count: number;
  /** Of those, checkable. A second number on purpose. */
  verifiable_count: number;
  redactions: CustomerRedaction[];
}

export interface CustomerContradiction {
  subject_claim_id: string;
  origin: CustomerOriginRef;
  /** Absent when the contradicting source is protected: an evidence identifier
   *  places a hidden source at a specific claim. */
  evidence_ref: string | null;
  stance: string;
  published_at: string;
  subject_status: string;
  subject_confidence: number;
  /** False when the contradicting evidence has been retracted. It stays in the
   *  list — a withdrawn denial is part of the story of a claim. */
  active: boolean;
  against_superseded_revision: boolean;
  origin_lineage_count: number;
  redacted_lineage_count: number;
  verifiable_origin: boolean;
  reason: string;
  redactions: CustomerRedaction[];
}

export interface CustomerSearchEntityRow {
  entity_id: string;
  display_name: string;
  kind: string;
  match_type: string;
  /** The only field a client may use to open a row unprompted. */
  auto_selectable: boolean;
  requires_context: boolean;
  resolution_status: string;
  /** The recorded string this query hit — a canonical name or an old alias. */
  matched_on: string;
}

// ----------------------------------------------------------- the envelopes

/**
 * What every list response carries besides its rows.
 *
 * Generic in the row type so each route's response names the shape it returns.
 * `unknown[]` was the honest spelling while the contract pinned nothing; it is
 * the wrong one now, because it would keep forcing components to narrow past a
 * type the backend has since declared — and a hand-written narrowing is exactly
 * where a field that stopped arriving goes unnoticed.
 */
export interface CustomerEnvelope<Row> {
  rows: Row[];
  clock_name: string;
  as_of: string | null;
  coverage: CustomerEnvelopeCoverage;
  pagination: CustomerPagination;
  warnings: string[];
  /** What was withheld across these rows, so a reader can tell "nothing was
   *  hidden" from "something was" without inspecting each one. */
  redactions: CustomerRedaction[];
  membership_tier: string;
  capability_applied: string;
  redaction_policy: string;
}

export type CustomerEntityRelationshipsResponse = CustomerEnvelope<CustomerEntityRelationshipRow>;
export type CustomerEntityClaimsResponse = CustomerEnvelope<CustomerEntityClaimRow>;
export type CustomerFirstAssertionResponse = CustomerEnvelope<CustomerFirstAssertion>;
export type CustomerCorroborationResponse = CustomerEnvelope<CustomerCorroboration>;
export type CustomerContradictionsResponse = CustomerEnvelope<CustomerContradiction>;

export interface CustomerSearchResponse {
  query: string;
  entities: CustomerSearchEntityRow[];
  ambiguous: boolean;
  warnings: string[];
  categories_searched: string[];
  membership_tier: string;
  capability_applied: string;
  redaction_policy: string;
}

/** A refusal the facade makes on tier grounds. Distinct from a fault. */
export interface CapabilityRefusal {
  code: "INTELLIGENCE_CAPABILITY_NOT_IN_TIER";
  detail: string;
  capability: string;
  membership_tier: string;
}

/** The four contexts the portal addresses through the URL. */
export type IntelligenceContext = "intelligence" | "entity" | "claim" | "source";

export const INTELLIGENCE_CONTEXTS: readonly IntelligenceContext[] = [
  "intelligence",
  "entity",
  "claim",
  "source",
];

export function isIntelligenceContext(value: string | undefined): value is IntelligenceContext {
  return value !== undefined && (INTELLIGENCE_CONTEXTS as readonly string[]).includes(value);
}

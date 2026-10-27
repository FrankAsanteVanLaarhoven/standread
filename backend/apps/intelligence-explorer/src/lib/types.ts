/**
 * The shapes the read API returns.
 *
 * Hand-maintained against the OpenAPI contract rather than generated, and
 * deliberately thin: these describe transport, not meaning. Duplicating a
 * business rule here — what counts as corroboration, when an edge is valid —
 * would create a second implementation that drifts from the graph, and the
 * graph is the one that is right.
 */

export type Clock = "event_time" | "publication_time" | "ingestion_time";

export interface Coverage {
  scope: string;
  includes_unstructured_claims: boolean;
  legacy_subjects_included: boolean;
  reason: string | null;
  notes: string[];
}

export interface Pagination {
  ordered_by: Clock;
  next_cursor: string | null;
  has_more: boolean;
  /** Real or absent, never estimated. Rendered only when present. */
  total_matched: number | null;
}

/** Discovery is ranked, not clocked. Its pages say so rather than naming a clock. */
export type Ordering = "relevance";

export interface RankedPagination {
  ordered_by: Ordering;
  next_cursor: string | null;
  has_more: boolean;
  total_matched: number | null;
}

export interface SearchEnvelope<T> {
  rows: T[];
  query: string;
  ordered_by: Ordering;
  filters: string[];
  coverage: Coverage;
  pagination: RankedPagination;
  warnings: string[];
}

export interface Envelope<T> {
  rows: T[];
  clock_name: Clock;
  as_of: string | null;
  filters: string[];
  coverage: Coverage;
  pagination: Pagination;
  warnings: string[];
}

export interface ExplanationStep {
  kind: string;
  id: string;
  detail: string;
}

export interface RelationshipEdge {
  relationship: string;
  subject_id: string;
  object_id: string;
  valid_from: string | null;
  valid_to: string | null;
  asserted_at: string;
  recorded_at: string;
  confirmed_at: string;
  justifying_claim_ids: string[];
  independent_lineages: number;
  confidence: number;
}

export interface MentionResolution {
  mention_id: string;
  entity_id: string | null;
  resolution_id: string | null;
  decision: string | null;
  /** Whoever was passed to the call that produced this, on every branch —
   *  including the automatic ones. Not necessarily who judged. */
  resolved_by: string | null;
  /** Who judged, when a person judged. Null when the matcher decided, and null
   *  on rows recorded before the two were distinguishable — so it may be
   *  trusted when set and never when empty. */
  decided_by_principal: string | null;
  recorded_at: string | null;
}

export interface RelationshipExplanation {
  edge_id: string;
  proposition: Proposition | null;
  subject_entity_id: string;
  predicate: string;
  object_entity_id: string;
  valid_from: string | null;
  valid_to: string | null;
  claim_revision_in_force: string;
  justifying_claim_ids: string[];
  independent_lineages: number;
  verifiable_independent_lineages: number;
  origin_keys: string[];
  subject_resolution: MentionResolution | null;
  object_resolution: MentionResolution | null;
  asserted_at: string;
  published_at: string;
  confirmed_at: string;
  projected_at: string;
  query_as_of: string | null;
  confidence: number;
  confidence_components: string[];
  exclusions: { code: string; claim_id: string | null; detail: string }[];
  explanation: { steps: ExplanationStep[] };
}

export interface FirstAssertion {
  claim_id: string;
  origin_evidence_id: string | null;
  origin_source_id: string | null;
  published_at: string;
  certainty: "ingested" | "stub";
  republisher_count: number;
  /** Whether the origin can be credited at all. Read from the response rather
   *  than derived from `certainty`: the rule belongs to the backend, and a
   *  browser-side re-derivation goes silently wrong the day a third certainty
   *  is added. */
  is_attributable: boolean;
  explanation: { steps: ExplanationStep[] };
}

export interface Lineage {
  root_keys: string[];
  evidence_ids: string[];
  source_ids: string[];
  earliest_published_at: string;
  verifiable: boolean;
}

export interface Corroboration {
  claim_id: string;
  lineages: Lineage[];
  independent_count: number;
  verifiable_count: number;
  explanation: { steps: ExplanationStep[] };
}

export interface Contradiction {
  subject_claim_id: string;
  contradicting_evidence_id: string;
  stance: string;
  source_id: string;
  published_at: string;
  subject_status: string;
  active: boolean;
  against_superseded_revision: boolean;
  origin_lineage: string[];
  verifiable_origin: boolean;
  subject_confidence: number;
  reason: string;
}

export interface Proposition {
  subject_mention_id: string;
  predicate: string;
  object_mention_id: string;
  valid_from: string | null;
  valid_to: string | null;
}

export interface RevisionStep {
  claim_id: string;
  status: string;
  proposition: Proposition | null;
  superseded_at: string | null;
  successor_claim_id: string | null;
}

export interface RevisionChain {
  original_claim_id: string;
  steps: RevisionStep[];
  revision_in_force: string;
  explanation: { steps: ExplanationStep[] };
}

export interface PendingMention {
  mention_id: string;
  name: string;
  kind: string;
  observed_at: string | null;
  evidence_id: string | null;
  provisional_entity_id: string | null;
  candidate_entity_ids: string[];
  score: number | null;
  reasons: string[];
  waiting_since: string | null;
  explanation: { steps: ExplanationStep[] };
}

export interface BlockedProjection {
  claim_id: string;
  statement: string;
  code: string;
  detail: string;
  recorded_at: string;
  explanation: { steps: ExplanationStep[] };
}

export interface EntityClaim {
  claim_id: string;
  statement: string;
  status: string;
  predicate: string;
  role: string;
  counterpart_entity_id: string | null;
  valid_from: string | null;
  valid_to: string | null;
  recorded_at: string;
  superseded: boolean;
  explanation: { steps: ExplanationStep[] };
}

export type MatchType =
  | "exact_canonical"
  | "exact_alias"
  | "normalised_name"
  | "prefix"
  | "contextual_match"
  | "ambiguous";

export type ResolutionStatus = "canonical" | "canonical_after_merge" | "awaiting_review";

export interface EntityMatch {
  entity_id: string;
  canonical_name: string;
  entity_kind: string;
  aliases: string[];
  context: string[];
  match_type: MatchType;
  match_score: number;
  resolution_status: ResolutionStatus;
  matched_on: string;
  requires_context: boolean;
  merged_from: string[];
  /**
   * The only field this app may branch on to open a row unprompted.
   *
   * Computed by the API. Recombining `match_type`, `requires_context` and
   * `resolution_status` here would be a second implementation of the refusal
   * rules, in another language, revised on another schedule.
   */
  auto_selectable: boolean;
  explanation: { steps: ExplanationStep[] };
}

export type SearchCategoryName = "entities" | "claims" | "sources" | "relationships";

export interface CategoryResult<T> {
  category: SearchCategoryName;
  rows: T[];
  matched: number;
  limit: number;
  truncated: boolean;
}

export interface ClaimMatch {
  claim_lineage_id: string;
  revision_in_force: string;
  statement: string;
  status: string;
  recorded_at: string;
  match_score: number;
  superseded: boolean;
}

export interface SourceMatch {
  source_id: string;
  display_name: string;
  directness: string;
  match_type: MatchType;
  match_score: number;
}

export interface RelationshipMatch {
  edge_id: string;
  subject_entity_id: string;
  predicate: string;
  object_entity_id: string;
  valid_from: string | null;
  valid_to: string | null;
  confidence: number;
  matched_entity_id: string;
  matched_as: string;
}

export interface GlobalSearch {
  query: string;
  entities: CategoryResult<EntityMatch>;
  claims: CategoryResult<ClaimMatch>;
  sources: CategoryResult<SourceMatch>;
  relationships: CategoryResult<RelationshipMatch>;
  coverage: Coverage;
  warnings: string[];
}

export interface SourceIdentity {
  id: string;
  display_name: string;
  directness: string;
  organisation_id: string | null;
  root_source_id: string | null;
  reliability_prior: number;
  protected: boolean;
}

/**
 * Counts, never a rating.
 *
 * Deliberately carries no reliability figure: the API's record does not have
 * one, and a page headed with a source's history would render any such number
 * as an earned score.
 */
export interface SourceHistory {
  source_id: string;
  directness: string;
  protected: boolean;
  first_published_at: string | null;
  latest_published_at: string | null;
  evidence_count: number;
  originating_count: number;
  derivative_count: number;
  unverifiable_ancestry_count: number;
  retracted_evidence_count: number;
  cited_stub_count: number;
  claim_lineage_count: number;
  supporting_count: number;
  refuting_count: number;
  corrected_lineage_count: number;
  reputation_note: string;
  explanation: { steps: ExplanationStep[] };
}

export interface SourceDetail {
  identity: SourceIdentity;
  history: SourceHistory;
  reputation_note: string;
  warnings: string[];
}

export interface SourceClaim {
  source_id: string;
  claim_lineage_id: string;
  revision_in_force: string;
  statement_summary: string;
  status: string;
  stance: string;
  first_published_at: string;
  first_asserted_at: string;
  origin_role: "originator" | "derivative" | "unverifiable_ancestry";
  independent_lineages: number;
  verifiable_independent_lineages: number;
  warnings: string[];
  explanation: { steps: ExplanationStep[] };
}

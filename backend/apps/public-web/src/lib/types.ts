/**
 * The shapes the membership API returns.
 *
 * Transport only. No permission, tier rule or rights logic is expressed here —
 * that lives in one place on the server, and a copy in TypeScript would be a
 * second implementation revised on a different schedule. The failure mode is
 * showing somebody video NQ-FIN was not licensed to show them.
 */

export type MembershipTier = "free" | "fan_premium" | "professional" | "enterprise";
export type AccountStatus =
  | "pending_verification"
  | "active"
  | "suspended"
  | "deletion_requested";

export interface Customer {
  customer_id: string;
  email: string;
  display_name: string;
  status: AccountStatus;
  verified: boolean;
  membership_tier: MembershipTier;
  capabilities: string[];
  /** Required on every state-changing call. Bound to the session by the backend. */
  csrf_token: string;
}

export interface SessionRow {
  session_id: string;
  device_label: string;
  created_at: string;
  expires_at: string;
  current_session: boolean;
  revoked_at: string | null;
}

export type ConnectionState =
  | "available_to_link"
  | "authorization_pending"
  | "linked"
  | "entitlement_verified"
  | "entitlement_expired"
  | "reauthentication_required"
  | "unsupported_in_region"
  | "provider_integration_unavailable"
  | "partner_player_only"
  | "metadata_only"
  | "nqfin_licensed";

export interface Provider {
  provider_id: string;
  display_name: string;
  integration_state: string;
  supported_jurisdictions: string[];
  authorization_mode: string;
  implemented: boolean;
  connection_state: ConnectionState | null;
}

export interface Entitlement {
  source: string;
  provider_id: string | null;
  competitions: string[];
  territories: string[];
  /** Exhaustive. A missing key is never permission — the backend never omits one. */
  permissions: Record<string, boolean>;
  verified_at: string | null;
  expires_at: string | null;
}

export type Decision = "ALLOW" | "FALLBACK" | "DENY";

export interface RightsDecision {
  decision: Decision;
  mode: string;
  provider: string | null;
  permissions: Record<string, boolean>;
  reason_codes: string[];
  expires_at: string | null;
  notes: string[];
  /** What this decision was recorded as, and when. Returned so a member can
   *  quote the decision they were actually given; a recorded decision nobody
   *  can reference answers the question for us and not for them. */
  decision_id: string;
  evaluated_at: string;
  /** What the resolved grant permits at once, what was already playing against
   *  it, and what is left — all counted from stored leases on the server.
   *
   *  The wall renders these directly and counts nothing itself. A tally kept in
   *  the interface goes wrong the moment a second tab opens, a client crashes
   *  or a lease lapses, and it goes wrong in the direction that shows a member
   *  a free slot they do not have. All three are zero on a fallback, which is
   *  the truth rather than a placeholder: no grant applied, so no capacity did.
   */
  stream_capacity: number;
  streams_in_use: number;
  streams_available: number;
}

/** A playback slot the member currently holds.
 *
 * Read back from the server rather than remembered, so a reload reconciles
 * against stored leases instead of against the interface's own memory of what
 * it opened — a memory a crash or a second tab has already made wrong.
 */
export interface Reservation {
  slot_id: string;
  content_id: string;
  device_id: string | null;
  provider_id: string | null;
  grant_id: string;
  started_at: string;
  lease_expires_at: string;
  rights_decision_id: string;
}

/** What releasing a slot answered. `released: false` is not an error — a member
 *  who releases a tile they had already released has done nothing wrong. */
export interface ReleaseOutcome {
  released: boolean;
  streams_in_use: number;
}

/** What signup and reset-request return.
 *
 * `delivery` describes the *deployment*, never the account, so it discloses
 * nothing about whether an address was already registered. It exists because a
 * deployment with no configured transport sends nothing, and a member told to
 * check an inbox that was never written to waits for a message that does not
 * exist.
 */
export interface DeliveryOutcome {
  status: string;
  delivery: "email" | "not_configured";
}

export type CommercialState =
  | "CURRENT"
  | "AVAILABLE"
  | "REQUEST_SUBMITTED"
  | "SALES_REVIEW_REQUIRED"
  | "NOT_YET_PRICED"
  | "UNAVAILABLE";

export type RequestMode = "NONE" | "REQUEST_ACCESS" | "CONTACT_SALES";

export interface Plan {
  plan_id: string;
  name: string;
  summary: string;
  capabilities: string[];
  commercial_state: CommercialState;
  /** The backend's own words. Never a number this application invented. */
  price_display: string;
  request_mode: RequestMode;
}

export interface Subscription {
  tier: MembershipTier;
  capabilities: string[];
  started_at: string | null;
  expires_at: string | null;
  assigned_by: string | null;
}

export interface CurrentMembership {
  current: Subscription;
  /** Append-only, oldest first. A downgrade must not erase what was true. */
  history: Subscription[];
}

export type RequestStatus =
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "APPROVED"
  | "DECLINED"
  | "WITHDRAWN";

export interface AccessRequest {
  request_id: string;
  request_type: string;
  current_tier: string;
  requested_tier: string;
  status: RequestStatus;
  submitted_at: string;
  updated_at: string;
  reason: string | null;
  organisation_name: string | null;
  contact_context: string | null;
}

export interface ApiFailure {
  code: string;
  detail: string;
}

/** One side of a fixture, as one or more sources filed it.
 *
 * `asserted_name` is null when no team sheet has been filed or when sources
 * filed different names — absent rather than chosen. `mention_id` is a mention,
 * never an entity: the match domain refuses that conversion outright.
 */
export interface WallParticipant {
  mention_id: string;
  asserted_name: string | null;
  contested: boolean;
}

/** One fixture the wall may offer.
 *
 * Every field is something the backend can prove a source asserted, or null.
 * There is no score, no odds and no prediction here because the match domain
 * derives none of them, and a tile that displayed one would be inventing the
 * only part a reader cannot check.
 */
export interface WallFixture {
  fixture_id: string;
  home: WallParticipant;
  away: WallParticipant;
  scheduled_kickoff: string | null;
  /** Match-domain identifier. NOT the licence key the rights engine matches
   *  entitlements against — the two namespaces both start `cmp_` and are
   *  unrelated, so this is never passed to a rights call. */
  competition_id: string | null;
  competition_name: string | null;
  /** The state every source that spoke agrees on. Null means nobody asserted
   *  one, or they disagree; the two fields below separate those. Treating null
   *  as "scheduled" would be inventing the most common answer. */
  asserted_state: string | null;
  state_contested: boolean;
  sources_asserting_state: number;
}

export interface WallFixtures {
  rows: WallFixture[];
  total: number;
  as_of: string;
  /** What this answer does not cover, carried with the rows because it is the
   *  part a member cannot infer from what is shown. */
  known_gaps: string[];
}

/** What reserving answered. `reserved: false` beside an explaining decision is
 *  a first-class product state, not an error — a tile refused for capacity
 *  stays on the wall and degrades to intelligence. */
export interface ReservationOutcome {
  reserved: boolean;
  slot_id: string | null;
  renewed: boolean;
  lease_expires_at: string | null;
  decision: RightsDecision;
}

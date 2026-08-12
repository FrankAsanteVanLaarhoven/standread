/**
 * NQ-FIN transport layer — public surface.
 * ----------------------------------------
 * INT-1. Additive: nothing in this directory is imported by any existing
 * component, hook or route handler. It compiles, it is tested, and it is not
 * yet wired.
 *
 * The rules this layer enforces, in one place:
 *
 *  1. Server-only. The browser never reaches NQ-FIN; `SameSite=Lax` depends on it.
 *  2. One origin, from `NQFIN_API_BASE_URL`, never inlined into a client bundle.
 *  3. Audited routes only. A route that does not exist has no method here.
 *  4. Capability honesty. `UNAVAILABLE` domains throw rather than stub.
 *  5. Reason codes survive. `STREAM_CAPACITY_REACHED` never becomes "failed".
 *  6. Transport may weaken epistemic state. It may never strengthen it.
 */

export { API_BASE_URL_VAR, ClientBoundaryError, ConfigurationError, assertServerOnly, isConfigured, loadConfig } from "./config.ts"
export type { EnvSource, NqFinConfig } from "./config.ts"

export { NqFinApiError, RIGHTS_REFUSAL_CODES, describeFailure, failureKind, isRightsRefusal } from "./errors.ts"
export type { FailureKind, RightsRefusalCode } from "./errors.ts"

export {
  CAPABILITIES,
  CapabilityUnavailableError,
  capabilitiesInState,
  capabilityState,
  isAvailable,
  requireAvailable,
} from "./capabilities.ts"
export type { BackendCapabilityState, CapabilityName, CapabilityRecord } from "./capabilities.ts"

export { PREFIX, TIMEOUT_MS, attempt, call } from "./server.ts"
export type { CallOptions, TransportDeps } from "./server.ts"

export { admitLineage, assertAdmissible, lineageFromBackend } from "./lineage.ts"
export type { AdmissionResult } from "./lineage.ts"

export { createClient, nextDeps, nqfin } from "./client.ts"
export type { NqFinClient } from "./client.ts"

export { csrfToken, hasBackendCapability, readViewer } from "./auth.ts"
export type { Viewer } from "./auth.ts"

export type { AccountStatus, CustomerOut, DeliveryOutcome, MembershipTier, SessionOut } from "./customers.ts"
export type { AccessRequestOut, CurrentMembership, EntitlementOut, PlanOut, SubscriptionOut } from "./memberships.ts"
export { capacity, isCapacityRefusal } from "./rights.ts"
export type { DecisionOutcome, RightsDecision, RightsRequest, ViewingAction } from "./rights.ts"
export type { ReleaseOutcome, ReservationOutcome, ReservationRow } from "./reservations.ts"
export { hasAssertedState } from "./fixtures.ts"
export type { WallFixtureRow, WallFixturesOut, WallParticipant } from "./fixtures.ts"
export type { EntityClaim, EntityClaimsResponse, EntityRef, EntitySearchResponse } from "./entities.ts"
export type {
  CustomerCoverage,
  CustomerPagination,
  CustomerRedaction,
  CustomerRelationshipRow,
  RelationshipsResponse,
} from "./graph.ts"
export type { ContradictionsResponse, CorroborationResponse, SourceRef, SupersessionResponse } from "./claims.ts"

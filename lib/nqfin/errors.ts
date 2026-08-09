/**
 * The backend's refusal vocabulary, kept intact.
 * ----------------------------------------------
 * NQ-FIN does not fail generically. It answers "no" with a reason code that
 * names WHY, and several of those reasons lead to different product behaviour:
 * a wall tile refused for `STREAM_CAPACITY_REACHED` becomes an intelligence-only
 * tile and the member is told which of their streams to release, while the same
 * tile refused for `COMPETITION_NOT_COVERED` can never become video no matter
 * what they close. Collapsing both to "Request failed" would delete the
 * distinction the Live Wall is built on.
 *
 * Every code below was read from the backend at `4fd17ec`. Nothing here is
 * invented: a code this layer does not know is preserved verbatim rather than
 * remapped, so an unrecognised refusal degrades to "unknown reason", never to
 * "no reason".
 */

/* ------------------------------------------------------------------ */
/* Reason codes, as the backend spells them                            */
/* ------------------------------------------------------------------ */

/**
 * Rights-engine refusals — `src/nqfin/customers/rights.py`. These decide
 * whether a wall tile can carry video, and each implies a different remedy,
 * so they must never be merged.
 */
export const RIGHTS_REFUSAL_CODES = [
  "MEMBERSHIP_TIER_INSUFFICIENT", // rights.py:217 — upgrade path
  "ENTITLEMENT_EXPIRED", // rights.py:222 — re-link the provider
  "COMPETITION_NOT_COVERED", // rights.py:225 — no remedy; never video
  "TERRITORY_NOT_COVERED", // no remedy from here
  "CONCURRENCY_NOT_ESTABLISHED", // rights.py:245 — capacity unknown, not zero
  "STREAM_CAPACITY_REACHED", // rights.py:252 — release a slot
  "NO_APPLICABLE_VIDEO_ENTITLEMENT", // rights.py:341 — link a provider
  "COVERAGE_AMBIGUOUS", // needs operator resolution
  "COMMERCIAL_USE_NOT_PERMITTED",
  "ACTION_NOT_GRANTED",
] as const

export type RightsRefusalCode = (typeof RIGHTS_REFUSAL_CODES)[number]

const RIGHTS_REFUSAL_SET: ReadonlySet<string> = new Set(RIGHTS_REFUSAL_CODES)

export function isRightsRefusal(code: string): code is RightsRefusalCode {
  return RIGHTS_REFUSAL_SET.has(code)
}

/** Refusals a member can act on themselves, and what the action is. */
const RIGHTS_REMEDY: Record<RightsRefusalCode, string | null> = {
  MEMBERSHIP_TIER_INSUFFICIENT: "upgrade",
  ENTITLEMENT_EXPIRED: "reauthorise-provider",
  NO_APPLICABLE_VIDEO_ENTITLEMENT: "link-provider",
  STREAM_CAPACITY_REACHED: "release-slot",
  CONCURRENCY_NOT_ESTABLISHED: "retry-later",
  COMPETITION_NOT_COVERED: null,
  TERRITORY_NOT_COVERED: null,
  COVERAGE_AMBIGUOUS: null,
  COMMERCIAL_USE_NOT_PERMITTED: null,
  ACTION_NOT_GRANTED: null,
}

/** Transport-level codes this layer originates itself. */
export const TRANSPORT_CODES = [
  "UPSTREAM_UNREACHABLE",
  "UPSTREAM_ERROR",
  "NQFIN_CONFIGURATION",
  "NQFIN_CLIENT_BOUNDARY",
  "NQFIN_CAPABILITY_UNAVAILABLE",
] as const

/* ------------------------------------------------------------------ */
/* The error                                                           */
/* ------------------------------------------------------------------ */

export type FailureKind =
  | "AUTH"
  | "RIGHTS"
  | "MEMBERSHIP"
  | "PROVIDER"
  | "INTELLIGENCE"
  | "TRANSPORT"
  | "UNKNOWN"

/**
 * A failed NQ-FIN call.
 *
 * Written with explicit field assignment rather than TypeScript parameter
 * properties: this module is loaded by `node --experimental-strip-types`, which
 * strips types but emits no constructor bodies, so parameter properties would
 * silently produce an object with no fields.
 */
export class NqFinApiError extends Error {
  readonly code: string
  readonly status: number
  /**
   * Whatever else the backend put in the failure body. Kept because some
   * refusals carry fields a member can act on. Deliberately not spread onto
   * this object — a failure body is untrusted input, and merging it would let a
   * backend field shadow `code` or `status`.
   */
  readonly detail: Readonly<Record<string, unknown>>

  constructor(code: string, status: number, message: string, detail: Record<string, unknown> = {}) {
    super(message)
    this.name = "NqFinApiError"
    this.code = code
    this.status = status
    this.detail = detail
  }

  /** A string field from the failure body, when the backend sent one. */
  field(name: string): string | null {
    const value = this.detail[name]
    return typeof value === "string" && value.length > 0 ? value : null
  }

  get kind(): FailureKind {
    return failureKind(this.code)
  }

  /** The remedy a member can take, or null when the refusal is final. */
  get remedy(): string | null {
    return isRightsRefusal(this.code) ? RIGHTS_REMEDY[this.code] : null
  }
}

export function failureKind(code: string): FailureKind {
  if (isRightsRefusal(code)) return "RIGHTS"
  if (
    code === "INVALID_CREDENTIALS" ||
    code === "EMAIL_NOT_VERIFIED" ||
    code === "ACCOUNT_NOT_ACTIVE" ||
    code === "NOT_AUTHENTICATED" ||
    code === "SESSION_REVOKED" ||
    code === "CSRF_INVALID" ||
    code === "WEAK_PASSWORD" ||
    code === "RATE_LIMITED" ||
    code.startsWith("VERIFICATION_TOKEN_") ||
    code.startsWith("RESET_TOKEN_")
  ) {
    return "AUTH"
  }
  if (code.startsWith("PROVIDER_") || code.startsWith("AUTHORIZATION_") || code === "RETURN_PATH_NOT_PERMITTED") {
    return "PROVIDER"
  }
  if (code.startsWith("INTELLIGENCE_")) return "INTELLIGENCE"
  if (code.startsWith("MEMBERSHIP") || code === "SALES_REVIEW_REQUIRED" || code === "NOT_YET_PRICED") {
    return "MEMBERSHIP"
  }
  if ((TRANSPORT_CODES as readonly string[]).includes(code) || code === "PERSISTENCE_UNAVAILABLE") {
    return "TRANSPORT"
  }
  return "UNKNOWN"
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

/**
 * What a reader is told, per code. Never the raw backend text.
 *
 * The account-related messages are deliberately identical where the backend
 * made them identical — repairing that distinction here would undo the account
 * enumeration defence one layer up. Everywhere else, distinct codes MUST
 * produce distinct sentences; `nqfin.test.ts` asserts it.
 */
const MESSAGES: Record<string, string> = {
  // Auth — the two below are intentionally the same sentence.
  INVALID_CREDENTIALS: "Those details do not match an account.",
  ACCOUNT_NOT_ACTIVE: "Those details do not match an account.",

  EMAIL_NOT_VERIFIED: "Verify your email address to continue.",
  VERIFICATION_TOKEN_INVALID: "That verification link is no longer valid. Request a new one.",
  VERIFICATION_TOKEN_EXPIRED: "That verification link is no longer valid. Request a new one.",
  RESET_TOKEN_INVALID: "That reset link is no longer valid. Request a new one.",
  RESET_TOKEN_EXPIRED: "That reset link is no longer valid. Request a new one.",
  WEAK_PASSWORD: "Choose a longer passphrase — at least 12 characters.",
  RATE_LIMITED: "Too many attempts. Wait a few minutes and try again.",
  CSRF_INVALID: "That request could not be verified. Reload the page and try again.",
  SESSION_REVOKED: "Your session has ended. Sign in again.",
  NOT_AUTHENTICATED: "Your session has ended. Sign in again.",

  // Rights — every one of these is a different product outcome.
  MEMBERSHIP_TIER_INSUFFICIENT: "Your membership does not include this stream.",
  ENTITLEMENT_EXPIRED: "Your broadcaster entitlement has expired. Reconnect the provider.",
  COMPETITION_NOT_COVERED: "No licence covers this competition. Intelligence remains available.",
  TERRITORY_NOT_COVERED: "This fixture is not licensed in your territory.",
  CONCURRENCY_NOT_ESTABLISHED: "Stream capacity could not be established. Intelligence remains available.",
  STREAM_CAPACITY_REACHED: "All licensed streams are in use. Release one to open this tile as video.",
  NO_APPLICABLE_VIDEO_ENTITLEMENT: "No connected provider carries this fixture. Link one to watch.",
  COVERAGE_AMBIGUOUS: "Coverage for this fixture is unresolved. Intelligence remains available.",
  COMMERCIAL_USE_NOT_PERMITTED: "Your membership does not permit commercial use of this stream.",
  ACTION_NOT_GRANTED: "That action is not included in your entitlement.",

  // Provider
  PROVIDER_NOT_SUPPORTED: "That provider has no integration.",
  PROVIDER_AUTHORIZATION_FAILED: "The provider refused the connection. Try again.",
  PROVIDER_REAUTHENTICATION_REQUIRED: "Sign in to that provider again to continue.",

  // Transport
  UPSTREAM_UNREACHABLE: "NQ-FIN is unreachable. Nothing has been changed.",
  UPSTREAM_ERROR: "NQ-FIN returned an error. Nothing has been changed.",
  PERSISTENCE_UNAVAILABLE: "NQ-FIN is not accepting requests right now.",
  NQFIN_CONFIGURATION: "NQ-FIN is not configured for this environment.",
  NQFIN_CAPABILITY_UNAVAILABLE: "That capability does not exist in NQ-FIN yet.",
}

/**
 * Render a failure without losing it.
 *
 * An unknown code keeps its own identity in `code` and says so in the message.
 * That is the difference between "we do not recognise this refusal" and "the
 * request failed", and only the first can be diagnosed later.
 */
export function describeFailure(error: NqFinApiError): {
  code: string
  kind: FailureKind
  message: string
  remedy: string | null
} {
  const known = MESSAGES[error.code]
  // `INTELLIGENCE_CAPABILITY_NOT_IN_TIER` already names the capability and the
  // tier in the backend's own words; a rewrite here would be a second, vaguer
  // explanation of a decision made elsewhere.
  const backendDetail = error.kind === "INTELLIGENCE" ? error.field("detail") : null
  return {
    code: error.code,
    kind: error.kind,
    message: backendDetail ?? known ?? `That request was refused (${error.code}).`,
    remedy: error.remedy,
  }
}

/**
 * `/v1/customers/*` — identity, as NQ-FIN holds it.
 *
 * Every shape here was read from `NQ-FIN@4fd17ec`
 * (`src/nqfin/api/routers/customers.py`). Nothing is anticipated: three
 * journeys the UI will eventually want — resend verification, change password
 * while signed in, and sign-out-everywhere — have no route and therefore have
 * no function below. Their absence is recorded in the worksheet, not papered
 * over with a stub.
 */
import { call, PREFIX } from "./server.ts"
import type { CallOptions, TransportDeps } from "./server.ts"

/* ---------------- wire types ---------------- */

export type MembershipTier = "free" | "fan_premium" | "professional" | "enterprise"
export type AccountStatus = "pending_verification" | "active" | "suspended" | "closed"

/** `CustomerOut` — customers.py:409-419. */
export interface CustomerOut {
  readonly customer_id: string
  readonly email: string
  readonly display_name: string
  readonly status: AccountStatus
  readonly verified: boolean
  readonly membership_tier: MembershipTier
  /** Backend capability names. NOT the frontend `Capability` vocabulary — the
   *  two share no values today (worksheet §1, B6). Do not compare them without
   *  a mapping. */
  readonly capabilities: readonly string[]
  /** Required by every audited mutation except `/rights/decide`. The only
   *  place this token can be obtained is `/customers/me` and login. */
  readonly csrf_token: string
}

/** `SessionOut` — customers.py:819. */
export interface SessionOut {
  readonly session_id: string
  readonly device_label: string
  readonly created_at: string
  readonly expires_at: string
  readonly current_session: boolean
  readonly revoked_at: string | null
}

/** Signup and password-reset-request both answer with a delivery posture
 *  rather than a session — deliberately, so neither confirms an address
 *  exists. */
export interface DeliveryOutcome {
  readonly status: string
}

/* ---------------- endpoints ---------------- */

export function signup(
  body: { email: string; password: string; display_name?: string },
  deps: TransportDeps,
): Promise<DeliveryOutcome> {
  return call<DeliveryOutcome>(`${PREFIX}/customers/signup`, { method: "POST", body }, deps)
}

export function verifyEmail(token: string, deps: TransportDeps): Promise<{ status: string }> {
  return call<{ status: string }>(`${PREFIX}/customers/verify-email`, { method: "POST", body: { token } }, deps)
}

/**
 * Sign in.
 *
 * `collectCookies` is not optional in practice: the backend's `Set-Cookie` is
 * the session, and a caller that does not relay it has authenticated nobody.
 */
export function login(
  body: { email: string; password: string },
  collectCookies: string[],
  deps: TransportDeps,
): Promise<CustomerOut> {
  return call<CustomerOut>(`${PREFIX}/customers/login`, { method: "POST", body, collectCookies }, deps)
}

export function logout(csrf: string, collectCookies: string[], deps: TransportDeps): Promise<{ status: string }> {
  return call<{ status: string }>(`${PREFIX}/customers/logout`, { method: "POST", csrf, collectCookies }, deps)
}

export function requestPasswordReset(email: string, deps: TransportDeps): Promise<DeliveryOutcome> {
  return call<DeliveryOutcome>(
    `${PREFIX}/customers/password-reset/request`,
    { method: "POST", body: { email } },
    deps,
  )
}

export function confirmPasswordReset(
  token: string,
  password: string,
  deps: TransportDeps,
): Promise<{ status: string }> {
  return call<{ status: string }>(
    `${PREFIX}/customers/password-reset/confirm`,
    { method: "POST", body: { token, password } },
    deps,
  )
}

export function me(deps: TransportDeps): Promise<CustomerOut> {
  return call<CustomerOut>(`${PREFIX}/customers/me`, {}, deps)
}

/**
 * The member's sessions.
 *
 * Every row will read as an unknown device until the backend records a user
 * agent at login (`customers.py:686-688`) — the capability register marks this
 * PARTIAL so a surface can say so rather than implying the device is genuinely
 * unidentifiable.
 */
export function sessions(deps: TransportDeps): Promise<SessionOut[]> {
  return call<SessionOut[]>(`${PREFIX}/customers/sessions`, {}, deps)
}

export function revokeSession(sessionId: string, csrf: string, deps: TransportDeps): Promise<{ status: string }> {
  const options: CallOptions = { method: "DELETE", csrf }
  return call<{ status: string }>(
    `${PREFIX}/customers/sessions/${encodeURIComponent(sessionId)}`,
    options,
    deps,
  )
}

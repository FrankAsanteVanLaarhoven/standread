/**
 * The viewer envelope — who is asking, and how sure are we.
 *
 * The distinction this module exists to preserve: **"signed out" and "we could
 * not tell" are different answers.** The frontend's current session layer
 * collapses them — `lib/session.ts:56-58` and `:70-72` swallow every error and
 * downgrade to free, and `lib/auth.ts:9` serves every visitor as anonymous when
 * the secret is missing. That is fail-open, and it means a backend outage
 * silently presents as a signed-out free user with a working UI.
 *
 * `readViewer` returns a three-state result instead. A caller that wants to
 * render a signed-out page must match on ANONYMOUS specifically; UNAVAILABLE is
 * an outage and should say so.
 */
import { NqFinApiError } from "./errors.ts"
import type { CustomerOut } from "./customers.ts"
import { me } from "./customers.ts"
import type { TransportDeps } from "./server.ts"

export type Viewer =
  | { readonly state: "ANONYMOUS" }
  | { readonly state: "AUTHENTICATED"; readonly customer: CustomerOut }
  /** The backend could not be asked, or refused to answer. NOT signed out. */
  | { readonly state: "UNAVAILABLE"; readonly code: string; readonly message: string }

/**
 * Ask NQ-FIN who this is.
 *
 * Only an explicit "not authenticated" becomes ANONYMOUS. Everything else —
 * unreachable, timeout, 5xx, misconfiguration — becomes UNAVAILABLE, because a
 * transport failure is not evidence about the member.
 */
export async function readViewer(deps: TransportDeps): Promise<Viewer> {
  try {
    return { state: "AUTHENTICATED", customer: await me(deps) }
  } catch (error) {
    if (error instanceof NqFinApiError) {
      if (error.code === "NOT_AUTHENTICATED" || error.code === "SESSION_REVOKED" || error.status === 401) {
        return { state: "ANONYMOUS" }
      }
      return { state: "UNAVAILABLE", code: error.code, message: error.message }
    }
    throw error
  }
}

/**
 * Whether the backend granted a named capability.
 *
 * Takes a BACKEND capability name. It is not interchangeable with the
 * frontend's `Capability` union in `lib/tiers.ts` — the two vocabularies share
 * no values at `4fd17ec` (worksheet B6), and no mapping table exists in either
 * repository. Passing a frontend name here returns false for the wrong reason,
 * so callers must not guess a translation; INT-4 is where the canonical
 * vocabulary gets decided.
 */
export function hasBackendCapability(viewer: Viewer, backendCapability: string): boolean {
  return viewer.state === "AUTHENTICATED" && viewer.customer.capabilities.includes(backendCapability)
}

/**
 * The CSRF token for a mutation, or null.
 *
 * Null means "do not attempt the mutation", not "attempt it without a token" —
 * the backend will reject an unaccompanied write on every route that requires
 * one, and retrying without it merely consumes rate limit.
 */
export function csrfToken(viewer: Viewer): string | null {
  return viewer.state === "AUTHENTICATED" ? viewer.customer.csrf_token : null
}

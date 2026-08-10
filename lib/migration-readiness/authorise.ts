/**
 * Who may ask for a readiness report.
 * -----------------------------------
 * Nobody, unless they present the operator token. Not admins, not the signed-in
 * member, not a tier — this route exists for a migration operator and its
 * audience is one person with a secret, so membership state is not consulted at
 * all.
 *
 * EVERY REFUSAL IS 404. A 401 or 403 confirms the route exists, and the route's
 * existence is itself the interesting fact: it tells a prober that this
 * deployment holds a legacy identity store worth reporting on. An unauthorised
 * caller should not be able to distinguish this path from any other path that
 * does not exist.
 *
 * Dependency-free so the comparison and the refusal rules are testable without
 * a Next request.
 */
import { timingSafeEqual } from "node:crypto"

export const TOKEN_ENV = "MIGRATION_READINESS_TOKEN"

/**
 * The standard header, deliberately.
 *
 * A custom header would work identically, but logging and CDN infrastructure
 * special-cases `Authorization` and redacts it; an `x-…-token` header is
 * ordinarily recorded in full. For an operator credential that reaches a
 * legacy identity store, "the platform already knows not to log this" is worth
 * more than the freedom to name the header.
 */
export const AUTHORIZATION_HEADER = "authorization"

/**
 * Matched against the raw header, not a trimmed copy, and with `(.*)` rather
 * than `(.+)`.
 *
 * Trimming first and requiring one character made `Bearer ` fail at the match
 * instead of at the empty-token check — which left that check unreachable, and
 * an unreachable guard is one a mutation test cannot kill. Leading whitespace
 * is absorbed here so the empty case reaches the length test below.
 */
const BEARER = /^[ \t]*Bearer[ \t]+(.*)$/i

/**
 * The token from an `Authorization: Bearer <token>` header, or null.
 *
 * Null for a missing header, a different scheme, a bare token with no scheme,
 * and an empty token after the scheme. Every one of those becomes the same 404
 * upstream, so this returns null rather than distinguishing them.
 *
 * The scheme match is case-insensitive because RFC 7235 defines auth schemes
 * that way; the token itself is compared exactly.
 */
export function bearerToken(headerValue: string | null): string | null {
  if (!headerValue) return null
  const match = BEARER.exec(headerValue)
  if (!match) return null
  const token = match[1].trim()
  return token.length > 0 ? token : null
}

/**
 * Constant-time equality.
 *
 * `timingSafeEqual` throws on a length mismatch, which would leak the token's
 * length through the difference between "threw" and "returned false". Both
 * sides are hashed to a fixed width first, so every comparison is over equal
 * lengths and takes the same time regardless of input.
 */
export function tokensMatch(presented: string, expected: string): boolean {
  if (!presented || !expected) return false
  const a = Buffer.from(presented, "utf8")
  const b = Buffer.from(expected, "utf8")
  if (a.length !== b.length) {
    // Still do a comparison of equal length so the mismatch costs the same as a
    // wrong-but-same-length token.
    const pad = Buffer.alloc(Math.max(a.length, b.length))
    const aPad = Buffer.alloc(pad.length)
    const bPad = Buffer.alloc(pad.length)
    a.copy(aPad)
    b.copy(bPad)
    timingSafeEqual(aPad, bPad)
    return false
  }
  return timingSafeEqual(a, b)
}

export type Refusal =
  | { readonly ok: false; readonly reason: "NO_TOKEN_CONFIGURED" }
  | { readonly ok: false; readonly reason: "NO_HASH_KEY_CONFIGURED" }
  | { readonly ok: false; readonly reason: "NO_TOKEN_PRESENTED" }
  | { readonly ok: false; readonly reason: "TOKEN_MISMATCH" }
export type Authorisation = { readonly ok: true; readonly hashKey: string } | Refusal

/**
 * Decide whether this request may proceed.
 *
 * A deployment that has not configured the feature refuses exactly as loudly as
 * one presented with a wrong token — which is to say, not at all. The caller
 * turns every refusal into the same 404; the `reason` exists for a server-side
 * log, never for the response.
 */
export function authorise(
  presentedToken: string | null,
  env: Record<string, string | undefined> = process.env,
): Authorisation {
  const expected = env[TOKEN_ENV]?.trim()
  const hashKey = env.MIGRATION_READINESS_HASH_KEY?.trim()

  // Both secrets are required. Without the hash key the report could only
  // identify accounts by raw id, and this feature does not have that mode.
  if (!expected) return { ok: false, reason: "NO_TOKEN_CONFIGURED" }
  if (!hashKey) return { ok: false, reason: "NO_HASH_KEY_CONFIGURED" }
  if (!presentedToken) return { ok: false, reason: "NO_TOKEN_PRESENTED" }
  if (!tokensMatch(presentedToken, expected)) return { ok: false, reason: "TOKEN_MISMATCH" }

  return { ok: true, hashKey }
}

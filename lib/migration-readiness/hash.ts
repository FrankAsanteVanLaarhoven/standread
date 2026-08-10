/**
 * Pseudonymous identity for a legacy Better Auth user.
 * ----------------------------------------------------
 * A migration-readiness report has to be able to say "these three accounts are
 * the ones that matter" and "this is the same account you saw last week"
 * without ever emitting an address. A stable keyed hash of the user id does
 * both: it is comparable across runs and it is not reversible to anything
 * without the key.
 *
 * KEY SEPARATION IS THE POINT. Three secrets, three jobs, no sharing:
 *
 *   BETTER_AUTH_SECRET            signs sessions — Better Auth's authority
 *   MIGRATION_READINESS_TOKEN     authorises the readiness route
 *   MIGRATION_READINESS_HASH_KEY  derives this pseudonym
 *
 * Deriving the pseudonym from `BETTER_AUTH_SECRET` would tie a reporting
 * identifier to session-signing authority, so rotating the session secret —
 * an ordinary security action — would silently renumber every account in the
 * report and destroy the ability to compare two runs. It would also mean a
 * report leaked more about the signing key than a report should.
 *
 * HMAC rather than a bare digest: `sha256(key + id)` is length-extendable and
 * invites the key to be treated as a salt. HMAC is the construction designed
 * for keyed authentication of a message.
 *
 * Dependency-free (only `node:crypto`) so it is testable with
 * `node --experimental-strip-types --test`, the same reasoning as
 * `lib/contracts/invariants.ts`.
 */
import { createHmac } from "node:crypto"

export const HASH_KEY_ENV = "MIGRATION_READINESS_HASH_KEY"

export class MissingHashKeyError extends Error {
  readonly code = "MIGRATION_READINESS_HASH_KEY_MISSING"

  constructor() {
    super(
      `${HASH_KEY_ENV} is not set. The readiness report will not fall back to another ` +
        "secret, and will not emit raw user ids instead.",
    )
    this.name = "MissingHashKeyError"
  }
}

/**
 * A stable pseudonym for one legacy user.
 *
 * Same user + same key → same hash, for as long as the key lives. Different
 * key → unrelated hash, which is what makes the pseudonym revocable.
 */
export function legacyUserHash(userId: string, hashKey: string): string {
  if (!hashKey) throw new MissingHashKeyError()
  return createHmac("sha256", hashKey).update(userId, "utf8").digest("hex")
}

/**
 * The configured key, or a refusal.
 *
 * Never defaults, never falls back to `BETTER_AUTH_SECRET`, never degrades to
 * emitting raw ids. A readiness report that cannot pseudonymise is a report
 * that must not run.
 */
export function requireHashKey(env: Record<string, string | undefined> = process.env): string {
  const key = env[HASH_KEY_ENV]?.trim()
  if (!key) throw new MissingHashKeyError()
  return key
}

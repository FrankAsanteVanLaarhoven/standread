/**
 * What the readiness report concludes, and why.
 * ---------------------------------------------
 * One decision: does the existing Better Auth store contain accounts worth
 * carrying into NQ-FIN, or can identity be cut over cleanly?
 *
 * The hard part is not counting rows. It is that the operator's own smoke
 * testing produces accounts which look exactly like real ones — they sign up,
 * hold a session, complete a profile — so a naive "has any evidence of use"
 * test reports MIGRATION_REQUIRED for rows somebody created ten minutes ago
 * while checking that login worked, and permanent binding machinery gets built
 * for them.
 *
 * Age alone is not enough to separate them either, which is why ADJUDICATE is
 * narrow: a recent account still counts as real the moment it shows something a
 * throwaway test would not bother to produce.
 *
 * Dependency-free so it is directly testable.
 */

export type Verdict = "CLEAN_CUTOVER" | "ADJUDICATE" | "MIGRATION_REQUIRED"

/** One legacy user, reduced to the facts the decision turns on. */
export interface LegacyUserFacts {
  readonly legacyUserHash: string
  /** Whether the account was created inside the recency window. */
  readonly recent: boolean
  readonly emailVerified: boolean
  readonly activeSessionCount: number
  /** Frontend tier vocabulary: "free" | "pro" | "enterprise". */
  readonly tier: string
  readonly onboardingComplete: boolean
  readonly role: string
  /** How many profile rows claim this user. More than one is an integrity fault. */
  readonly profileRowCount: number
}

/**
 * Evidence that an account is real regardless of how recently it was created.
 *
 * Each of these costs a person something a smoke test does not pay:
 *
 *   emailVerified        somebody proved control of a mailbox;
 *   activeSessionCount   somebody is signed in right now;
 *   tier !== "free"      somebody selected a paid tier.
 *
 * An operator checking that signup works produces none of them.
 */
export function hasStrongEvidence(u: LegacyUserFacts): boolean {
  return u.emailVerified || u.activeSessionCount > 0 || u.tier !== "free"
}

/**
 * Evidence that somebody did *something*, without proving they are real.
 *
 * Completing onboarding or picking a non-default role is exactly what an
 * operator does while exercising the sign-up flow, so on a recent account it
 * earns ADJUDICATE and a human decision — never an automatic verdict in either
 * direction.
 */
export function hasWeakEvidence(u: LegacyUserFacts): boolean {
  return u.onboardingComplete || (u.role !== "" && u.role !== "fan")
}

/** An account carrying any evidence of use at all. */
export function isMeaningful(u: LegacyUserFacts): boolean {
  return hasStrongEvidence(u) || hasWeakEvidence(u)
}

/**
 * More than one profile row claims a single user.
 *
 * `profile.userId` carries no foreign key and no uniqueness constraint — the
 * schema says so deliberately (`lib/db/schema.ts`) — so nothing prevents two
 * rows disagreeing about a member's tier, role and onboarding state. A join
 * that silently takes whichever row the planner returned first would decide a
 * migration on an arbitrary answer.
 */
export function hasDuplicateProfileBinding(u: LegacyUserFacts): boolean {
  return u.profileRowCount > 1
}

export interface ReadinessSummary {
  readonly totalUsers: number
  readonly meaningfulUsers: number
  /** Meaningful AND outside the recency window — the unambiguous ones. */
  readonly establishedMeaningfulUsers: number
  /** Meaningful, recent, and carrying strong evidence — also unambiguous. */
  readonly recentStrongUsers: number
  /** Meaningful, recent, weak evidence only — the ones a human must judge. */
  readonly adjudicateUsers: number
  readonly duplicateProfileBindings: number
  readonly verdict: Verdict
  readonly reasons: readonly string[]
}

/**
 * The decision.
 *
 * Order matters. Integrity faults are considered before the count, because a
 * store whose profile rows contradict each other cannot support a confident
 * CLEAN_CUTOVER no matter how few accounts it holds — the counts themselves are
 * the thing in doubt.
 */
export function summarise(users: readonly LegacyUserFacts[]): ReadinessSummary {
  const meaningful = users.filter(isMeaningful)
  const established = meaningful.filter((u) => !u.recent)
  const recentStrong = meaningful.filter((u) => u.recent && hasStrongEvidence(u))
  const adjudicate = meaningful.filter((u) => u.recent && !hasStrongEvidence(u))
  const duplicates = users.filter(hasDuplicateProfileBinding)

  const reasons: string[] = []
  let verdict: Verdict

  if (duplicates.length > 0) {
    // Never CLEAN_CUTOVER while the store contradicts itself. Escalate rather
    // than resolve: picking a winning profile row is a data decision, and this
    // report exists to inform one, not to make it.
    verdict = established.length > 0 || recentStrong.length > 0 ? "MIGRATION_REQUIRED" : "ADJUDICATE"
    reasons.push(
      `${duplicates.length} user(s) have more than one profile row; tier, role and onboarding ` +
        "state are contradictory for them and no row was chosen",
    )
  } else if (established.length > 0 || recentStrong.length > 0) {
    verdict = "MIGRATION_REQUIRED"
  } else if (adjudicate.length > 0) {
    verdict = "ADJUDICATE"
  } else {
    verdict = "CLEAN_CUTOVER"
  }

  if (established.length > 0) {
    reasons.push(`${established.length} established account(s) with evidence of real use`)
  }
  if (recentStrong.length > 0) {
    reasons.push(
      `${recentStrong.length} recent account(s) that are verified, signed in, or on a paid tier — ` +
        "recency does not make these ambiguous",
    )
  }
  if (adjudicate.length > 0) {
    reasons.push(
      `${adjudicate.length} recent account(s) with onboarding activity only — indistinguishable ` +
        "from operator smoke tests without a human",
    )
  }
  if (reasons.length === 0) {
    reasons.push("no account carries evidence of use")
  }

  return {
    totalUsers: users.length,
    meaningfulUsers: meaningful.length,
    establishedMeaningfulUsers: established.length,
    recentStrongUsers: recentStrong.length,
    adjudicateUsers: adjudicate.length,
    duplicateProfileBindings: duplicates.length,
    verdict,
    reasons,
  }
}

import "server-only"

/**
 * Reading the legacy identity store, without reading anything personal.
 * --------------------------------------------------------------------
 * Three narrow selects, assembled in application code. Deliberately NOT a
 * `LEFT JOIN profile`: `profile.userId` has no foreign key and no uniqueness
 * constraint (`lib/db/schema.ts` says so by design), so a join emits one row
 * per profile row and a user with two profiles is counted twice — inflating
 * `meaningfulUsers`, duplicating a `legacyUserHash`, and letting the planner's
 * row order decide which contradictory tier wins.
 *
 * Building the report from the user list instead makes "one row per Better Auth
 * user" true by construction rather than true if the SQL is right.
 *
 * WHAT IS NEVER SELECTED. No `email`, no `password`, no `accessToken`,
 * `refreshToken` or `idToken`, no `verification.value`, no `session.token`.
 * Not filtered out on the way to the response — never fetched. A column that is
 * never read cannot leak through a logger, an error message, or a future
 * serialisation change. `query.test.ts` asserts this against the source.
 */
import { eq, sql } from "drizzle-orm"

import { db } from "@/lib/db"
import { profile, session, user } from "@/lib/db/schema"
import { legacyUserHash } from "./hash"
import type { LegacyUserFacts } from "./verdict"

/** Accounts created inside this window are "recent" — plausibly smoke tests. */
export const RECENCY_WINDOW_MS = 24 * 60 * 60 * 1000

/**
 * The columns this module reads, named explicitly.
 *
 * Exported so a test can assert the set rather than infer it, and so a reviewer
 * can see the whole surface without reading the query.
 */
export const SELECTED_COLUMNS = [
  "user.id",
  "user.emailVerified",
  "user.createdAt",
  "profile.userId",
  "profile.tier",
  "profile.role",
  "profile.onboardingComplete",
  "session.userId",
  "session.expiresAt",
] as const

export interface ReadinessQueryResult {
  readonly users: LegacyUserFacts[]
  readonly generatedAt: string
}

export async function loadLegacyUserFacts(
  hashKey: string,
  now: Date = new Date(),
): Promise<ReadinessQueryResult> {
  const cutoff = new Date(now.getTime() - RECENCY_WINDOW_MS)

  const [userRows, profileRows, sessionRows] = await Promise.all([
    db.select({ id: user.id, emailVerified: user.emailVerified, createdAt: user.createdAt }).from(user),
    db
      .select({
        userId: profile.userId,
        tier: profile.tier,
        role: profile.role,
        onboardingComplete: profile.onboardingComplete,
      })
      .from(profile),
    db
      .select({ userId: session.userId })
      .from(session)
      .where(sql`${session.expiresAt} > ${now}`),
  ])

  const profilesByUser = new Map<string, typeof profileRows>()
  for (const row of profileRows) {
    const list = profilesByUser.get(row.userId) ?? []
    list.push(row)
    profilesByUser.set(row.userId, list)
  }

  const activeSessions = new Map<string, number>()
  for (const row of sessionRows) {
    activeSessions.set(row.userId, (activeSessions.get(row.userId) ?? 0) + 1)
  }

  const users: LegacyUserFacts[] = userRows.map((u) => {
    const profiles = profilesByUser.get(u.id) ?? []
    // With contradictory rows no tier is reported, because there is no answer.
    // `profileRowCount` carries the fault upward and the verdict escalates on
    // it; silently taking `profiles[0]` would hide the conflict behind a value
    // that looks authoritative.
    const single = profiles.length === 1 ? profiles[0] : null

    return {
      legacyUserHash: legacyUserHash(u.id, hashKey),
      recent: u.createdAt instanceof Date ? u.createdAt > cutoff : false,
      emailVerified: Boolean(u.emailVerified),
      activeSessionCount: activeSessions.get(u.id) ?? 0,
      tier: single?.tier ?? "free",
      onboardingComplete: Boolean(single?.onboardingComplete),
      role: single?.role ?? "fan",
      profileRowCount: profiles.length,
    }
  })

  return { users, generatedAt: now.toISOString() }
}

/**
 * Profile rows pointing at a user that no longer exists.
 *
 * Separate from the per-user counts because an orphan has no user to attach to,
 * and it is the shape that lets a deleted account's paid tier be inherited by a
 * reused id. Reported so a migration cannot be planned around a user list that
 * silently omits them.
 */
export async function countOrphanedProfiles(): Promise<number> {
  const rows = await db
    .select({ userId: profile.userId })
    .from(profile)
    .leftJoin(user, eq(user.id, profile.userId))
    .where(sql`${user.id} is null`)
  return rows.length
}

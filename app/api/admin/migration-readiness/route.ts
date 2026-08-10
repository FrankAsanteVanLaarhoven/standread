import { NextResponse } from "next/server"

import { AUTHORIZATION_HEADER, authorise, bearerToken } from "@/lib/migration-readiness/authorise"
import { countOrphanedProfiles, loadLegacyUserFacts } from "@/lib/migration-readiness/query"
import { summarise } from "@/lib/migration-readiness/verdict"

/**
 * AUTH-1 migration readiness.
 *
 * Answers one question — does the legacy Better Auth store hold accounts worth
 * migrating — from inside the deployment that already holds the credential, so
 * nobody has to move a database URL somewhere it does not belong.
 *
 * Authenticated by `Authorization: Bearer <MIGRATION_READINESS_TOKEN>`. No
 * session, tier or membership state is consulted — the audience is one operator
 * holding one secret.
 *
 * Every refusal is a 404, including a deployment that has not configured the
 * feature. See `authorise.ts`: the existence of this route is itself a
 * disclosure.
 *
 * The response carries pseudonyms and counts. No address, no token, no secret,
 * and nothing that could be joined back to a person without the hash key.
 */

/** Reads a live store; a cached readiness report is a wrong readiness report. */
export const dynamic = "force-dynamic"

function notFound(): NextResponse {
  // Byte-identical to any other 404 this app would produce.
  return new NextResponse(null, { status: 404 })
}

export async function GET(req: Request): Promise<NextResponse> {
  const decision = authorise(bearerToken(req.headers.get(AUTHORIZATION_HEADER)))
  if (!decision.ok) {
    // Reason stays server-side. It distinguishes "not configured" from "wrong
    // token" for an operator reading logs, and distinguishes nothing at all for
    // the caller.
    console.warn(`[migration-readiness] refused: ${decision.reason}`)
    return notFound()
  }

  try {
    const { users, generatedAt } = await loadLegacyUserFacts(decision.hashKey)
    const summary = summarise(users)
    const orphanedProfiles = await countOrphanedProfiles()

    const res = NextResponse.json(
      {
        generatedAt,
        summary,
        orphanedProfiles,
        // One entry per meaningful account, pseudonymous. Enough for a human to
        // recognise their own smoke tests; not enough to identify anybody.
        accounts: users
          .filter((u) => summary.meaningfulUsers > 0)
          .filter(
            (u) =>
              u.emailVerified ||
              u.activeSessionCount > 0 ||
              u.tier !== "free" ||
              u.onboardingComplete ||
              u.profileRowCount > 1,
          )
          .map((u) => ({
            legacyUserHash: u.legacyUserHash,
            recent: u.recent,
            emailVerified: u.emailVerified,
            activeSessionCount: u.activeSessionCount,
            tier: u.tier,
            role: u.role,
            onboardingComplete: u.onboardingComplete,
            profileRowCount: u.profileRowCount,
          })),
      },
      { status: 200 },
    )
    // A migration report must never sit in a shared cache or a browser's disk.
    res.headers.set("Cache-Control", "private, no-store")
    return res
  } catch (error) {
    // Including the failure text would risk echoing a connection string.
    console.error("[migration-readiness] report failed", error)
    return new NextResponse(null, { status: 500 })
  }
}

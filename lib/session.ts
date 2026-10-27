import "server-only"

import { auth, isAuthConfigured } from "@/lib/auth"
import { db } from "@/lib/db"
import { profile } from "@/lib/db/schema"
import { readSeat } from "@/lib/seat-store"
import type { Tier } from "@/lib/tiers"
import { eq } from "drizzle-orm"
import { headers } from "next/headers"

export interface SessionInfo {
  authed: boolean
  configured: boolean
  userId: string | null
  name: string | null
  email: string | null
  tier: Tier
  role: string
  onboardingComplete: boolean
  /**
   * True when we could not determine who this is, as distinct from having
   * determined that nobody is signed in.
   *
   * "Signed out" and "we could not tell" are different answers, and collapsing
   * them means a backend outage renders as a working signed-out interface. A
   * surface that shows a sign-in prompt for the first is misleading for the
   * second, and the member is left wondering why their session vanished.
   */
  unavailable: boolean
}

/** Anonymous/free visitor default — nobody is signed in, and we know that. */
const ANON: SessionInfo = {
  authed: false,
  configured: isAuthConfigured,
  userId: null,
  name: null,
  email: null,
  tier: "free",
  role: "fan",
  onboardingComplete: false,
  unavailable: false,
}

/** We could not reach the session store. Not the same as signed out. */
const UNAVAILABLE: SessionInfo = { ...ANON, unavailable: true }

/**
 * Resolve the current visitor's session + tier for server components.
 *
 * Never throws, but no longer answers every failure with "anonymous". Only an
 * absent session is anonymous; an unreachable session store is `unavailable`,
 * so a caller can tell an outage from a signed-out visitor instead of rendering
 * the second when the first is true.
 */
export async function getSessionInfo(): Promise<SessionInfo> {
  if (!isAuthConfigured) return ANON

  try {
    const session = await auth.api.getSession({ headers: await headers() })
    // Reached the store, and it says nobody is signed in. That is an answer.
    if (!session?.user) return ANON

    let role = "fan"
    let onboardingComplete = false
    try {
      const rows = await db.select().from(profile).where(eq(profile.userId, session.user.id)).limit(1)
      if (rows.length > 0) {
        const p = rows[0]
        role = p.role ?? "fan"
        onboardingComplete = p.onboardingComplete
      }
    } catch {
      // profile table not reachable — role stays fan
    }
    // Same row the account page reads. A missing seat is Supporter.
    const tier = await readSeat(session.user.id)

    return {
      authed: true,
      configured: true,
      userId: session.user.id,
      name: session.user.name ?? null,
      email: session.user.email ?? null,
      tier,
      role,
      onboardingComplete,
      unavailable: false,
    }
  } catch {
    // The store could not be reached. Previously this returned ANON, which
    // presented an outage as a signed-out visitor with a working interface.
    return UNAVAILABLE
  }
}

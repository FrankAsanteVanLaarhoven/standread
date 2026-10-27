import "server-only"

import { auth, isAuthConfigured } from "@/lib/auth"
import { db } from "@/lib/db"
import { profile } from "@/lib/db/schema"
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
}

/** Anonymous/free visitor default. */
const ANON: SessionInfo = {
  authed: false,
  configured: isAuthConfigured,
  userId: null,
  name: null,
  email: null,
  tier: "free",
  role: "fan",
  onboardingComplete: false,
}

/**
 * Resolve the current visitor's session + tier for server components.
 * Never throws — when auth is unconfigured or no session exists, returns a
 * free anonymous visitor so the app stays fully browseable.
 */
export async function getSessionInfo(): Promise<SessionInfo> {
  if (!isAuthConfigured) return ANON

  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return ANON

    let tier: Tier = "free"
    let role = "fan"
    let onboardingComplete = false
    try {
      const rows = await db.select().from(profile).where(eq(profile.userId, session.user.id)).limit(1)
      if (rows.length > 0) {
        const p = rows[0]
        tier = (p.tier as Tier) ?? "free"
        role = p.role ?? "fan"
        onboardingComplete = p.onboardingComplete
      }
    } catch {
      // profile table not reachable — treat as free but authed
    }

    return {
      authed: true,
      configured: true,
      userId: session.user.id,
      name: session.user.name ?? null,
      email: session.user.email ?? null,
      tier,
      role,
      onboardingComplete,
    }
  } catch {
    return ANON
  }
}

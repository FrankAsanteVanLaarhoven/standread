"use server"

import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { profile } from "@/lib/db/schema"
import { type IntentAnswers, type Tier, TIERS } from "@/lib/tiers"
import { eq } from "drizzle-orm"
import { headers } from "next/headers"
import { revalidatePath } from "next/cache"

async function getUserId() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) throw new Error("Unauthorized")
  return session.user.id
}

export interface ProfileData {
  tier: Tier
  role: string
  orgName: string | null
  purpose: string | null
  useCases: string[]
  onboardingComplete: boolean
}

function isTier(v: string): v is Tier {
  return v === "free" || v === "pro" || v === "enterprise"
}

/** Read the current user's profile, creating a default free profile if none. */
export async function getMyProfile(): Promise<ProfileData> {
  const userId = await getUserId()
  const rows = await db.select().from(profile).where(eq(profile.userId, userId)).limit(1)

  if (rows.length === 0) {
    const id = crypto.randomUUID()
    await db.insert(profile).values({ id, userId, tier: "free", role: "fan" })
    return { tier: "free", role: "fan", orgName: null, purpose: null, useCases: [], onboardingComplete: false }
  }

  const p = rows[0]
  const tier = isTier(p.tier) ? p.tier : "free"
  return {
    tier,
    role: p.role,
    orgName: p.orgName,
    purpose: p.purpose,
    useCases: p.useCases ? (JSON.parse(p.useCases) as string[]) : [],
    onboardingComplete: p.onboardingComplete,
  }
}

/**
 * Persist the pre-signup questionnaire + chosen tier. Any tier is allowed —
 * affordability is the only gate, so we never block the selection here.
 */
export async function completeOnboarding(input: {
  answers: IntentAnswers
  tier: Tier
}): Promise<{ ok: true }> {
  const userId = await getUserId()
  const tier = isTier(input.tier) ? input.tier : "free"
  const role = input.answers.role ?? "fan"

  const existing = await db.select().from(profile).where(eq(profile.userId, userId)).limit(1)
  const values = {
    tier,
    role,
    orgName: input.answers.orgName || null,
    purpose: input.answers.purpose || null,
    useCases: JSON.stringify(input.answers.useCases ?? []),
    onboardingComplete: true,
    updatedAt: new Date(),
  }

  if (existing.length === 0) {
    await db.insert(profile).values({ id: crypto.randomUUID(), userId, ...values })
  } else {
    await db.update(profile).set(values).where(eq(profile.userId, userId))
  }

  revalidatePath("/")
  return { ok: true }
}

/** Change tier from the account portal. Affordability is the only gate. */
export async function changeTier(tier: Tier): Promise<{ ok: true }> {
  const userId = await getUserId()
  if (!isTier(tier)) throw new Error("Invalid tier")

  const existing = await db.select().from(profile).where(eq(profile.userId, userId)).limit(1)
  if (existing.length === 0) {
    await db.insert(profile).values({ id: crypto.randomUUID(), userId, tier, role: "fan", onboardingComplete: true })
  } else {
    await db.update(profile).set({ tier, updatedAt: new Date() }).where(eq(profile.userId, userId))
  }
  revalidatePath("/")
  return { ok: true }
}

/** Human-readable tier name for display. */
export async function tierName(tier: Tier): Promise<string> {
  return TIERS[tier].name
}

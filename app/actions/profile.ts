"use server"

import { auth } from "@/lib/auth"
import { db } from "@/lib/db"
import { profile } from "@/lib/db/schema"
import { readSeat } from "@/lib/seat-store"
import { assertProfileTierChangeAllowed, isTier } from "@/lib/tier-authority"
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

/**
 * Read the current user's profile, creating a default free profile if none.
 * `tier` in the result is the seat (`standread_seat`), not `profile.tier`.
 */
export async function getMyProfile(): Promise<ProfileData> {
  const userId = await getUserId()
  const rows = await db.select().from(profile).where(eq(profile.userId, userId)).limit(1)
  const tier = await readSeat(userId)

  if (rows.length === 0) {
    const id = crypto.randomUUID()
    await db.insert(profile).values({ id, userId, tier: "free", role: "fan" })
    return { tier, role: "fan", orgName: null, purpose: null, useCases: [], onboardingComplete: false }
  }

  const p = rows[0]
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
 * Persist the pre-signup questionnaire + chosen tier. Free only.
 *
 * This docstring used to say "any tier is allowed — affordability is the only
 * gate, so we never block the selection here." That was the second self-service
 * path onto the paid tiers, and it outlived the first: `changeTier` was closed
 * while this one, reachable from the sign-up flow, still wrote whatever tier the
 * client submitted. A server action is an HTTP endpoint whether or not a button
 * calls it, so the sign-up form offering only free would not have closed it.
 *
 * The rule is the same one `changeTier` uses, from the same module. Two copies
 * of a commercial-authority rule is two answers to "may this person grant
 * themselves Pro", and the second one written is the one that drifts.
 *
 * Ordered so the refusal precedes the session lookup, matching `changeTier`: a
 * paid tier is refused whether or not the caller is signed in, and the refusal
 * is provable without standing up an authenticated session or a database.
 */
export async function completeOnboarding(input: {
  answers: IntentAnswers
  tier: Tier
}): Promise<{ ok: true }> {
  // Normalisation first, enforcement second, and they stay separate. An
  // unrecognised tier keeps its long-standing fallback to `free` — that is
  // input handling, not a commercial decision, and turning it into a throw
  // here would change onboarding behaviour that has nothing to do with this.
  const tier = isTier(input.tier) ? input.tier : "free"
  assertProfileTierChangeAllowed(tier)

  const userId = await getUserId()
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

/**
 * Set the profile tier. Free only.
 *
 * This action used to let anyone write `pro` or `enterprise` straight onto their
 * own profile row, which made the paid tiers self-service. The rule that forbids
 * it — and the reasoning behind the remaining `free` exemption — lives in
 * `lib/tier-authority.ts`, where it is provable without an HTTP request.
 */
export async function changeTier(tier: Tier): Promise<{ ok: true }> {
  // Argument checks first, before the session lookup. A paid tier is refused
  // whether or not the caller is signed in, and the refusal is then provable
  // without standing up an authenticated session.
  assertProfileTierChangeAllowed(tier)

  const userId = await getUserId()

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

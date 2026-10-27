"use server"

import { auth } from "@/lib/auth"
import { writeSeat } from "@/lib/seat-store"
import { isTier } from "@/lib/tier-authority"
import type { Tier } from "@/lib/tiers"
import { revalidatePath } from "next/cache"
import { headers } from "next/headers"

/**
 * Set the plan this server uses for the signed-in account.
 *
 * This does not write `profile.tier`. That column stays a preference, and
 * `changeTier` still refuses a paid value. No charge is taken.
 */
export async function chooseSeat(tier: string): Promise<{ ok: true; tier: Tier }> {
  if (!isTier(tier)) {
    throw new Error("Choose Supporter, Professional, or Enterprise.")
  }

  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) throw new Error("Sign in to choose a plan.")

  try {
    await writeSeat(session.user.id, tier)
  } catch {
    throw new Error("The plan did not save. Try again.")
  }

  revalidatePath("/account")
  revalidatePath("/app")
  return { ok: true, tier }
}

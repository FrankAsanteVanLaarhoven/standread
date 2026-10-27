import "server-only"

import { db, pool } from "@/lib/db"
import { standreadSeat } from "@/lib/db/schema"
import { planFromSeat } from "@/lib/seat"
import type { Tier } from "@/lib/tiers"

import { eq } from "drizzle-orm"

let ensuring: Promise<void> | null = null

/** Create the seat table once per process. Existing databases have no migration runner. */
export function ensureSeatTable(): Promise<void> {
  if (!ensuring) {
    ensuring = pool
      .query(
        `CREATE TABLE IF NOT EXISTS standread_seat (
          id text PRIMARY KEY,
          "userId" text NOT NULL UNIQUE,
          tier text NOT NULL DEFAULT 'free',
          "updatedAt" timestamp NOT NULL DEFAULT now()
        )`,
      )
      .then(() => undefined)
      .catch((error: unknown) => {
        ensuring = null
        throw error
      })
  }
  return ensuring
}

/** The plan the account page and the shell both use. A failure reads as Supporter. */
export async function readSeat(userId: string): Promise<Tier> {
  try {
    await ensureSeatTable()
    const rows = await db
      .select({ tier: standreadSeat.tier })
      .from(standreadSeat)
      .where(eq(standreadSeat.userId, userId))
      .limit(1)
    return planFromSeat(rows[0]?.tier)
  } catch {
    return "free"
  }
}

/** Store the plan this server uses. Does not write `profile.tier`. */
export async function writeSeat(userId: string, tier: Tier): Promise<void> {
  await ensureSeatTable()
  await db
    .insert(standreadSeat)
    .values({
      id: crypto.randomUUID(),
      userId,
      tier,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: standreadSeat.userId,
      set: { tier, updatedAt: new Date() },
    })
}

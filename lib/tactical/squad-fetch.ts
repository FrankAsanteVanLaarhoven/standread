import "server-only"

import { readSquadRows, type SquadPlayer } from "./lineup-board"

const API_KEY = process.env.THESPORTSDB_API_KEY?.trim() || "123"
const BASE = `https://www.thesportsdb.com/api/v1/json/${API_KEY}`

const OK_MS = 10 * 60 * 1000
const MISS_MS = 2 * 60 * 1000

const cache = new Map<string, { at: number; players: SquadPlayer[] | null }>()

/** One club's published squad. A failed lookup stays empty for a short while. */
export async function readClubSquad(clubId: string): Promise<SquadPlayer[] | null> {
  const hit = cache.get(clubId)
  if (hit && Date.now() - hit.at < (hit.players ? OK_MS : MISS_MS)) return hit.players
  try {
    const response = await fetch(`${BASE}/lookup_all_players.php?id=${encodeURIComponent(clubId)}`, {
      cache: "no-store",
    })
    if (!response.ok) {
      cache.set(clubId, { at: Date.now(), players: null })
      return null
    }
    const body = (await response.json()) as { player?: unknown }
    const players = readSquadRows(body.player)
    cache.set(clubId, { at: Date.now(), players })
    return players
  } catch {
    cache.set(clubId, { at: Date.now(), players: null })
    return null
  }
}

/**
 * Places published players on a formation.
 *
 * The spots are formation slots. They are not tracking coordinates.
 * A lineup player is included only when that lineup named them and they are
 * not marked as a substitute. A squad player is included only when the squad
 * list named them, they are still listed as active, and their position matches
 * an open slot. Squad number decides who fills a repeated position. A lineup
 * side with fewer than seven placed players is left alone. A squad side with
 * fewer than four placed players is left alone. No extra player is invented
 * to fill a slot.
 */
import { FORMATION_TEMPLATES, type PlayerToken, type TacticalScene } from "../contracts/index.ts"
import type { PublishedPlayer } from "../server/providers/lineup-read.ts"

const MINIMUM = 7
const SQUAD_MINIMUM = 4

export type SquadPlayer = {
  id: string
  name: string
  role: string | null
  number: string | null
  photo: string | null
  /** False when the squad row says the player has left. */
  active: boolean
}

function text(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const rendered = String(value)
    return rendered.trim() ? rendered : null
  }
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.toLowerCase() === "null") return null
  return trimmed
}

export function boardRole(role: string | null): PlayerToken["role"] | null {
  if (!role) return null
  const value = role.toLowerCase()
  if (
    value.includes("coach") ||
    value.includes("manager") ||
    value.includes("physio") ||
    value.includes("scout") ||
    value.includes("doctor")
  ) {
    return null
  }
  if (value.includes("keep") || value === "gk") return "GK"
  if (value.includes("back") || value.includes("def")) return "DF"
  if (value.includes("mid")) return "MF"
  if (value.includes("wing") || value.includes("forward") || value.includes("strik") || value === "fw") return "FW"
  return null
}

function formationId(raw: string | null, fallback: string): string {
  if (!raw) return fallback
  const cleaned = raw.trim().replace(/[–—]/g, "-").replace(/\s+/g, "")
  return FORMATION_TEMPLATES.some((item) => item.id === cleaned) ? cleaned : fallback
}

function squadNumber(raw: string | null): number | null {
  if (!raw) return null
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 1 || value > 99) return null
  return value
}

function httpsPhoto(raw: string | null): string | null {
  if (!raw || !raw.startsWith("https://")) return null
  return raw
}

function placeSide(
  players: readonly PublishedPlayer[],
  team: "home" | "away",
  teamId: string,
  formation: string,
  fixtureId: string,
): PlayerToken[] | null {
  const starters = players.filter((player) => player.side === team && !player.substitute && player.name.trim())
  if (starters.length < MINIMUM) return null
  const template = FORMATION_TEMPLATES.find((item) => item.id === formation) ?? FORMATION_TEMPLATES[0]
  const open = template.slots.map((_, index) => index)
  const chosen: { player: PublishedPlayer; slot: number }[] = []

  const take = (player: PublishedPlayer, slot: number) => {
    const at = open.indexOf(slot)
    if (at === -1) return false
    open.splice(at, 1)
    chosen.push({ player, slot })
    return true
  }

  const waiting: PublishedPlayer[] = []
  for (const player of starters) {
    const role = boardRole(player.role)
    const slot = role == null ? -1 : open.find((index) => template.slots[index].role === role)
    if (slot == null || slot < 0 || !take(player, slot)) waiting.push(player)
  }
  for (const player of waiting) {
    if (open.length === 0) break
    take(player, open[0])
  }

  return chosen.map(({ player, slot }) => {
    const spot = template.slots[slot]
    const x = team === "home" ? spot.x : 100 - spot.x
    const y = team === "home" ? spot.y : 100 - spot.y
    const number = squadNumber(player.number)
    return {
      playerId: `${fixtureId}-${team}-${player.id}`,
      teamId,
      team,
      shirtNumber: number ?? slot + 1,
      numberPublished: number != null,
      displayName: player.name.trim(),
      imageRef: httpsPhoto(player.photo),
      imageRights: "UNKNOWN" as const,
      role: spot.role,
      x,
      y,
      vx: 0,
      vy: 0,
      confidence: "UNVERIFIABLE" as const,
    }
  })
}

/** Reads squad rows already returned for one club. Staff and departed players stay out. */
export function readSquadRows(rows: unknown): SquadPlayer[] {
  if (!Array.isArray(rows)) return []
  const seen = new Set<string>()
  const out: SquadPlayer[] = []
  for (const row of rows) {
    if (!row || typeof row !== "object") continue
    const record = row as Record<string, unknown>
    const name = text(record.strPlayer)
    const id = text(record.idPlayer)
    if (!name || !id || seen.has(id)) continue
    seen.add(id)
    const status = (text(record.strStatus) ?? "").toLowerCase()
    out.push({
      id,
      name,
      role: text(record.strPosition),
      number: text(record.strNumber) ?? text(record.intSquadNumber),
      photo: httpsPhoto(text(record.strCutout)) ?? httpsPhoto(text(record.strThumb)),
      active: !status.includes("retired") && !status.includes("inactive") && !status.includes("departed"),
    })
  }
  return out
}

function bySquadNumber(a: SquadPlayer, b: SquadPlayer): number {
  const an = squadNumber(a.number) ?? 999
  const bn = squadNumber(b.number) ?? 999
  if (an !== bn) return an - bn
  const byName = a.name.localeCompare(b.name)
  if (byName !== 0) return byName
  return a.id.localeCompare(b.id)
}

function placeSquad(
  players: readonly SquadPlayer[],
  team: "home" | "away",
  teamId: string,
  formation: string,
  fixtureId: string,
): PlayerToken[] | null {
  const template = FORMATION_TEMPLATES.find((item) => item.id === formation) ?? FORMATION_TEMPLATES[0]
  const pools = new Map<PlayerToken["role"], SquadPlayer[]>()
  for (const player of players) {
    if (!player.active || !player.name.trim() || !player.id.trim()) continue
    const role = boardRole(player.role)
    if (!role) continue
    const pool = pools.get(role) ?? []
    pool.push(player)
    pools.set(role, pool)
  }
  for (const pool of pools.values()) pool.sort(bySquadNumber)

  const chosen: { player: SquadPlayer; slot: number }[] = []
  template.slots.forEach((slot, index) => {
    const pool = pools.get(slot.role)
    const player = pool?.shift()
    if (!player) return
    chosen.push({ player, slot: index })
  })
  if (chosen.length < SQUAD_MINIMUM) return null

  return chosen.map(({ player, slot }) => {
    const spot = template.slots[slot]
    const x = team === "home" ? spot.x : 100 - spot.x
    const y = team === "home" ? spot.y : 100 - spot.y
    const number = squadNumber(player.number)
    return {
      playerId: `${fixtureId}-${team}-squad-${player.id}`,
      teamId,
      team,
      shirtNumber: number ?? slot + 1,
      numberPublished: number != null,
      displayName: player.name.trim(),
      imageRef: httpsPhoto(player.photo),
      imageRights: "UNKNOWN" as const,
      role: spot.role,
      x,
      y,
      vx: 0,
      vy: 0,
      confidence: "UNVERIFIABLE" as const,
    }
  })
}

/**
 * Returns a new scene when at least one squad list can fill four formation slots.
 * The list order is squad number, not an announced lineup. A side that cannot
 * be placed is omitted. The reconstruction names are not left on that half.
 */
export function withPublishedSquad(
  scene: TacticalScene,
  homePlayers: readonly SquadPlayer[],
  awayPlayers: readonly SquadPlayer[],
): TacticalScene | null {
  const homeId = scene.players.find((player) => player.team === "home")?.teamId ?? "home"
  const awayId = scene.players.find((player) => player.team === "away")?.teamId ?? "away"
  const homeShape = formationId(null, scene.homeFormation || "4-3-3")
  const awayShape = formationId(null, scene.awayFormation || "4-2-3-1")
  const home = placeSquad(homePlayers, "home", homeId, homeShape, scene.fixtureId)
  const away = placeSquad(awayPlayers, "away", awayId, awayShape, scene.fixtureId)
  if (!home && !away) return null
  return {
    ...scene,
    homeFormation: homeShape,
    awayFormation: awayShape,
    players: [...(home ?? []), ...(away ?? [])],
    trackingState: "UNAVAILABLE",
    observability: "DERIVED",
    source: "published-squad-on-formation",
    coverage: "UNVERIFIABLE",
  }
}

/** Returns a new scene when both sides have a published lineup. Otherwise null. */
export function withPublishedLineup(
  scene: TacticalScene,
  players: readonly PublishedPlayer[],
  homeFormation: string | null,
  awayFormation: string | null,
): TacticalScene | null {
  const homeId = scene.players.find((player) => player.team === "home")?.teamId ?? "home"
  const awayId = scene.players.find((player) => player.team === "away")?.teamId ?? "away"
  const homeShape = formationId(homeFormation, scene.homeFormation || "4-3-3")
  const awayShape = formationId(awayFormation, scene.awayFormation || "4-2-3-1")
  const home = placeSide(players, "home", homeId, homeShape, scene.fixtureId)
  const away = placeSide(players, "away", awayId, awayShape, scene.fixtureId)
  if (!home || !away) return null
  return {
    ...scene,
    homeFormation: homeShape,
    awayFormation: awayShape,
    players: [...home, ...away],
    trackingState: "UNAVAILABLE",
    observability: "DERIVED",
    source: "published-lineup-on-formation",
    coverage: "UNVERIFIABLE",
  }
}

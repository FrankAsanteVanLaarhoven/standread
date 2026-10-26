export type Pos = 'GK' | 'DEF' | 'MID' | 'FWD'
export type FormationId = '4-3-3' | '4-4-2' | '3-5-2'

export type Player = {
  id: string
  name: string
  pos: Pos
  /** Tenths of a mark. 120 is 12.0. The Night League budget is 100.0. */
  price: number
  club: string
  primary: string
  secondary: string
  gw: number
  /** Season total from a live feed, used to pick a side. */
  season?: number
  photo?: string | null
  goals?: number
  assists?: number
  minutes?: number
  form?: string
  selected?: string
  news?: string
  /** Season cards from the public feed, separate from a card shown in this game. */
  yellow?: number
  red?: number
  cleanSheets?: number
  bonus?: number
  /** Fantasy points per game, as published. */
  perGame?: number
  ict?: number
  xg?: number
  xa?: number
  /** Season threat, creativity and influence from the public Fantasy list. */
  threat?: number
  creativity?: number
  influence?: number
  /** Expected goals conceded, and goals conceded, from that same list. */
  xgc?: number
  goalsConceded?: number
  starts?: number
  tackles?: number
  saves?: number
  /** Fantasy managers who brought the player in, or moved them out, this season. */
  bought?: number
  sold?: number
  /** Price change since the season opened, in tenths of a mark. */
  costChange?: number
  /** Shirt number from the public squad list, when that list sends one. */
  shirt?: number
  /** live = the feed's own price. guide = a Night League estimate. */
  priced?: 'live' | 'guide'
  league?: string
}

export const BUDGET = 1000
export const SEASON_BEFORE = 376

export const FORMATIONS: Record<FormationId, readonly Pos[]> = {
  '4-3-3': ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'FWD', 'FWD', 'FWD'],
  '4-4-2': ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'FWD', 'FWD'],
  '3-5-2': ['GK', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'MID', 'FWD', 'FWD'],
}

/** Slot on the real pitch, in metres. −z is the goal you attack, so forwards sit up the screen. */
export const SLOT_XZ: Record<FormationId, readonly (readonly [number, number])[]> = {
  '4-3-3': [
    [0, 46],
    [-22, 28],
    [-8, 28],
    [8, 28],
    [22, 28],
    [-16, 4],
    [0, 4],
    [16, 4],
    [-14, -26],
    [0, -26],
    [14, -26],
  ],
  '4-4-2': [
    [0, 46],
    [-22, 28],
    [-8, 28],
    [8, 28],
    [22, 28],
    [-22, 4],
    [-8, 4],
    [8, 4],
    [22, 4],
    [-10, -26],
    [10, -26],
  ],
  '3-5-2': [
    [0, 46],
    [-16, 30],
    [0, 30],
    [16, 30],
    [-24, 14],
    [-14, -6],
    [0, -6],
    [14, -6],
    [24, 14],
    [-10, -28],
    [10, -28],
  ],
}

export const MARKET: readonly Player[] = [
  { id: 'quay', name: 'Idris Quay', pos: 'GK', price: 50, club: 'Harbour', primary: '#e7f2ea', secondary: '#143028', gw: 6 },
  { id: 'holt', name: 'Nia Holt', pos: 'GK', price: 40, club: 'Kiln', primary: '#f0d2b8', secondary: '#6a2e1e', gw: 2 },
  { id: 'ward', name: 'Ellis Ward', pos: 'GK', price: 45, club: 'Low Gate', primary: '#d5dde8', secondary: '#1c2430', gw: 3 },
  { id: 'voss', name: 'Mara Voss', pos: 'DEF', price: 65, club: 'Harbour', primary: '#e7f2ea', secondary: '#143028', gw: 8 },
  { id: 'adeyemi', name: 'Sol Adeyemi', pos: 'DEF', price: 55, club: 'Red Orchard', primary: '#f2c1b0', secondary: '#6e2430', gw: 5 },
  { id: 'lang', name: 'Pietr Lang', pos: 'DEF', price: 50, club: 'Kiln', primary: '#f0d2b8', secondary: '#6a2e1e', gw: 4 },
  { id: 'okonkwo', name: 'Hana Okonkwo', pos: 'DEF', price: 45, club: 'Low Gate', primary: '#d5dde8', secondary: '#1c2430', gw: 1 },
  { id: 'berg', name: 'Jules Berg', pos: 'DEF', price: 40, club: 'Harbour', primary: '#e7f2ea', secondary: '#143028', gw: 0 },
  { id: 'brandt', name: 'Nico Brandt', pos: 'DEF', price: 75, club: 'Red Orchard', primary: '#f2c1b0', secondary: '#6e2430', gw: 9 },
  { id: 'cole', name: 'Imani Cole', pos: 'DEF', price: 50, club: 'Kiln', primary: '#f0d2b8', secondary: '#6a2e1e', gw: 3 },
  { id: 'sato', name: 'Ren Sato', pos: 'MID', price: 105, club: 'Harbour', primary: '#e7f2ea', secondary: '#143028', gw: 11 },
  { id: 'keller', name: 'Amos Keller', pos: 'MID', price: 80, club: 'Kiln', primary: '#f0d2b8', secondary: '#6a2e1e', gw: 7 },
  { id: 'elsayed', name: 'Noor El-Sayed', pos: 'MID', price: 65, club: 'Low Gate', primary: '#d5dde8', secondary: '#1c2430', gw: 4 },
  { id: 'marin', name: 'Tess Marin', pos: 'MID', price: 55, club: 'Red Orchard', primary: '#f2c1b0', secondary: '#6e2430', gw: 2 },
  { id: 'farrell', name: 'Obi Farrell', pos: 'MID', price: 45, club: 'Harbour', primary: '#e7f2ea', secondary: '#143028', gw: 1 },
  { id: 'lindholm', name: 'Vera Lindholm', pos: 'MID', price: 115, club: 'Kiln', primary: '#f0d2b8', secondary: '#6a2e1e', gw: 12 },
  { id: 'nguyen', name: 'Casper Nguyen', pos: 'MID', price: 75, club: 'Low Gate', primary: '#d5dde8', secondary: '#1c2430', gw: 6 },
  { id: 'quinn', name: 'Sera Quinn', pos: 'FWD', price: 120, club: 'Red Orchard', primary: '#f2c1b0', secondary: '#6e2430', gw: 9 },
  { id: 'ruiz', name: 'Mateo Ruiz', pos: 'FWD', price: 85, club: 'Harbour', primary: '#e7f2ea', secondary: '#143028', gw: 6 },
  { id: 'lind', name: 'Yara Lind', pos: 'FWD', price: 60, club: 'Kiln', primary: '#f0d2b8', secondary: '#6a2e1e', gw: 2 },
  { id: 'maret', name: 'Hugo Maret', pos: 'FWD', price: 130, club: 'Low Gate', primary: '#d5dde8', secondary: '#1c2430', gw: 10 },
  { id: 'santos', name: 'Pilar Santos', pos: 'FWD', price: 70, club: 'Red Orchard', primary: '#f2c1b0', secondary: '#6e2430', gw: 5 },
]

export const DEFAULT_SQUAD = [
  'quay', 'holt',
  'voss', 'adeyemi', 'lang', 'okonkwo', 'berg',
  'sato', 'keller', 'elsayed', 'marin', 'farrell',
  'quinn', 'ruiz', 'lind',
] as const

const BY_ID = new Map(MARKET.map((player) => [player.id, player]))
const extra = new Map<string, Player>()
let liveList: Player[] | null = null
let europeList: Player[] = []

export function registerPlayers(players: readonly Player[]): void {
  for (const player of players) extra.set(player.id, player)
}

export function setLiveList(players: readonly Player[]): void {
  liveList = players.slice()
  registerPlayers(players)
}

export function addEurope(players: readonly Player[]): void {
  const seen = new Set(europeList.map((player) => player.id))
  for (const player of players) {
    if (seen.has(player.id)) continue
    seen.add(player.id)
    europeList.push(player)
  }
  registerPlayers(players)
}

export function marketPlayers(): readonly Player[] {
  if (!liveList && europeList.length === 0) return MARKET
  return [...(liveList ?? []), ...europeList]
}

const ROSTER_KEY = 'northstand.roster.v1'

function isCachedPlayer(value: unknown): value is Player {
  if (!value || typeof value !== 'object') return false
  const player = value as Player
  return (
    typeof player.id === 'string' &&
    typeof player.name === 'string' &&
    typeof player.club === 'string' &&
    typeof player.primary === 'string' &&
    typeof player.secondary === 'string' &&
    typeof player.price === 'number' &&
    typeof player.gw === 'number' &&
    (player.pos === 'GK' || player.pos === 'DEF' || player.pos === 'MID' || player.pos === 'FWD')
  )
}

export function persistRoster(): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(ROSTER_KEY, JSON.stringify({ live: liveList ?? [], europe: europeList }))
  } catch {
    /* The side still works for this visit if storage is blocked. */
  }
}

function hydrateRoster(): void {
  try {
    if (typeof localStorage === 'undefined') return
    const raw = localStorage.getItem(ROSTER_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as { live?: unknown; europe?: unknown }
    if (Array.isArray(parsed.live)) setLiveList(parsed.live.filter(isCachedPlayer).slice(0, 800))
    if (Array.isArray(parsed.europe)) addEurope(parsed.europe.filter(isCachedPlayer).slice(0, 2500))
  } catch {
    /* A bad cache falls back to the Night League squad. */
  }
}

export function playerById(id: string): Player {
  const player = extra.get(id) ?? BY_ID.get(id)
  if (!player) throw new Error(`Unknown player ${id}`)
  return player
}

function findPlayer(id: string): Player | null {
  return extra.get(id) ?? BY_ID.get(id) ?? null
}

export function shortName(name: string): string {
  return name.split(' ').slice(-1)[0].toUpperCase()
}

export function formatPrice(tenths: number): string {
  return (tenths / 10).toFixed(1)
}

export function squadCost(ids: readonly string[]): number {
  return ids.reduce((sum, id) => sum + playerById(id).price, 0)
}

/** A loan charges this fee instead of the player's full price. */
export function loanFee(price: number): number {
  return Math.max(5, Math.round(price * 0.15))
}

/** Full price for owned players, the loan fee for anyone in `loans`. */
export function ownedCost(ids: readonly string[], loans: Readonly<Record<string, number>> = {}): number {
  return ids.reduce((sum, id) => {
    const fee = loans[id]
    return sum + (typeof fee === 'number' && Number.isFinite(fee) ? fee : playerById(id).price)
  }, 0)
}

export function countPositions(ids: readonly string[]): Record<Pos, number> {
  const counts: Record<Pos, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 }
  for (const id of ids) counts[playerById(id).pos] += 1
  return counts
}

export function squadError(ids: readonly string[], loans: Readonly<Record<string, number>> = {}): string | null {
  if (ids.length !== 15) return 'A squad is 15 players.'
  if (new Set(ids).size !== ids.length) return 'A player can only be owned once.'
  const counts = countPositions(ids)
  if (counts.GK !== 2 || counts.DEF !== 5 || counts.MID !== 5 || counts.FWD !== 3) {
    return 'Own 2 goalkeepers, 5 defenders, 5 midfielders and 3 forwards.'
  }
  const cost = ownedCost(ids, loans)
  if (cost > BUDGET) return `That side costs ${formatPrice(cost)}. The budget is 100.0.`
  return null
}

export function fillXI(squadIds: readonly string[], formation: FormationId, previous: readonly string[] = []): string[] {
  const slots = FORMATIONS[formation]
  const used = new Set<string>()
  const xi: string[] = []
  for (const pos of slots) {
    const kept = previous.find((id) => !used.has(id) && squadIds.includes(id) && playerById(id).pos === pos)
    const pick =
      kept ??
      squadIds
        .filter((id) => !used.has(id) && playerById(id).pos === pos)
        .sort((a, b) => playerById(b).price - playerById(a).price)[0]
    if (!pick) return []
    used.add(pick)
    xi.push(pick)
  }
  return xi
}

export function sidePoints(xi: readonly string[], captainId: string, points: Readonly<Record<string, number>>): number {
  return xi.reduce((sum, id) => sum + (points[id] ?? 0) * (id === captainId ? 2 : 1), 0)
}

export function transferError(
  squadIds: readonly string[],
  outId: string,
  inId: string,
  loans: Readonly<Record<string, number>> = {},
): string | null {
  if (!squadIds.includes(outId)) return 'That player is not in your squad.'
  if (squadIds.includes(inId)) return 'You already own that player.'
  const incoming = findPlayer(inId)
  const outgoing = findPlayer(outId)
  if (!incoming || !outgoing) return 'That player is not in the Night League.'
  if (incoming.pos !== outgoing.pos) return `${incoming.name} is a ${incoming.pos}. You need a ${outgoing.pos} to make this transfer.`
  const next = squadIds.map((id) => (id === outId ? inId : id))
  const nextLoans = { ...loans }
  delete nextLoans[outId]
  return squadError(next, nextLoans)
}

/** Same shape rules as a transfer. The budget uses the loan fee, not the full price. */
export function loanError(
  squadIds: readonly string[],
  outId: string,
  inId: string,
  loans: Readonly<Record<string, number>>,
): string | null {
  if (!squadIds.includes(outId)) return 'That player is not in your squad.'
  if (squadIds.includes(inId)) return 'You already own that player.'
  const incoming = findPlayer(inId)
  const outgoing = findPlayer(outId)
  if (!incoming || !outgoing) return 'That player is not in the Night League.'
  if (incoming.pos !== outgoing.pos) return `${incoming.name} is a ${incoming.pos}. You need a ${outgoing.pos} to make this transfer.`
  const next = squadIds.map((id) => (id === outId ? inId : id))
  const nextLoans = { ...loans }
  delete nextLoans[outId]
  nextLoans[inId] = loanFee(incoming.price)
  return squadError(next, nextLoans)
}

export type ShotResult = 'goal' | 'saved' | 'woodwork' | 'wall' | 'wide' | 'short'

/** Raw event points. The armband doubles the captain when the total is shown, not here. */
export function matchAwards(result: ShotResult, takerId: string, xi: readonly string[]): Record<string, number> {
  const awards: Record<string, number> = {}
  const add = (id: string, n: number) => {
    awards[id] = (awards[id] ?? 0) + n
  }
  if (result === 'goal') {
    for (const id of xi) add(id, 1)
    if (xi.includes(takerId)) add(takerId, 5)
  } else if (result === 'saved') {
    const keeper = xi.find((id) => playerById(id).pos === 'GK')
    if (keeper) add(keeper, 4)
    if (xi.includes(takerId)) add(takerId, 1)
  } else if (result === 'woodwork' && xi.includes(takerId)) add(takerId, 3)
  else if (result === 'wall' && xi.includes(takerId)) add(takerId, 1)
  return awards
}

export function defaultTaker(xi: readonly string[], captainId: string): string {
  if (xi.includes(captainId) && playerById(captainId).pos !== 'GK' && playerById(captainId).pos !== 'DEF') {
    return captainId
  }
  return xi.find((id) => playerById(id).pos === 'FWD') ?? xi[0]
}

export type Rival = { id: string; name: string; points: number }

export const DEFAULT_RIVALS: readonly Rival[] = [
  { id: 'harbour', name: 'Harbour Street', points: 441 },
  { id: 'kiln', name: 'Kiln Athletic', points: 420 },
  { id: 'low-gate', name: 'Low Gate', points: 398 },
  { id: 'orchard', name: 'Red Orchard', points: 370 },
]

export const RIVALS: readonly { name: string; points: number }[] = DEFAULT_RIVALS.map(({ name, points }) => ({ name, points }))

export function table(
  yourPoints: number,
  rivals: readonly { name: string; points: number }[] = RIVALS,
  clubName = 'Northstand',
): { name: string; points: number; you: boolean }[] {
  return [...rivals.map((row) => ({ name: row.name, points: row.points, you: false })), { name: clubName, points: yourPoints, you: true }].sort(
    (a, b) => b.points - a.points || a.name.localeCompare(b.name),
  )
}

function rankOf(player: Player): number {
  return player.season ?? player.gw
}

/** Best legal 15 the budget can hold. Starts from the cheapest side, then upgrades. */
export function pickSquad(players: readonly Player[]): string[] {
  const pools: Record<Pos, Player[]> = { GK: [], DEF: [], MID: [], FWD: [] }
  const seen = new Set<string>()
  for (const player of players) {
    if (seen.has(player.id) || !Number.isFinite(player.price) || player.price <= 0) continue
    seen.add(player.id)
    pools[player.pos].push(player)
  }
  const need: Record<Pos, number> = { GK: 2, DEF: 5, MID: 5, FWD: 3 }
  const squad: Player[] = []
  for (const pos of ['GK', 'DEF', 'MID', 'FWD'] as const) {
    if (pools[pos].length < need[pos]) return []
    pools[pos].sort((a, b) => a.price - b.price || rankOf(b) - rankOf(a))
    squad.push(...pools[pos].slice(0, need[pos]))
  }
  let bank = BUDGET - squad.reduce((sum, player) => sum + player.price, 0)
  if (bank < 0) return []
  let improved = true
  while (improved) {
    improved = false
    for (let index = 0; index < squad.length; index += 1) {
      const current = squad[index]
      const upgrade = pools[current.pos]
        .filter((player) => !squad.includes(player) && rankOf(player) > rankOf(current) && player.price - current.price <= bank)
        .sort((a, b) => rankOf(b) - rankOf(a) || a.price - b.price)[0]
      if (!upgrade) continue
      bank -= upgrade.price - current.price
      squad[index] = upgrade
      improved = true
    }
  }
  return squad.map((player) => player.id)
}

hydrateRoster()

import { premierBadge } from './badge.ts'
import { actionsFromStats, type MatchAction } from './replay.ts'
import {
  addEurope,
  marketPlayers,
  persistRoster,
  pickSquad,
  setLiveList,
  squadError,
  type Player,
  type Pos,
} from './squad.ts'

export type FeedTeam = { id: number; name: string; short: string; badge: string | null }
export type FeedFixture = {
  id: number
  home: string
  away: string
  homeScore: number | null
  awayScore: number | null
  kickoff: string
  started: boolean
  finished: boolean
  /** How far the match clock has reached. Not the minute of each action. */
  minutes: number
  actions: MatchAction[]
}
export type ProgrammeRound = {
  event: number
  name: string
  fixtures: FeedFixture[]
}
export type Feed = {
  gameweek: string
  deadline: string
  season: string
  teams: FeedTeam[]
  fixtures: FeedFixture[]
  programme: ProgrammeRound[]
  note: string
}

const KITS: Record<string, readonly [string, string]> = {
  ARS: ['#ef3340', '#063672'],
  AVL: ['#94bee5', '#670e36'],
  BOU: ['#da291c', '#000000'],
  BRE: ['#e30613', '#f5f5f5'],
  BHA: ['#0057b8', '#ffffff'],
  CHE: ['#034694', '#dba111'],
  COV: ['#73c2fb', '#1b2838'],
  CRY: ['#1b458f', '#c4122e'],
  EVE: ['#003399', '#ffffff'],
  FUL: ['#ffffff', '#000000'],
  HUL: ['#f5a12d', '#000000'],
  IPS: ['#0044aa', '#ffffff'],
  LEE: ['#ffffff', '#1d428a'],
  LIV: ['#c8102e', '#00b2a9'],
  MCI: ['#6cabdd', '#1c2c5b'],
  MUN: ['#da291c', '#fbe122'],
  NEW: ['#241f20', '#ffffff'],
  NFO: ['#dd0000', '#ffffff'],
  TOT: ['#ffffff', '#132257'],
  SUN: ['#eb172b', '#211e1f'],
}

export const EUROPE_LEAGUES = [
  { id: '4335', label: 'La Liga', query: 'Spanish_La_Liga' },
  { id: '4331', label: 'Bundesliga', query: 'German_Bundesliga' },
  { id: '4332', label: 'Serie A', query: 'Italian_Serie_A' },
  { id: '4334', label: 'Ligue 1', query: 'French_Ligue_1' },
] as const

type FplElement = {
  id: number
  code: number
  first_name?: string
  second_name?: string
  web_name?: string
  team: number
  element_type: number
  now_cost: number
  total_points?: number
  event_points?: number
  form?: string
  goals_scored?: number
  assists?: number
  minutes?: number
  selected_by_percent?: string
  news?: string
  yellow_cards?: number
  red_cards?: number
  clean_sheets?: number
  bonus?: number
  points_per_game?: string
  ict_index?: string
  influence?: string
  creativity?: string
  threat?: string
  expected_goals?: string
  expected_assists?: string
  expected_goals_conceded?: string
  goals_conceded?: number
  starts?: number
  tackles?: number
  saves?: number
  transfers_in?: number
  transfers_out?: number
  cost_change_start?: number
  squad_number?: number | null
}

function shirtOf(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 99) return undefined
  return value
}

function countOf(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : 0
  return Number.isFinite(n) ? n : 0
}

type FplTeam = { id: number; name: string; short_name: string; code?: number }

const POS_BY_TYPE: Record<number, Pos> = { 1: 'GK', 2: 'DEF', 3: 'MID', 4: 'FWD' }

export function mapFpl(body: { elements?: FplElement[]; teams?: FplTeam[]; events?: { id: number; name: string; deadline_time?: string; is_current?: boolean; is_next?: boolean }[] }): {
  players: Player[]
  teams: FeedTeam[]
  gameweek: string
  deadline: string
} {
  const teams = (body.teams ?? []).map((team) => ({
    id: team.id,
    name: team.name,
    short: team.short_name,
    badge: premierBadge(team.code),
  }))
  const byId = new Map(teams.map((team) => [team.id, team]))
  const players: Player[] = []
  for (const element of body.elements ?? []) {
    const pos = POS_BY_TYPE[element.element_type]
    const club = byId.get(element.team)
    if (!pos || !club || !Number.isFinite(element.now_cost)) continue
    const kit = KITS[club.short] ?? ['#d6ff4a', '#10210a']
    const full = `${element.first_name ?? ''} ${element.second_name ?? ''}`.trim() || element.web_name || `Player ${element.id}`
    players.push({
      id: `fpl-${element.id}`,
      name: full,
      pos,
      price: element.now_cost,
      club: club.short,
      primary: kit[0],
      secondary: kit[1],
      gw: Math.max(0, Math.round(element.event_points ?? 0)),
      season: Math.max(0, Math.round(element.total_points ?? 0)),
      photo: `https://resources.premierleague.com/premierleague/photos/players/110x140/p${element.code}.png`,
      goals: element.goals_scored ?? 0,
      assists: element.assists ?? 0,
      minutes: element.minutes ?? 0,
      form: element.form ?? '',
      selected: element.selected_by_percent ?? '',
      news: element.news || undefined,
      yellow: element.yellow_cards ?? 0,
      red: element.red_cards ?? 0,
      cleanSheets: element.clean_sheets ?? 0,
      bonus: element.bonus ?? 0,
      perGame: countOf(element.points_per_game),
      ict: countOf(element.ict_index),
      xg: Math.round(countOf(element.expected_goals) * 100) / 100,
      xa: Math.round(countOf(element.expected_assists) * 100) / 100,
      threat: element.threat == null ? undefined : Math.round(countOf(element.threat) * 10) / 10,
      creativity: element.creativity == null ? undefined : Math.round(countOf(element.creativity) * 10) / 10,
      influence: element.influence == null ? undefined : Math.round(countOf(element.influence) * 10) / 10,
      xgc: element.expected_goals_conceded == null ? undefined : Math.round(countOf(element.expected_goals_conceded) * 100) / 100,
      goalsConceded: element.goals_conceded,
      starts: element.starts,
      tackles: element.tackles,
      saves: element.saves,
      bought: element.transfers_in ?? 0,
      sold: element.transfers_out ?? 0,
      costChange: element.cost_change_start ?? 0,
      shirt: shirtOf(element.squad_number),
      priced: 'live',
      league: 'Premier League',
    })
  }
  const current = (body.events ?? []).find((event) => event.is_current) ?? (body.events ?? []).find((event) => event.is_next)
  return {
    players,
    teams,
    gameweek: current?.name ?? 'Gameweek',
    deadline: current?.deadline_time ?? '',
  }
}

export function mapPosition(raw: string | null | undefined): Pos | null {
  const text = (raw ?? '').toLowerCase()
  if (!text || /coach|manager|staff|physio/.test(text)) return null
  if (text.includes('keeper') || text === 'gk') return 'GK'
  if (text.includes('back') || text.includes('defen')) return 'DEF'
  if (text.includes('mid')) return 'MID'
  if (text.includes('forward') || text.includes('striker') || text.includes('wing') || text.includes('attack')) return 'FWD'
  return null
}

const GUIDE: Record<Pos, number> = { GK: 45, DEF: 50, MID: 65, FWD: 75 }

export function mapSportsPlayer(raw: {
  idPlayer?: string
  strPlayer?: string
  strPosition?: string
  strTeam?: string
  strCutout?: string | null
  strThumb?: string | null
  strStatus?: string | null
  strNationality?: string | null
}, league: string): Player | null {
  if (!raw.idPlayer || !raw.strPlayer) return null
  if ((raw.strStatus ?? '').toLowerCase().includes('coach')) return null
  const pos = mapPosition(raw.strPosition)
  if (!pos) return null
  const label = raw.strTeam || league
  const hue = [...label].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360
  return {
    id: `sdb-${raw.idPlayer}`,
    name: raw.strPlayer,
    pos,
    price: GUIDE[pos],
    club: raw.strTeam || league,
    primary: `hsl(${hue} 62% 46%)`,
    secondary: `hsl(${(hue + 40) % 360} 30% 14%)`,
    gw: 0,
    season: 0,
    photo: raw.strCutout || raw.strThumb || null,
    priced: 'guide',
    league,
    news: raw.strNationality ? raw.strNationality : undefined,
  }
}

type RawFixture = {
  id: number
  event: number | null
  team_h: number
  team_a: number
  team_h_score: number | null
  team_a_score: number | null
  kickoff_time: string | null
  started?: boolean
  finished?: boolean
  minutes?: number
  stats?: Parameters<typeof actionsFromStats>[0]
}

/** 2026/27 from an August 2026 kickoff and a May 2027 kickoff. Falls back to the current campaign. */
export function seasonLabel(kickoffs: readonly string[], now = new Date()): string {
  const years = kickoffs
    .map((kickoff) => Date.parse(kickoff))
    .filter((time) => Number.isFinite(time))
    .map((time) => new Date(time).getUTCFullYear())
  const start = years.length ? Math.min(...years) : now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1
  const end = years.length ? Math.max(...years, start + 1) : start + 1
  return `${start}/${String(end).slice(2)}`
}

/** One round per gameweek, in order. The current week on the pitch is a slice of this list. */
export function mapProgramme(
  rows: readonly RawFixture[],
  teams: readonly FeedTeam[],
  events: readonly { id: number; name?: string }[],
): ProgrammeRound[] {
  const names = new Map(teams.map((team) => [team.id, team.short]))
  const titles = new Map(events.map((event) => [event.id, event.name || `Gameweek ${event.id}`]))
  const rounds = new Map<number, FeedFixture[]>()
  for (const row of rows) {
    if (row.event == null) continue
    const list = rounds.get(row.event) ?? []
    list.push({
      id: row.id,
      home: names.get(row.team_h) ?? 'Home',
      away: names.get(row.team_a) ?? 'Away',
      homeScore: row.team_h_score,
      awayScore: row.team_a_score,
      kickoff: row.kickoff_time ?? '',
      started: Boolean(row.started),
      finished: Boolean(row.finished),
      minutes: typeof row.minutes === 'number' && Number.isFinite(row.minutes) ? Math.max(0, Math.round(row.minutes)) : 0,
      actions: actionsFromStats(row.stats),
    })
    rounds.set(row.event, list)
  }
  return [...rounds.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([event, fixtures]) => ({
      event,
      name: titles.get(event) ?? `Gameweek ${event}`,
      fixtures: fixtures.slice().sort((a, b) => a.kickoff.localeCompare(b.kickoff) || a.id - b.id),
    }))
}

export function squadFromFeed(players: readonly Player[]): string[] {
  const ids = pickSquad(players)
  return squadError(ids) ? [] : ids
}

let feed: Feed | null = null
let rosterKind: 'loading' | 'live' | 'fallback' = marketPlayers().some((player) => player.id.startsWith('fpl-'))
  ? 'live'
  : 'loading'
const listeners = new Set<() => void>()

export function getRoster(): 'loading' | 'live' | 'fallback' {
  return rosterKind
}

export function markFeedOffline(): void {
  rosterKind = marketPlayers().some((player) => player.id.startsWith('fpl-')) ? 'live' : 'fallback'
  for (const listener of listeners) listener()
}

export function currentFeed(): Feed | null {
  return feed
}

export function subscribeFeed(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function publish(next: Feed | null) {
  feed = next
  for (const listener of listeners) listener()
}

export async function loadPremierLeague(fetchImpl: typeof fetch = fetch): Promise<{ players: Player[]; squadIds: string[]; feed: Feed }> {
  const bootstrapRes = await fetchImpl('/api/fpl/bootstrap-static')
  if (!bootstrapRes.ok) throw new Error(`Premier League feed answered ${bootstrapRes.status}`)
  const body = (await bootstrapRes.json()) as Parameters<typeof mapFpl>[0]
  const mapped = mapFpl(body)
  if (mapped.players.length < 15) throw new Error('Premier League feed did not include a squad')
  const event = (body.events ?? []).find((item) => item.is_current) ?? (body.events ?? []).find((item) => item.is_next)
  const fixtureRes = await fetchImpl('/api/fpl/fixtures')
  let programme: ProgrammeRound[] = []
  if (fixtureRes.ok) {
    const rows = (await fixtureRes.json()) as RawFixture[]
    programme = mapProgramme(Array.isArray(rows) ? rows : [], mapped.teams, body.events ?? [])
  }
  const fixtures = programme.find((round) => round.event === event?.id)?.fixtures ?? []
  const next: Feed = {
    gameweek: mapped.gameweek,
    deadline: mapped.deadline,
    season: seasonLabel(programme.flatMap((round) => round.fixtures.map((fixture) => fixture.kickoff))),
    teams: mapped.teams,
    fixtures,
    programme,
    note: 'Premier League prices and gameweek points are the public Fantasy feed. Standread is not the league.',
  }
  setLiveList(mapped.players)
  persistRoster()
  rosterKind = 'live'
  publish(next)
  return { players: mapped.players, squadIds: squadFromFeed(mapped.players), feed: next }
}

/** Pull the fixture list again. Same feed as the first load. The squad is left as it is. */
export async function refreshProgramme(fetchImpl: typeof fetch = fetch): Promise<void> {
  const current = feed
  if (!current) throw new Error('The season programme appears when the Fantasy feed answers.')
  const res = await fetchImpl('/api/fpl/fixtures')
  if (!res.ok) throw new Error('The fixture list did not answer. Try again in a minute.')
  const rows = (await res.json()) as RawFixture[]
  const programme = mapProgramme(
    Array.isArray(rows) ? rows : [],
    current.teams,
    current.programme.map((round) => ({ id: round.event, name: round.name })),
  )
  if (programme.length === 0) throw new Error('The fixture list came back empty.')
  const fixtures = programme.find((round) => round.name === current.gameweek)?.fixtures ?? []
  publish({ ...current, programme, fixtures })
}

export async function loadEurope(league: (typeof EUROPE_LEAGUES)[number], fetchImpl: typeof fetch = fetch): Promise<Player[]> {
  const teamRes = await fetchImpl(`https://www.thesportsdb.com/api/v1/json/123/search_all_teams.php?l=${league.query}`)
  if (!teamRes.ok) throw new Error(`${league.label} did not answer`)
  const teamBody = (await teamRes.json()) as { teams?: { idTeam: string; strTeam: string }[] | null }
  const teams = (teamBody.teams ?? []).slice(0, 12)
  const found: Player[] = []
  for (const team of teams) {
    await new Promise((resolve) => setTimeout(resolve, 200))
    const res = await fetchImpl(`https://www.thesportsdb.com/api/v1/json/123/lookup_all_players.php?id=${team.idTeam}`)
    if (!res.ok) continue
    const body = (await res.json()) as { player?: Parameters<typeof mapSportsPlayer>[0][] | null }
    for (const raw of body.player ?? []) {
      const player = mapSportsPlayer(raw, league.label)
      if (player) found.push(player)
    }
  }
  addEurope(found)
  persistRoster()
  const current = currentFeed()
  publish({
    gameweek: current?.gameweek ?? 'Gameweek',
    deadline: current?.deadline ?? '',
    season: current?.season ?? '',
    teams: current?.teams ?? [],
    fixtures: current?.fixtures ?? [],
    programme: current?.programme ?? [],
    note: `${league.label} uses TheSportsDB. The free feed returns a sample of each squad, with a guide price rather than a Fantasy price.`,
  })
  return found
}

export function premierLeagueCount(): number {
  return marketPlayers().filter((player) => player.league === 'Premier League').length
}

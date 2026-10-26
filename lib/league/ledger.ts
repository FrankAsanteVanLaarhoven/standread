import type { Player } from './squad.ts'

export type SideRecord = {
  played: number
  won: number
  drawn: number
  lost: number
  gf: number
  ga: number
  points: number
  homePlayed: number
  homeGf: number
  homeGa: number
  awayPlayed: number
  awayGf: number
  awayGa: number
}

export type ResultRow = {
  home: string
  away: string
  homeScore: number | null
  awayScore: number | null
  finished: boolean
}

const empty = (): SideRecord => ({
  played: 0,
  won: 0,
  drawn: 0,
  lost: 0,
  gf: 0,
  ga: 0,
  points: 0,
  homePlayed: 0,
  homeGf: 0,
  homeGa: 0,
  awayPlayed: 0,
  awayGf: 0,
  awayGa: 0,
})

/** League table from finished fixtures. Names are the short codes on the programme. */
export function tableFromResults(rows: readonly ResultRow[]): Map<string, SideRecord> {
  const table = new Map<string, SideRecord>()
  const side = (name: string) => {
    const row = table.get(name) ?? empty()
    table.set(name, row)
    return row
  }
  for (const fixture of rows) {
    if (!fixture.finished || fixture.homeScore == null || fixture.awayScore == null) continue
    const home = side(fixture.home)
    const away = side(fixture.away)
    home.played += 1
    away.played += 1
    home.gf += fixture.homeScore
    home.ga += fixture.awayScore
    away.gf += fixture.awayScore
    away.ga += fixture.homeScore
    home.homePlayed += 1
    home.homeGf += fixture.homeScore
    home.homeGa += fixture.awayScore
    away.awayPlayed += 1
    away.awayGf += fixture.awayScore
    away.awayGa += fixture.homeScore
    if (fixture.homeScore > fixture.awayScore) {
      home.won += 1
      away.lost += 1
      home.points += 3
    } else if (fixture.homeScore < fixture.awayScore) {
      away.won += 1
      home.lost += 1
      away.points += 3
    } else {
      home.drawn += 1
      away.drawn += 1
      home.points += 1
      away.points += 1
    }
  }
  return table
}

export type Hypothesis = {
  homeGoals: number
  awayGoals: number
  homeWin: number
  draw: number
  awayWin: number
  homeOdds: number | null
  drawOdds: number | null
  awayOdds: number | null
}

const HOME_LIFT = 1.12
const SCORE_CAP = 8

function rate(goals: number, games: number, prior: number): number {
  return (goals + 4 * prior) / (games + 4)
}

function poisson(lambda: number, k: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0
  let p = Math.exp(-lambda)
  for (let i = 1; i <= k; i += 1) p *= lambda / i
  return p
}

function fairOdds(chance: number): number | null {
  if (chance < 0.02) return null
  return Math.round((1 / chance) * 100) / 100
}

/**
 * A match hypothesis from results so far.
 * Attack and defence shrink toward the league average. Home goals are lifted by 12%.
 * The prices are 1 divided by those chances. They are not a bookmaker's odds.
 */
export function hypothesise(home: string, away: string, table: Map<string, SideRecord>): Hypothesis {
  let goals = 0
  let games = 0
  for (const row of table.values()) {
    goals += row.gf
    games += row.played
  }
  const avg = games >= 8 ? goals / games : 1.35
  const host = table.get(home)
  const visitor = table.get(away)
  const homeLambda = Math.max(0.15, (rate(host?.homeGf ?? 0, host?.homePlayed ?? 0, avg) * rate(visitor?.awayGa ?? 0, visitor?.awayPlayed ?? 0, avg) * HOME_LIFT) / avg)
  const awayLambda = Math.max(0.15, (rate(visitor?.awayGf ?? 0, visitor?.awayPlayed ?? 0, avg) * rate(host?.homeGa ?? 0, host?.homePlayed ?? 0, avg)) / avg)
  let homeWin = 0
  let draw = 0
  let awayWin = 0
  let mass = 0
  for (let h = 0; h <= SCORE_CAP; h += 1) {
    const ph = poisson(homeLambda, h)
    for (let a = 0; a <= SCORE_CAP; a += 1) {
      const p = ph * poisson(awayLambda, a)
      mass += p
      if (h > a) homeWin += p
      else if (h === a) draw += p
      else awayWin += p
    }
  }
  const scale = mass > 0 ? mass : 1
  const hw = homeWin / scale
  const d = draw / scale
  const aw = awayWin / scale
  return {
    homeGoals: Math.round(homeLambda * 100) / 100,
    awayGoals: Math.round(awayLambda * 100) / 100,
    homeWin: hw,
    draw: d,
    awayWin: aw,
    homeOdds: fairOdds(hw),
    drawOdds: fairOdds(d),
    awayOdds: fairOdds(aw),
  }
}

export function hypothesisLine(call: Hypothesis): string {
  const pct = (n: number) => `${Math.round(n * 100)}%`
  const odd = (n: number | null) => (n == null ? '—' : n.toFixed(2))
  return `${pct(call.homeWin)} · ${pct(call.draw)} · ${pct(call.awayWin)} · ${odd(call.homeOdds)} / ${odd(call.drawOdds)} / ${odd(call.awayOdds)}`
}

/** Rating from the feed's points per game. Eight points a game is a 10. */
export function playerRating(player: Player): number | null {
  const perGame = player.perGame
  const per =
    perGame != null && perGame > 0
      ? perGame
      : (player.minutes ?? 0) >= 90 && (player.season ?? 0) > 0
        ? ((player.season ?? 0) / (player.minutes ?? 1)) * 90
        : null
  if (per == null) return null
  return Math.round(Math.min(10, (per / 8) * 10) * 10) / 10
}

export type ClubLine = {
  club: string
  name: string
  players: number
  value: number
  goals: number
  assists: number
  yellow: number
  red: number
  bought: number
  sold: number
  minutes: number
  form: number | null
}

/** Squad value, goals, cards and Fantasy buys for one club. Value is in tenths of a mark. */
export function clubLines(players: readonly Player[], names: ReadonlyMap<string, string>): ClubLine[] {
  const buckets = new Map<string, ClubLine & { formWeight: number; formSum: number }>()
  for (const player of players) {
    if (player.priced !== 'live' && player.league !== 'Premier League') continue
    const row = buckets.get(player.club) ?? {
      club: player.club,
      name: names.get(player.club) ?? player.club,
      players: 0,
      value: 0,
      goals: 0,
      assists: 0,
      yellow: 0,
      red: 0,
      bought: 0,
      sold: 0,
      minutes: 0,
      form: null,
      formWeight: 0,
      formSum: 0,
    }
    row.players += 1
    row.value += player.price
    row.goals += player.goals ?? 0
    row.assists += player.assists ?? 0
    row.yellow += player.yellow ?? 0
    row.red += player.red ?? 0
    row.bought += player.bought ?? 0
    row.sold += player.sold ?? 0
    row.minutes += player.minutes ?? 0
    const form = Number(player.form)
    const weight = player.minutes ?? 0
    if (Number.isFinite(form) && weight > 0) {
      row.formSum += form * weight
      row.formWeight += weight
    }
    buckets.set(player.club, row)
  }
  return [...buckets.values()]
    .map((row) => ({
      club: row.club,
      name: row.name,
      players: row.players,
      value: row.value,
      goals: row.goals,
      assists: row.assists,
      yellow: row.yellow,
      red: row.red,
      bought: row.bought,
      sold: row.sold,
      minutes: row.minutes,
      form: row.formWeight > 0 ? Math.round((row.formSum / row.formWeight) * 10) / 10 : null,
    }))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
}

export function compactCount(value: number): string {
  const n = Math.abs(Math.round(value))
  const sign = value < 0 ? '-' : ''
  if (n >= 1_000_000) return `${sign}${(n / 1_000_000).toFixed(1)}m`
  if (n >= 10_000) return `${sign}${Math.round(n / 1000)}k`
  return `${sign}${n}`
}

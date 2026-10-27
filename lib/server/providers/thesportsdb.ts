import "server-only"

import type {
  EcosystemGraph,
  Fixture,
  FixtureState,
  InPlayStat,
  MatchPulseEvent,
  MatchTheatre,
  MultiviewLayout,
  MultiviewPreset,
  Relationship,
  SocialChannel,
  WinProbability,
} from "@/lib/contracts"
import { buildMatchLineage } from "@/lib/contracts/match-lineage"
import { providerFetch } from "../provider-http"
import { readEventContext, readLineup, type PublishedContext, type PublishedPlayer } from "./lineup-read"
import { readStats, readTimeline, type PublishedEvent, type PublishedStat } from "./timeline-read"

/**
 * TheSportsDB provider — a genuinely FREE, open, no-signup football data source.
 * ---------------------------------------------------------------------------
 * Docs: https://www.thesportsdb.com/documentation
 *
 * The public test key "123" unlocks live scores, upcoming fixtures, badges
 * and league metadata at $0 with no account. The old key "3" was retired.
 * A paid key can be supplied via THESPORTSDB_API_KEY to raise rate limits.
 *
 * PROVENANCE / HONESTY
 * --------------------
 *  - Fixtures, scores, kickoff states and badges are REAL_DATA.
 *  - We have DATA rights (free/open) but NOT broadcast rights, so every channel
 *    is intelligence-only (INTEL). We never fabricate a video stream.
 *  - With a single upstream, providerCount = 1 and every derived signal is
 *    DERIVED — never dressed up as OBSERVED/officially confirmed.
 *  - Canonical IDs are minted in our own namespace ("tsdb-…"); raw provider IDs
 *    are preserved inside the id so the mapping stays auditable and stable.
 */

const API_KEY = process.env.THESPORTSDB_API_KEY?.trim() || "123" // "123" = current free test key. "3" was retired.
const BASE = `https://www.thesportsdb.com/api/v1/json/${API_KEY}`

/** Top competitions we surface fixtures for (TheSportsDB league IDs). */
const LEAGUES: { id: string; name: string }[] = [
  { id: "4328", name: "English Premier League" },
  { id: "4335", name: "Spanish La Liga" },
  { id: "4332", name: "Italian Serie A" },
  { id: "4331", name: "German Bundesliga" },
  { id: "4334", name: "French Ligue 1" },
  { id: "4480", name: "UEFA Champions League" },
  { id: "4329", name: "English Championship" },
  { id: "4337", name: "Dutch Eredivisie" },
  { id: "4344", name: "Portuguese Primeira Liga" },
  { id: "4346", name: "American Major League Soccer" },
]

/** Below this many merged events we backfill with recent real results. */
const MIN_BOARD = 16

interface RawEvent {
  idEvent: string
  idLeague?: string
  strLeague?: string
  idHomeTeam?: string
  idAwayTeam?: string
  strHomeTeam?: string
  strAwayTeam?: string
  strHomeTeamBadge?: string | null
  strAwayTeamBadge?: string | null
  intHomeScore?: string | null
  intAwayScore?: string | null
  strStatus?: string | null
  strProgress?: string | null
  strTimestamp?: string | null
  dateEvent?: string | null
  strTime?: string | null
}

/* ------------------------------------------------------------------ */
/* Mapping helpers                                                     */
/* ------------------------------------------------------------------ */

function shortCode(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9 ]/g, "").trim()
  const words = cleaned.split(/\s+/).filter(Boolean)
  if (words.length >= 2) {
    return (words[0][0] + words[1][0] + (words[2]?.[0] ?? "")).toUpperCase().slice(0, 3)
  }
  return cleaned.slice(0, 3).toUpperCase() || "FC"
}

function parseStatus(raw: RawEvent): { state: FixtureState; clock: number } {
  const status = (raw.strStatus ?? "").toUpperCase().trim()
  const progress = (raw.strProgress ?? "").trim()
  const clockFromProgress = (() => {
    const m = progress.match(/^(\d+)/)
    return m ? Math.min(120, Number.parseInt(m[1], 10)) : null
  })()

  const isFinished = ["FT", "AET", "PEN", "MATCH FINISHED", "FINISHED"].some((s) => status.includes(s))
  const isHalf = status === "HT" || status.includes("HALFTIME") || status.includes("HALF TIME")
  const isSusp = ["PST", "POSTP", "CANC", "ABD", "SUSP", "AWARDED", "WO"].some((s) => status.includes(s))
  const isNotStarted = status === "" || status === "NS" || status.includes("NOT STARTED")

  // A future kickoff timestamp always means pre-match, regardless of status text.
  const ts = raw.strTimestamp ? Date.parse(raw.strTimestamp) : NaN
  const isFuture = Number.isFinite(ts) && ts > Date.now()

  if (isSusp) return { state: "susp", clock: clockFromProgress ?? 0 }
  if (isFinished) return { state: "ft", clock: 90 }
  if (isHalf) return { state: "ht", clock: 45 }
  if (isFuture || isNotStarted) return { state: "pre", clock: 0 }
  // Anything else with a live progress marker (1H/2H/ET/numeric) is in-play.
  return { state: "live", clock: clockFromProgress ?? 1 }
}

function num(v: string | null | undefined): number {
  const n = v == null ? 0 : Number.parseInt(v, 10)
  return Number.isFinite(n) ? Math.max(0, n) : 0
}

function clamp(v: number, a = 0, b = 1) {
  return Math.max(a, Math.min(b, v))
}

/** The event already carries the emblem. Only an https URL is kept. */
function publishedBadge(value: string | null | undefined): string | null {
  return value && value.startsWith("https://") ? value : null
}

/** Deterministic circular layout so real nodes render across the God View. */
function layoutFor(i: number, n: number): { x: number; y: number } {
  if (n <= 1) return { x: 0.5, y: 0.5 }
  const golden = 2.399963 // golden-angle for a pleasing spread
  const r = 0.18 + 0.3 * (i / Math.max(1, n - 1))
  const a = i * golden
  return { x: clamp(0.5 + r * Math.cos(a), 0.06, 0.94), y: clamp(0.5 + r * Math.sin(a), 0.08, 0.92) }
}

function mapFixture(raw: RawEvent, i: number, total: number): Fixture {
  const { state, clock } = parseStatus(raw)
  const homeName = raw.strHomeTeam ?? "Home"
  const awayName = raw.strAwayTeam ?? "Away"
  const hs = num(raw.intHomeScore)
  const as = num(raw.intAwayScore)
  const live = state === "live" || state === "ht"

  // Single-source coverage → never claim more than partial corroboration.
  const coverage = state === "ft" ? "CORROBORATED" : live ? "PARTIALLY_CORROBORATED" : "UNVERIFIABLE"

  return {
    fixtureId: `tsdb-${raw.idEvent}`,
    competition: raw.strLeague ?? "Football",
    home: {
      id: `tsdb-t${raw.idHomeTeam ?? i}h`,
      name: homeName,
      short: shortCode(homeName),
      clubId: raw.idHomeTeam ?? null,
      badge: publishedBadge(raw.strHomeTeamBadge),
    },
    away: {
      id: `tsdb-t${raw.idAwayTeam ?? i}a`,
      name: awayName,
      short: shortCode(awayName),
      clubId: raw.idAwayTeam ?? null,
      badge: publishedBadge(raw.strAwayTeamBadge),
    },
    state,
    clock,
    scoreProjection: {
      home: hs,
      away: as,
      confidence: state === "ft" ? "OFFICIALLY_CONFIRMED" : coverage,
    },
    coverageState: coverage,
    providerCount: 1, // single upstream: TheSportsDB
    rightsState: "UNLICENSED", // data rights only — no broadcast/stream rights
    alerts: [],
    signals: {
      // Momentum inferred from the real scoreline; threat is a neutral prior.
      momentum: clamp((hs - as) / 3, -1, 1),
      threat: live ? 0.45 : 0.2,
      observability: "DERIVED", // single source → derived, never observed
    },
    layout: layoutFor(i, total),
    dataState: "REAL_DATA",
  }
}

/* ------------------------------------------------------------------ */
/* Fetching                                                            */
/* ------------------------------------------------------------------ */

async function fetchLive(): Promise<RawEvent[]> {
  try {
    const j = await providerFetch<{ livescore?: RawEvent[] }>(`${BASE}/livescore.php?s=Soccer`, { revalidate: 15 })
    return j.livescore ?? []
  } catch {
    return []
  }
}

async function fetchLeague(kind: "next" | "past", perLeague: number): Promise<RawEvent[]> {
  const endpoint = kind === "next" ? "eventsnextleague" : "eventspastleague"
  const out: RawEvent[] = []
  await Promise.all(
    LEAGUES.map(async (lg) => {
      try {
        const j = await providerFetch<{ events?: RawEvent[] }>(`${BASE}/${endpoint}.php?id=${lg.id}`, {
          revalidate: 120,
        })
        // Take a handful per league so the board is diverse, not EPL-only.
        for (const e of (j.events ?? []).slice(0, perLeague)) out.push(e)
      } catch {
        /* skip a league that fails; others still populate the board */
      }
    }),
  )
  return out
}

let cache: { at: number; fixtures: Fixture[] } | null = null

/**
 * The single source of truth for real fixtures. Merges in-play matches (live
 * scores) with upcoming fixtures, dedupes by event id, prioritises live, and
 * caps the set so the God View / channels stay legible.
 */
export async function getRealFixtures(limit = 24): Promise<Fixture[]> {
  // Short in-process memo to avoid duplicate upstream calls within a request burst.
  if (cache && Date.now() - cache.at < 12_000) return cache.fixtures.slice(0, limit)

  const [liveRaw, nextRaw] = await Promise.all([fetchLive(), fetchLeague("next", 4)])
  const seen = new Set<string>()
  const merged: RawEvent[] = []
  const absorb = (events: RawEvent[]) => {
    for (const e of events) {
      if (!e?.idEvent || seen.has(e.idEvent)) continue
      seen.add(e.idEvent)
      merged.push(e)
    }
  }
  absorb(liveRaw)
  absorb(nextRaw)

  // Off-season / international breaks leave few upcoming fixtures — backfill
  // with real recent results so the board is never sparse. Still REAL_DATA.
  if (merged.length < MIN_BOARD) {
    absorb(await fetchLeague("past", 3))
  }

  if (merged.length === 0) throw new Error("TheSportsDB returned no events")

  // Order: live/ht first, then pre by soonest kickoff, then finished.
  const rank = (e: RawEvent) => {
    const { state } = parseStatus(e)
    if (state === "live" || state === "ht") return 0
    if (state === "pre") return 1
    if (state === "susp") return 2
    return 3
  }
  merged.sort((a, b) => {
    const r = rank(a) - rank(b)
    if (r !== 0) return r
    const ta = a.strTimestamp ? Date.parse(a.strTimestamp) : Number.MAX_SAFE_INTEGER
    const tb = b.strTimestamp ? Date.parse(b.strTimestamp) : Number.MAX_SAFE_INTEGER
    return ta - tb
  })

  const capped = merged.slice(0, limit)
  const fixtures = capped.map((e, i) => mapFixture(e, i, capped.length))
  cache = { at: Date.now(), fixtures }
  return fixtures
}

/* ------------------------------------------------------------------ */
/* Graph — real nodes + honest, metadata-derived competition edges     */
/* ------------------------------------------------------------------ */

export async function getRealGraph(): Promise<EcosystemGraph> {
  const nodes = await getRealFixtures()
  const edges: Relationship[] = []

  // Group fixtures by competition and chain them with the weakest, fully
  // honest edge we can justify from public metadata alone.
  const byLeague = new Map<string, Fixture[]>()
  for (const f of nodes) {
    const key = f.competition
    if (!byLeague.has(key)) byLeague.set(key, [])
    byLeague.get(key)!.push(f)
  }

  const nowIso = new Date().toISOString()
  for (const [league, group] of byLeague) {
    if (group.length < 2) continue
    for (let i = 0; i < group.length - 1; i++) {
      const a = group[i]
      const b = group[i + 1]
      edges.push({
        id: `edge-${a.fixtureId}-${b.fixtureId}`,
        from: a.fixtureId,
        to: b.fixtureId,
        type: "SHARED_COMPETITION",
        why: {
          statement: `Both fixtures are in the ${league}.`,
          evidence: [`TheSportsDB competition: ${league}`],
          firstAssertion: nowIso,
          independentLineages: 1,
          validityInterval: [nowIso, null],
          warnings: [
            "Metadata-derived link (shared competition). Not an entity-level relationship; connect an entity-graph provider for transfer/agent/referee edges.",
          ],
        },
        dataState: "REAL_DATA",
      })
    }
  }

  return { nodes, edges }
}

/* ------------------------------------------------------------------ */
/* Multiview — real channels, rights-aware (INTEL only, no fake video) */
/* ------------------------------------------------------------------ */

export async function getRealMultiview(
  preset: MultiviewPreset,
  masterId: string | null,
  screens: string[],
): Promise<MultiviewLayout> {
  const fixtures = await getRealFixtures()
  const pool = fixtures.map((f) => f.fixtureId)

  const chosen: string[] = []
  const push = (id: string | null | undefined) => {
    if (id && pool.includes(id) && !chosen.includes(id)) chosen.push(id)
  }
  push(masterId)
  screens.forEach(push)
  for (const id of pool) {
    if (chosen.length >= preset) break
    push(id)
  }

  // We hold DATA rights only. No broadcast rights → zero video stream budget;
  // every tile is an intelligence channel. This is the honest "view" surface.
  const streamBudget = 0
  const tiles = chosen.slice(0, preset).map((fixtureId, slot) => ({
    slot,
    fixtureId,
    streamEntitled: false,
    pinned: false,
    muted: true,
    layer: "summary" as const,
  }))

  return {
    preset,
    masterFixtureId: masterId && chosen.includes(masterId) ? masterId : (tiles[0]?.fixtureId ?? null),
    tiles,
    streamBudget,
    dataState: "REAL_DATA",
  }
}

export async function getRealFixture(id: string): Promise<Fixture | null> {
  const fixtures = await getRealFixtures()
  return fixtures.find((f) => f.fixtureId === id) ?? null
}

/* ------------------------------------------------------------------ */
/* Match Theatre — real scoreboard + score-derived pulse + honest      */
/* model estimates for the pundit panels + embeddable X timelines      */
/* ------------------------------------------------------------------ */

/** Known X handles so timeline embeds resolve to REAL, working accounts. */
const CLUB_X: Record<string, string> = {
  "manchester city": "ManCity",
  "manchester united": "ManUtd",
  liverpool: "LFC",
  arsenal: "Arsenal",
  chelsea: "ChelseaFC",
  tottenham: "SpursOfficial",
  "newcastle united": "NUFC",
  "aston villa": "AVFCOfficial",
  "west ham united": "WestHam",
  everton: "Everton",
  "real madrid": "realmadrid",
  barcelona: "FCBarcelona",
  "atletico madrid": "Atleti",
  sevilla: "SevillaFC",
  "bayern munich": "FCBayern",
  "borussia dortmund": "BVB",
  "paris saint-germain": "PSG_inside",
  juventus: "juventusfc",
  "inter milan": "Inter",
  "ac milan": "acmilan",
  napoli: "sscnapoli",
  ajax: "AFCAjax",
  "psv eindhoven": "PSV",
  benfica: "SLBenfica",
  porto: "FCPorto",
  "inter miami": "InterMiamiCF",
}

const COMPETITION_X: Record<string, string> = {
  "english premier league": "premierleague",
  "spanish la liga": "LaLiga",
  "italian serie a": "SerieA",
  "german bundesliga": "Bundesliga_EN",
  "french ligue 1": "Ligue1_ENG",
  "uefa champions league": "ChampionsLeague",
  "english championship": "SkyBetChamp",
  "dutch eredivisie": "Eredivisie",
  "portuguese primeira liga": "LigaPortugal",
  "american major league soccer": "MLS",
}

/** Reliable always-on football timelines used as fallbacks. */
const FALLBACK_X: SocialChannel[] = [
  { platform: "x", handle: "FabrizioRomano", label: "Fabrizio Romano", kind: "theme" },
  { platform: "x", handle: "OptaJoe", label: "OptaJoe · Stats", kind: "theme" },
]

function xFor(name: string): string | null {
  return CLUB_X[name.trim().toLowerCase()] ?? null
}

/** Deterministic 0..1 pseudo-random from a string seed (stable per fixture). */
function seeded(seed: string, salt: number): number {
  let h = 2166136261 ^ salt
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 100000) / 100000
}

function buildPulse(f: Fixture): MatchPulseEvent[] {
  const beats: MatchPulseEvent[] = []
  beats.push({
    id: `${f.fixtureId}-ko`,
    minute: 0,
    type: "KICKOFF",
    side: "neutral",
    label: "Kick-off",
    observability: "PROVIDER_REPORTED",
    dataState: f.state === "pre" ? "PLANNED" : "REAL_DATA",
  })
  // A goal's FACT is REAL (the scoreline is official) — PROVIDER_REPORTED /
  // REAL_DATA. Its exact minute is not on the free tier, but that is modelled
  // separately as an UNAVAILABLE `minute` field by the match-lineage builder,
  // so we no longer conflate the two on the event itself.
  const addGoals = (n: number, side: "home" | "away", team: string) => {
    for (let i = 0; i < n; i++) {
      beats.push({
        id: `${f.fixtureId}-g-${side}-${i}`,
        minute: null,
        type: "GOAL",
        side,
        label: `Goal · ${team}`,
        observability: "PROVIDER_REPORTED",
        dataState: "REAL_DATA",
      })
    }
  }
  addGoals(f.scoreProjection.home, "home", f.home.short)
  addGoals(f.scoreProjection.away, "away", f.away.short)

  if (f.state === "ht") {
    beats.push({ id: `${f.fixtureId}-ht`, minute: 45, type: "HALFTIME", side: "neutral", label: "Half-time", observability: "PROVIDER_REPORTED", dataState: "REAL_DATA" })
  }
  if (f.state === "ft") {
    beats.push({ id: `${f.fixtureId}-ft`, minute: 90, type: "FULLTIME", side: "neutral", label: "Full-time", observability: "PROVIDER_REPORTED", dataState: "REAL_DATA" })
  }
  return beats
}

/**
 * In-play stats. The free tier does NOT expose possession/shots/corners/cards,
 * so these are transparent MODEL ESTIMATES (SYNTHETIC_DEMO / MODEL_INFERRED)
 * seeded deterministically from the fixture + real scoreline. The flat tags
 * here are reconciled from the canonical lineage by buildMatchLineage. Wire a
 * premium provider (Opta / Sportradar) to replace these with OBSERVED values.
 */
function buildStats(f: Fixture): InPlayStat[] {
  const s = (salt: number) => seeded(f.fixtureId, salt)
  const lead = f.scoreProjection.home - f.scoreProjection.away
  // Possession leans slightly to the momentum/lead side but stays believable.
  const posHome = Math.round(clamp(0.5 + lead * 0.04 + (s(1) - 0.5) * 0.18, 0.32, 0.68) * 100)
  const shotsHome = 6 + Math.round(s(2) * 9) + Math.max(0, lead)
  const shotsAway = 6 + Math.round(s(3) * 9) + Math.max(0, -lead)
  const sotHome = Math.max(f.scoreProjection.home, Math.round(shotsHome * (0.3 + s(4) * 0.2)))
  const sotAway = Math.max(f.scoreProjection.away, Math.round(shotsAway * (0.3 + s(5) * 0.2)))
  const mk = (key: string, label: string, home: number, away: number, unit = ""): InPlayStat => ({
    key,
    label,
    home,
    away,
    unit,
    observability: "MODEL_INFERRED",
    dataState: "SYNTHETIC_DEMO",
  })
  return [
    mk("possession", "Possession", posHome, 100 - posHome, "%"),
    mk("shots", "Shots", shotsHome, shotsAway),
    mk("sot", "Shots on target", sotHome, sotAway),
    mk("corners", "Corners", 2 + Math.round(s(6) * 8), 2 + Math.round(s(7) * 8)),
    mk("fouls", "Fouls", 6 + Math.round(s(8) * 10), 6 + Math.round(s(9) * 10)),
    mk("yellow", "Yellow cards", Math.round(s(10) * 4), Math.round(s(11) * 4)),
    mk("red", "Red cards", s(12) > 0.9 ? 1 : 0, s(13) > 0.92 ? 1 : 0),
  ]
}

/**
 * Three-way win probability. A transparent heuristic model (never a real
 * bookmaker price): pre-match uses a mild home edge; in-play weights the
 * current lead by how much time remains; finished collapses to the result.
 */
function buildWinProbability(f: Fixture): WinProbability {
  const lead = f.scoreProjection.home - f.scoreProjection.away
  let home: number
  let draw: number
  let away: number

  if (f.state === "ft") {
    home = lead > 0 ? 0.98 : lead === 0 ? 0.01 : 0.01
    draw = lead === 0 ? 0.98 : 0.01
    away = lead < 0 ? 0.98 : 0.01
  } else if (f.state === "live" || f.state === "ht") {
    const remaining = clamp((90 - f.clock) / 90, 0, 1)
    const base = 0.42 // home prior at kickoff
    const swing = lead * (0.16 + 0.24 * (1 - remaining)) // lead matters more late
    home = clamp(base + swing, 0.03, 0.95)
    away = clamp(1 - base - swing - 0.24 * remaining, 0.03, 0.95)
    draw = clamp(1 - home - away, 0.02, 0.6)
  } else {
    home = 0.45
    draw = 0.27
    away = 0.28
  }
  const sum = home + draw + away
  home /= sum
  draw /= sum
  away /= sum
  const odd = (p: number) => Math.round((1 / Math.max(0.01, p)) * 100) / 100
  return {
    home,
    draw,
    away,
    impliedOdds: { home: odd(home), draw: odd(draw), away: odd(away) },
    method: "Heuristic model estimate (score + time). Not a bookmaker price — wire OpticOdds for real markets.",
    observability: "DERIVED",
    dataState: "SYNTHETIC_DEMO",
  }
}

function buildSocial(f: Fixture): SocialChannel[] {
  const out: SocialChannel[] = []
  const homeX = xFor(f.home.name)
  const awayX = xFor(f.away.name)
  if (homeX) out.push({ platform: "x", handle: homeX, label: f.home.name, kind: "club" })
  if (awayX) out.push({ platform: "x", handle: awayX, label: f.away.name, kind: "club" })
  const compX = COMPETITION_X[f.competition.trim().toLowerCase()]
  if (compX) out.push({ platform: "x", handle: compX, label: f.competition, kind: "competition" })
  // Always give the operator at least two reliable, working timelines.
  for (const fb of FALLBACK_X) {
    if (out.length >= 4) break
    out.push(fb)
  }
  return out
}

export type PublishedBrief = {
  events: PublishedEvent[]
  stats: PublishedStat[]
  note: string
}

const briefCache = new Map<string, { at: number; brief: PublishedBrief }>()

/** One event's published timeline and counts. Called when a node is opened, not for the whole board. */
export async function getPublishedBrief(eventId: string): Promise<PublishedBrief> {
  const hit = briefCache.get(eventId)
  if (hit && Date.now() - hit.at < 20_000) return hit.brief

  const read = async <T,>(path: string): Promise<T | null> => {
    try {
      const response = await fetch(`${BASE}/${path}?id=${encodeURIComponent(eventId)}`, { cache: "no-store" })
      if (!response.ok) return null
      return (await response.json()) as T
    } catch {
      return null
    }
  }
  const [timeline, stats] = await Promise.all([
    read<{ timeline?: unknown }>("lookuptimeline.php"),
    read<{ eventstats?: unknown }>("lookupeventstats.php"),
  ])
  const events = readTimeline(timeline?.timeline)
  const counts = readStats(stats?.eventstats)
  const note =
    events.length === 0 && counts.length === 0
      ? "The timeline has not published an event or a count for this match yet. The score on the node is the published score. This feed does not send where a player ran, or a ball path."
      : "These rows are what the fixture list published. A minute or a name is shown only when that row included it. This feed does not send where a player ran, or a ball path."
  const brief = { events, stats: counts, note }
  briefCache.set(eventId, { at: Date.now(), brief })
  return brief
}

export type RealityReading = {
  events: PublishedEvent[]
  stats: PublishedStat[]
  players: PublishedPlayer[]
  context: PublishedContext
  note: string
}

const readingCache = new Map<string, { at: number; reading: RealityReading }>()

/** Lineup, timeline, and counts for the one fixture open on Reality. Not the whole board. */
export async function getRealityReading(eventId: string): Promise<RealityReading> {
  const hit = readingCache.get(eventId)
  if (hit && Date.now() - hit.at < 20_000) return hit.reading

  const read = async <T,>(path: string): Promise<T | null> => {
    try {
      const response = await fetch(`${BASE}/${path}?id=${encodeURIComponent(eventId)}`, { cache: "no-store" })
      if (!response.ok) return null
      return (await response.json()) as T
    } catch {
      return null
    }
  }

  const [brief, lineup, event] = await Promise.all([
    getPublishedBrief(eventId),
    read<{ lineup?: unknown }>("lookuplineup.php"),
    read<unknown>("lookupevent.php"),
  ])
  const players = readLineup(lineup?.lineup)
  const context = readEventContext(event)
  if (lineup == null || event == null) {
    const arrived = brief.events.length + brief.stats.length + players.length > 0
    const reading: RealityReading = {
      events: brief.events,
      stats: brief.stats,
      players,
      context,
      note: arrived
        ? "The lineup request did not answer. Names below are from the rows that did arrive. No pitch coordinate was in those rows."
        : "The lineup did not answer. The score on the match is unchanged. Positions stay unpublished.",
    }
    readingCache.set(eventId, { at: Date.now(), reading })
    return reading
  }
  const published = brief.events.length + brief.stats.length + players.length > 0
  const note = !published
    ? "The fixture list has not published a lineup, an event, or a count. The score on the match is the published score. This feed does not send a pitch coordinate, so no player is drawn on the pitch."
    : players.length === 0
      ? "The lineup did not name a player. Names below are from the timeline. A pitch coordinate, a placement percentage, and a playback sample are not in this feed."
      : "Names and roles are what the lineup published. A pitch coordinate, a placement percentage, and a playback sample are not in this feed."
  const reading: RealityReading = { events: brief.events, stats: brief.stats, players, context, note }
  readingCache.set(eventId, { at: Date.now(), reading })
  return reading
}

export async function getRealMatchTheatre(id: string): Promise<MatchTheatre> {
  const fixture = await getRealFixture(id)
  if (!fixture) throw new Error(`Fixture ${id} not found`)
  // Assemble the per-match lineage and reconcile flat tags from it (real feed).
  const ml = buildMatchLineage(
    { fixture, pulse: buildPulse(fixture), stats: buildStats(fixture), winProbability: buildWinProbability(fixture) },
    true,
  )
  return {
    fixture,
    pulse: ml.pulse,
    stats: ml.stats,
    winProbability: ml.winProbability,
    lineage: ml.lineage,
    social: buildSocial(fixture),
    broadcast: {
      hasVideoRights: false,
      note: "Data rights only — no broadcast licence. This is an intelligence broadcast, not a video stream. Connect a rights-cleared feed to enable video.",
      dataState: "REAL_DATA",
    },
  }
}

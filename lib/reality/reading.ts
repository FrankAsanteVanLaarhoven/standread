import type { PublishedContext, PublishedPlayer } from "../server/providers/lineup-read"
import type { PublishedEvent, PublishedStat } from "../server/providers/timeline-read"

export type { PublishedContext, PublishedEvent, PublishedPlayer, PublishedStat }

export const EMPTY_CONTEXT: PublishedContext = {
  venue: null,
  weather: null,
  official: null,
  homeFormation: null,
  awayFormation: null,
}

export type NamedPerson = PublishedPlayer & { source: "lineup" | "timeline" }

/** Lineup names first. A timeline name is added only when the lineup did not already list them. */
export function namedPeople(players: PublishedPlayer[], events: PublishedEvent[]): NamedPerson[] {
  const out: NamedPerson[] = players.map((player) => ({
    ...player,
    photo: player.photo ?? events.find((event) => event.player?.toLowerCase() === player.name.toLowerCase())?.photo ?? null,
    source: "lineup",
  }))
  const seen = new Set(out.map((player) => player.name.toLowerCase()))
  for (const event of events) {
    if (!event.player) continue
    const key = event.player.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      id: `timeline-${event.id}`,
      name: event.player,
      team: event.team,
      side: event.side,
      role: null,
      number: null,
      substitute: false,
      photo: event.photo,
      source: "timeline",
    })
  }
  return out
}

export function eventsFor(name: string, events: PublishedEvent[]): PublishedEvent[] {
  const key = name.toLowerCase()
  return events.filter((event) => event.player?.toLowerCase() === key || event.other?.toLowerCase() === key)
}

export type ReadingStatus = "published" | "partial" | "not_in_feed"

export type ReportSection = {
  id: string
  title: string
  status: ReadingStatus
  body: string[]
}

export type ObservedPlayer = {
  name: string
  team: "home" | "away"
  role: string
  x: number
  y: number
  photo: string | null
}

export type ObservedSample = {
  asOf: string
  players: ObservedPlayer[]
  ball: { x: number; y: number } | null
}

export type ReadingFixture = {
  fixtureId: string
  competition: string
  home: string
  away: string
  state: string
  clock: number
  score: string
  dataState: string
  venue: string | null
  official: string | null
}

export type ReadingInput = {
  fixture: ReadingFixture
  events: PublishedEvent[]
  stats: PublishedStat[]
  players: PublishedPlayer[]
  context: PublishedContext
  observed: ObservedSample | null
  generatedAt: string
}

export type MatchReading = {
  document: "standread.match-reading"
  version: 1
  generatedAt: string
  fixture: ReadingFixture
  provenance: {
    source: string
    positionsRecorded: false
    playback: "one sample, no history" | "not in the feed"
  }
  sections: ReportSection[]
}

export const READING_SECTIONS: readonly { id: string; title: string }[] = [
  { id: "identity", title: "Match" },
  { id: "lineup", title: "Lineup and roles" },
  { id: "placement", title: "Placement, positioning, and playback" },
  { id: "shape", title: "Formations, high line, and low block" },
  { id: "possession", title: "Possession" },
  { id: "counts", title: "Published counts" },
  { id: "timeline", title: "Timeline" },
  { id: "prognosis", title: "Prognosis and anticipated outcome" },
  { id: "recommendations", title: "Recommendations" },
  { id: "fitness", title: "Fitness and when to change" },
  { id: "swot", title: "SWOT" },
  { id: "kpis", title: "KPIs" },
  { id: "pros", title: "Pros and cons" },
  { id: "weather", title: "Weather and wind" },
  { id: "matchups", title: "Previous meetings and matchups" },
  { id: "physics", title: "Physical profile" },
  { id: "technique", title: "Confidence, control, and acceptance" },
  { id: "phases", title: "Defence, attacks, and set pieces" },
  { id: "goalkeeper", title: "Goalkeeper" },
  { id: "boundary", title: "What this reading does not contain" },
]

type ScenePlayer = {
  displayName: string
  team: "home" | "away"
  role: string
  x: number
  y: number
  imageRef?: string | null
  imageRights?: string
}

type SceneLike = {
  trackingState: string
  asOf: string
  players: ScenePlayer[]
  ball?: { x: number; y: number } | null
}

function onPitch(x: number, y: number) {
  return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 100 && y >= 0 && y <= 100
}

/** Tokens are drawn only when the report says tracking is connected and the scene says the feed observed them. */
export function observedSample(scene: SceneLike | null, trackingAvailable: boolean): ObservedSample | null {
  if (!trackingAvailable || !scene) return null
  if (scene.trackingState !== "LIVE_TRACKING" && scene.trackingState !== "FREEZE_FRAME") return null
  const players = scene.players.flatMap((player) => {
    if (!player.displayName || !onPitch(player.x, player.y)) return []
    const photo =
      player.imageRights === "LICENSED" && player.imageRef?.startsWith("https://") ? player.imageRef : null
    return [{ name: player.displayName, team: player.team, role: player.role, x: player.x, y: player.y, photo }]
  })
  if (players.length === 0) return null
  const ball = scene.ball && onPitch(scene.ball.x, scene.ball.y) ? { x: scene.ball.x, y: scene.ball.y } : null
  return { asOf: scene.asOf, players, ball }
}

export function scoreLine(state: string, home: number | null, away: number | null): string {
  const started = state === "live" || state === "ht" || state === "ft" || state === "susp"
  if (!started || home == null || away == null || !Number.isFinite(home) || !Number.isFinite(away)) return "v"
  return `${home}–${away}`
}

export function clockLine(state: string, clock: number): string {
  if (state === "pre") return "Not started"
  if (state === "ht") return "Half time"
  if (state === "ft") return "Full time"
  if (state === "susp") return "Stopped"
  if (!Number.isInteger(clock) || clock < 0) return "Clock not published"
  return `${clock} minutes`
}

function formatNum(value: number) {
  return Number.isInteger(value) ? String(value) : String(value)
}

function statLine(stat: PublishedStat, home: string, away: string) {
  return `${stat.label}: ${home} ${formatNum(stat.home)}, ${away} ${formatNum(stat.away)}.`
}

function eventLine(event: PublishedEvent) {
  const minute = event.minute == null ? "Minute not published" : `${event.minute} minutes`
  const who = event.player ?? "Player not published"
  const team = event.team ? `, ${event.team}` : ""
  const other = event.other ? `, with ${event.other}` : ""
  return `${minute}: ${event.kind}, ${who}${team}${other}.`
}

function playerLine(player: PublishedPlayer) {
  const team = player.team ?? "team not published"
  const role = player.role ?? "role not published"
  const number = player.number ?? "not published"
  const bench = player.substitute ? ", substitute" : ""
  return `${player.name}, ${team}, ${role}, number ${number}${bench}.`
}

function isKeeper(player: PublishedPlayer) {
  return player.role != null && /goalkeep|^gk$/i.test(player.role.trim())
}

function section(id: string, title: string, status: ReadingStatus, body: string[]): ReportSection {
  return { id, title, status, body }
}

function buildNamed(input: ReadingInput, id: string, title: string): ReportSection {
  const { fixture, events, stats, players, context, observed } = input
  const home = fixture.home
  const away = fixture.away

  switch (id) {
    case "identity": {
      const body = [
        fixture.dataState === "REAL_DATA"
          ? "This score and clock are the published fixture."
          : "This match is a demonstration. The names below are not a live fixture.",
        `${home} v ${away}.`,
        `Competition: ${fixture.competition}.`,
        `Score: ${fixture.score}.`,
        `Clock: ${clockLine(fixture.state, fixture.clock)}.`,
        context.venue ? `Venue: ${context.venue}.` : "Venue: not in the feed.",
        context.official ? `Official: ${context.official}.` : "Official: not in the feed.",
      ]
      const missing = !context.venue || !context.official
      return section(id, title, missing ? "partial" : "published", body)
    }
    case "lineup":
      if (players.length === 0) {
        return section(id, title, "not_in_feed", ["The lineup was not published.", "No role was published."])
      }
      return section(id, title, "published", [
        "These are the players the lineup named. A short list is the feed, not a completed eleven.",
        ...players.map(playerLine),
        "A portrait is shown only when that row sent an https image.",
      ])
    case "placement": {
      const missing = [
        "Placement percentage: not in the feed.",
        "Playback history: not in the feed.",
      ]
      if (!observed) {
        return section(id, title, "not_in_feed", [
          "No pitch coordinate was published.",
          ...missing,
          "Nothing was recorded for playback.",
        ])
      }
      return section(id, title, "partial", [
        `One observed sample at ${observed.asOf}. These coordinates are that instant only.`,
        ...observed.players.map((player) => `${player.name} (${player.team}) ${player.role}: x ${player.x}, y ${player.y}.`),
        observed.ball ? `Ball: x ${observed.ball.x}, y ${observed.ball.y}.` : "Ball coordinate: not in the feed.",
        ...missing,
        "This file keeps this sample only.",
      ])
    }
    case "shape": {
      const body = [
        context.homeFormation ? `${home} formation: ${context.homeFormation}.` : `${home} formation: not in the feed.`,
        context.awayFormation ? `${away} formation: ${context.awayFormation}.` : `${away} formation: not in the feed.`,
        "High line: not in the feed.",
        "Low block: not in the feed.",
      ]
      const any = Boolean(context.homeFormation || context.awayFormation)
      return section(id, title, any ? "partial" : "not_in_feed", body)
    }
    case "possession": {
      const rows = stats.filter((stat) => /possession/i.test(stat.label))
      if (rows.length === 0) return section(id, title, "not_in_feed", ["Possession: not in the feed."])
      return section(id, title, "published", [
        ...rows.map((stat) => statLine(stat, home, away)),
        "This is the figure the list published. It is not a placement percentage.",
      ])
    }
    case "counts":
      if (stats.length === 0) return section(id, title, "not_in_feed", ["No home-and-away count was published."])
      return section(id, title, "published", stats.map((stat) => statLine(stat, home, away)))
    case "timeline":
      if (events.length === 0) return section(id, title, "not_in_feed", ["No named event was published."])
      return section(id, title, "published", events.map(eventLine))
    case "prognosis":
      return section(id, title, "not_in_feed", [
        "No anticipated result was published.",
        "No progression was published.",
        "No outcome probability was published.",
        "This reading does not estimate one.",
      ])
    case "recommendations":
      return section(id, title, "not_in_feed", ["No recommendation was published."])
    case "fitness": {
      const changes = events.filter((event) => /sub/i.test(event.kind))
      if (changes.length === 0) {
        return section(id, title, "not_in_feed", [
          "Fitness: not in the feed.",
          "A best minute to change a player: not in the feed.",
          "Probability of a positive impact: not in the feed.",
        ])
      }
      return section(id, title, "partial", [
        "The list published these changes. It did not publish fitness, involvement, or a best minute.",
        ...changes.map(eventLine),
        "Probability of a positive impact: not in the feed.",
      ])
    }
    case "swot":
      return section(id, title, "not_in_feed", [
        "Strengths: not in the feed.",
        "Weaknesses: not in the feed.",
        "Opportunities: not in the feed.",
        "Threats: not in the feed.",
      ])
    case "kpis":
      if (stats.length === 0) return section(id, title, "not_in_feed", ["No KPI was published."])
      return section(id, title, "partial", [
        "The published counts are the only KPIs in the feed. No target was published.",
        ...stats.map((stat) => statLine(stat, home, away)),
      ])
    case "pros":
      return section(id, title, "not_in_feed", ["Pros: not in the feed.", "Cons: not in the feed."])
    case "weather":
      if (!context.weather) {
        return section(id, title, "not_in_feed", [
          "Weather: not in the feed.",
          "Wind direction: not in the feed.",
          "Forecast: not in the feed.",
        ])
      }
      return section(id, title, "partial", [`Weather: ${context.weather}.`, "Wind direction: not in the feed.", "Forecast: not in the feed."])
    case "matchups":
      return section(id, title, "not_in_feed", [
        "Previous meetings: not in the feed.",
        "Player matchups: not in the feed.",
        "Superiority: not in the feed.",
      ])
    case "physics":
      return section(id, title, "not_in_feed", [
        "Height, weight, strength, pace, and the other physical labels were not published with this lineup.",
      ])
    case "technique":
      return section(id, title, "not_in_feed", [
        "Confidence: not in the feed.",
        "Ball control: not in the feed.",
        "Ball acceptance: not in the feed.",
      ])
    case "phases": {
      const rows = stats.filter((stat) =>
        /shot|pass|tackle|foul|corner|free kick|cross|save|offside|clearance|intercept|aerial|dribble/i.test(stat.label),
      )
      const tail = [
        "Free-kick distance: not in the feed.",
        "Shot range: not in the feed.",
        "A grade for defending or attacking: not in the feed.",
      ]
      if (rows.length === 0) return section(id, title, "not_in_feed", tail)
      return section(id, title, "partial", [...rows.map((stat) => statLine(stat, home, away)), ...tail])
    }
    case "goalkeeper": {
      const keepers = players.filter(isKeeper)
      const gap = "Dive side, time to get down and up, catch or punch, handling, kicking, delivery, and passing were not published."
      if (keepers.length === 0) {
        return section(id, title, "not_in_feed", ["No goalkeeper was named in the published lineup.", gap])
      }
      return section(id, title, "partial", [
        ...keepers.map((player) => `The lineup names ${player.name} (${player.team ?? "team not published"}) as ${player.role}.`),
        gap,
      ])
    }
    default:
      return section(id, title, "not_in_feed", [])
  }
}

export function buildMatchReading(input: ReadingInput): MatchReading {
  const context = input.context ?? EMPTY_CONTEXT
  const ready = { ...input, context }
  const sections = READING_SECTIONS.map((item) => buildNamed(ready, item.id, item.title))
  const boundary = sections.find((item) => item.id === "boundary")
  const gaps = sections.filter((item) => item.id !== "boundary" && item.status !== "published")
  if (boundary) {
    boundary.status = gaps.length === 0 ? "published" : "partial"
    boundary.body =
      gaps.length === 0
        ? ["Every heading above was published in full."]
        : [
            "These headings are missing from the feed, or only part of the heading was published.",
            ...gaps.map((item) => `${item.title}: ${item.status === "not_in_feed" ? "not in the feed" : "published in part"}.`),
          ]
  }
  return {
    document: "standread.match-reading",
    version: 1,
    generatedAt: input.generatedAt,
    fixture: input.fixture,
    provenance: {
      source: input.fixture.dataState === "REAL_DATA" ? "The published fixture list" : "Demonstration",
      positionsRecorded: false,
      playback: input.observed ? "one sample, no history" : "not in the feed",
    },
    sections,
  }
}

function esc(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] as string)
}

function statusLabel(status: ReadingStatus) {
  if (status === "published") return "Published"
  if (status === "partial") return "Published in part"
  return "Not in the feed"
}

export function readingText(doc: MatchReading): string {
  const lines = [
    "STANDREAD MATCH READING",
    `${doc.fixture.home} v ${doc.fixture.away}`,
    `Score: ${doc.fixture.score}`,
    `Generated: ${doc.generatedAt}`,
    `Source: ${doc.provenance.source}`,
    `Playback: ${doc.provenance.playback}`,
    "",
  ]
  for (const item of doc.sections) {
    lines.push(item.title.toUpperCase())
    lines.push(statusLabel(item.status))
    lines.push(...item.body, "")
  }
  return lines.join("\n")
}

export function readingHtml(doc: MatchReading): string {
  const blocks = doc.sections
    .map(
      (item) => `<section id="section-${esc(item.id)}">
        <h2>${esc(item.title)}</h2>
        <p class="status">${esc(statusLabel(item.status))}</p>
        ${item.body.map((line) => `<p>${esc(line)}</p>`).join("")}
      </section>`,
    )
    .join("")
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(doc.fixture.home)} v ${esc(doc.fixture.away)} — Standread match reading</title>
<style>
  :root { --ink:#142018; --muted:#5c6b62; --line:#d5e0d8; --accent:#0b8a4a; --paper:#fff; --panel:#f4f7f5; }
  * { box-sizing: border-box; }
  body { margin:0; background:#e7eee9; color:var(--ink); font-family: ui-sans-serif, system-ui, sans-serif; line-height:1.5; }
  .doc { max-width: 840px; margin: 24px auto; background: var(--paper); border:1px solid var(--line); border-radius:14px; }
  header { padding: 28px 32px 20px; border-bottom: 3px solid var(--accent); }
  .brand { font-size: 11px; letter-spacing: .18em; text-transform: uppercase; color: var(--accent); font-weight: 700; }
  h1 { font-size: 26px; margin: 8px 0 4px; }
  .sub { color: var(--muted); font-size: 13px; }
  section { padding: 18px 32px; border-top: 1px solid var(--line); }
  h2 { font-size: 15px; margin: 0 0 4px; }
  .status { margin: 0 0 8px; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
  p { margin: 0 0 6px; font-size: 14px; }
  footer { padding: 16px 32px 22px; color: var(--muted); font-size: 12px; }
  @media print { body { background:#fff; } .doc { border:none; margin:0; max-width:none; } @page { margin: 14mm; } }
</style>
</head>
<body>
  <article class="doc">
    <header>
      <div class="brand">Standread match reading</div>
      <h1>${esc(doc.fixture.home)} v ${esc(doc.fixture.away)}</h1>
      <p class="sub">Score ${esc(doc.fixture.score)} · ${esc(doc.fixture.competition)}</p>
      <p class="sub">Generated ${esc(doc.generatedAt)}. Source: ${esc(doc.provenance.source)}. Playback: ${esc(doc.provenance.playback)}. Positions recorded: no.</p>
    </header>
    ${blocks}
    <footer>Standread. This file quotes the published list. A line that says not in the feed was not estimated.</footer>
  </article>
</body>
</html>`
}

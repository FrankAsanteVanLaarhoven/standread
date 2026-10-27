import "server-only"

import { buildMatchLineage } from "@/lib/contracts/match-lineage"
import {
  FORMATION_TEMPLATES,
  type Decision,
  type EcosystemGraph,
  type EntityDossier,
  type EntityGraph,
  type EntityKind,
  type EvidenceTimeline,
  type FieldLineage,
  type Fixture,
  type Investigation,
  type MatchTheatre,
  type MultiviewLayout,
  type MultiviewPreset,
  type NewsItem,
  type PlayerToken,
  type RegistryResults,
  type Relationship,
  type TacticalReport,
  type TacticalScene,
  type WorkspaceLayout,
} from "@/lib/contracts"

/**
 * Deterministic synthetic data source.
 *
 * Every record returned here is tagged `dataState: "SYNTHETIC_DEMO"`.
 * The generators are seeded/deterministic so snapshots are stable across
 * renders; only the `use-live` client applies gentle drift for motion.
 *
 * This module is the reference implementation of the repository contract.
 * `live.ts` mirrors these method signatures against real providers.
 */

const NOW = "2026-08-07T18:45:00.000Z"

/* ---- teams ---- */
type Team = { id: string; name: string; short: string }
const T = (id: string, name: string, short: string): Team => ({ id, name, short })

const TEAMS: Record<string, [Team, Team]> = {
  "nbr-vlc": [T("nbr", "Northbridge Athletic", "NBR"), T("vlc", "Vale City", "VLC")],
  "mer-atr": [T("mer", "Meridian United", "MER"), T("atr", "Atlas Rovers", "ATR")],
  "kes-hbt": [T("kes", "Kestrel Park", "KES"), T("hbt", "Harbour Town", "HBT")],
  "cld-irs": [T("cld", "Calder Rangers", "CLD"), T("irs", "Ironside", "IRS")],
  "thn-wsm": [T("thn", "Thornbury", "THN"), T("wsm", "Westmoor", "WSM")],
  "ash-slv": [T("ash", "Ashcombe", "ASH"), T("slv", "Silverbeck", "SLV")],
  "rdh-lnd": [T("rdh", "Redhill Wanderers", "RDH"), T("lnd", "Lindmere", "LND")],
  "grh-okf": [T("grh", "Greenhollow", "GRH"), T("okf", "Oakfield", "OKF")],
  "stb-mry": [T("stb", "Stonebridge", "STB"), T("mry", "Marylea", "MRY")],
  "fnw-cly": [T("fnw", "Fenwick", "FNW"), T("cly", "Clayburn", "CLY")],
  "hlm-brk": [T("hlm", "Holmfell", "HLM"), T("brk", "Brackwater", "BRK")],
  "dnv-est": [T("dnv", "Dunvale", "DNV"), T("est", "Easthaven", "EST")],
  "whf-nsd": [T("whf", "Whitfell", "WHF"), T("nsd", "Northsedge", "NSD")],
  "cbr-tld": [T("cbr", "Coalbridge", "CBR"), T("tld", "Tallowfield", "TLD")],
  "myp-hrs": [T("myp", "Mayport", "MYP"), T("hrs", "Harrowgate", "HRS")],
  "elm-bwt": [T("elm", "Elmsworth", "ELM"), T("bwt", "Bellwater", "BWT")],
  "kry-drf": [T("kry", "Kirkby Rise", "KRY"), T("drf", "Draycott", "DRF")],
  "vnt-sgr": [T("vnt", "Ventnor Albion", "VNT"), T("sgr", "Sandgrove", "SGR")],
  "prw-lmb": [T("prw", "Prestwich", "PRW"), T("lmb", "Lambourne", "LMB")],
  "qys-ftm": [T("qys", "Quayside", "QYS"), T("ftm", "Fairholme", "FTM")],
}


const COMPETITIONS = [
  "Meridian Continental Cup",
  "Northern First Division",
  "Coastal League",
  "Highland Championship",
  "Union Series",
  "Federal Division",
  "Delta Cup",
  "Central League",
]

/* Deterministic pseudo-random from a string seed. */
function seeded(seed: string): () => number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return () => {
    h += 0x6d2b79f5
    let t = h
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const CONF = ["UNVERIFIABLE", "CONTESTED", "PARTIALLY_CORROBORATED", "CORROBORATED", "OFFICIALLY_CONFIRMED"] as const

function buildFixtures(): Fixture[] {
  const keys = Object.keys(TEAMS)
  return keys.map((key, i) => {
    const rnd = seeded(key)
    const [home, away] = TEAMS[key]
    const r = rnd()
    const state: Fixture["state"] = r < 0.55 ? "live" : r < 0.68 ? "ht" : r < 0.82 ? "pre" : r < 0.94 ? "ft" : "susp"
    const clock = state === "pre" ? 0 : state === "ht" ? 45 : state === "ft" ? 90 : Math.floor(rnd() * 88) + 1
    const hg = state === "pre" ? 0 : Math.floor(rnd() * 4)
    const ag = state === "pre" ? 0 : Math.floor(rnd() * 3)
    const providerCount = 1 + Math.floor(rnd() * 5)
    const coverage = CONF[Math.min(4, providerCount)]
    const alerts =
      rnd() > 0.72
        ? [
            {
              id: `${key}-al`,
              severity: (rnd() > 0.6 ? "high" : "medium") as "high" | "medium",
              label: rnd() > 0.5 ? "Red-card review" : "Transfer chatter spike",
            },
          ]
        : []
    // radial-ish layout in 0..1 space
    const angle = (i / keys.length) * Math.PI * 2
    const radius = 0.26 + (i % 3) * 0.11
    const x = 0.5 + Math.cos(angle) * radius
    const y = 0.5 + Math.sin(angle) * radius * 0.82

    return {
      fixtureId: key,
      competition: COMPETITIONS[i % COMPETITIONS.length],
      home: { id: home.id, name: home.name, short: home.short, clubId: null },
      away: { id: away.id, name: away.name, short: away.short, clubId: null },
      state,
      clock,
      scoreProjection: { home: hg, away: ag, confidence: state === "ft" ? "OFFICIALLY_CONFIRMED" : coverage },
      coverageState: coverage,
      providerCount,
      rightsState: providerCount >= 3 ? "LICENSED" : providerCount === 2 ? "RESTRICTED" : "UNKNOWN",
      alerts,
      signals: {
        momentum: Number((rnd() * 2 - 1).toFixed(2)),
        threat: Number(rnd().toFixed(2)),
        observability: providerCount >= 2 ? "PROVIDER_REPORTED" : "DERIVED",
      },
      layout: { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) },
      dataState: "SYNTHETIC_DEMO",
    }
  })
}

const REL_TYPES = [
  "TRANSFER",
  "SHARED_AGENT",
  "SHARED_SOURCE",
  "SHARED_PLAYER",
  "SHARED_OWNER",
  "SHARED_JOURNALIST",
  "SHARED_REFEREE",
  "INJURY",
] as const

function buildEdges(fixtures: Fixture[]): Relationship[] {
  const edges: Relationship[] = []
  const ids = fixtures.map((f) => f.fixtureId)
  // Deterministic sparse web: each node links to 1-2 others.
  ids.forEach((from, i) => {
    const rnd = seeded("edge-" + from)
    const links = 1 + Math.floor(rnd() * 2)
    for (let k = 0; k < links; k++) {
      const j = (i + 1 + Math.floor(rnd() * (ids.length - 1))) % ids.length
      const to = ids[j]
      if (to === from) continue
      const type = REL_TYPES[Math.floor(rnd() * REL_TYPES.length)]
      const lineages = 1 + Math.floor(rnd() * 4)
      edges.push({
        id: `${from}__${to}__${k}`,
        from,
        to,
        type,
        why: {
          statement: whyStatement(type),
          evidence: [`src:${Math.floor(rnd() * 900 + 100)}`, `src:${Math.floor(rnd() * 900 + 100)}`],
          firstAssertion: "2026-08-07T16:20:00.000Z",
          independentLineages: lineages,
          validityInterval: ["2026-08-01T00:00:00.000Z", null],
          warnings: lineages < 2 ? ["Single-lineage — treat as unverified"] : [],
        },
        dataState: "SYNTHETIC_DEMO",
      })
    }
  })
  return edges
}

function whyStatement(type: (typeof REL_TYPES)[number]): string {
  switch (type) {
    case "TRANSFER":
      return "Both fixtures involve clubs negotiating the same transfer target."
    case "SHARED_AGENT":
      return "A common agency represents key players in both squads."
    case "SHARED_SOURCE":
      return "The same primary source is driving reporting on both matches."
    case "SHARED_PLAYER":
      return "A player is contractually linked to clubs in both fixtures."
    case "SHARED_OWNER":
      return "Both clubs sit under a shared multi-club ownership group."
    case "SHARED_JOURNALIST":
      return "One journalist is the earliest asserter across both stories."
    case "SHARED_REFEREE":
      return "The same officiating team is assigned to both fixtures this week."
    case "INJURY":
      return "An injury in one fixture cascades into selection risk in the other."
  }
}

/* ---- evidence ---- */
function buildTimeline(fixtureId: string): EvidenceTimeline {
  return {
    eventId: `${fixtureId}-ev1`,
    fixtureId,
    label: "Contested penalty award, 2nd half",
    dataState: "SYNTHETIC_DEMO",
    assertions: [
      {
        id: "a1",
        at: "67:02.000",
        statement: "Contact in the box flagged by optical tracking.",
        status: "asserted",
        provenance: {
          sourceId: "trk-1",
          sourceName: "Optical Tracking",
          assertedAt: "67:02.000",
          independentLineages: 1,
          warnings: ["Single lineage"],
        },
        supersedes: null,
      },
      {
        id: "a2",
        at: "67:14.220",
        statement: "Second angle corroborates minimal contact.",
        status: "corroborated",
        provenance: {
          sourceId: "bcast-2",
          sourceName: "Broadcast Feed",
          assertedAt: "67:14.220",
          independentLineages: 2,
          warnings: [],
        },
        supersedes: "a1",
      },
      {
        id: "a3",
        at: "68:40.000",
        statement: "On-field decision: penalty. Under review.",
        status: "conflict",
        provenance: {
          sourceId: "off-1",
          sourceName: "Match Officials",
          assertedAt: "68:40.000",
          independentLineages: 3,
          warnings: ["Conflicts with tracking angle"],
        },
        supersedes: null,
      },
      {
        id: "a4",
        at: "70:05.000",
        statement: "VAR confirms penalty. Decision final.",
        status: "confirmed",
        provenance: {
          sourceId: "off-1",
          sourceName: "Match Officials",
          assertedAt: "70:05.000",
          independentLineages: 4,
          warnings: [],
        },
        supersedes: "a3",
      },
    ],
  }
}

/* ---- decisions ---- */
function buildDecisions(fixtures: Fixture[]): Decision[] {
  const live = fixtures.filter((f) => f.state === "live").slice(0, 4)
  return live.map((f, i) => ({
    decisionId: `dec-${f.fixtureId}`,
    severity: (i === 0 ? "high" : i === 1 ? "medium" : "low") as Decision["severity"],
    subject: `${f.home.short} v ${f.away.short}`,
    condition: i % 2 === 0 ? "Momentum swing beyond threshold" : "Corroboration gap on key event",
    evidence: [`${f.providerCount} providers`, `momentum ${f.signals.momentum}`],
    whyNow: i % 2 === 0 ? "Threat index rising with sustained territory." : "New source lineage just arrived.",
    confidence: f.coverageState,
    recommendedOperation: {
      id: "op-open-reality",
      label: "Open Reality Engine",
      target: { context: "reality", fixtureId: f.fixtureId, layer: "reality" },
    },
    permittedOperations: [
      { id: "op-reality", label: "Reality layer", target: { context: "reality", fixtureId: f.fixtureId, layer: "reality" } },
      { id: "op-evidence", label: "Evidence lineage", target: { context: "reality", fixtureId: f.fixtureId, layer: "evidence" } },
      { id: "op-investigate", label: "Open investigation", target: { context: "investigation", fixtureId: f.fixtureId } },
    ],
    dataState: "SYNTHETIC_DEMO",
  }))
}

/* ---- tactical ---- */
function buildTactical(fixtureId: string): TacticalReport {
  const rnd = seeded("tac-" + fixtureId)
  const mk = (label: string) => ({
    label,
    home: Math.round(rnd() * 100),
    away: Math.round(rnd() * 100),
    observability: (rnd() > 0.4 ? "PROVIDER_REPORTED" : "DERIVED") as "PROVIDER_REPORTED" | "DERIVED",
    source: "Optical Tracking",
  })
  return {
    fixtureId,
    trackingAvailable: false,
    dataState: "SYNTHETIC_DEMO",
    metrics: [mk("Possession"), mk("Field tilt"), mk("PPDA (inv.)"), mk("xThreat")],
    hypotheses: [
      {
        id: "h1",
        statement: "Home side is compressing the left half-space to force turnovers.",
        observability: "DERIVED",
        model: "press-shape-v3",
        confidence: "PARTIALLY_CORROBORATED",
        interval: ["58:00", "72:00"],
      },
      {
        id: "h2",
        statement: "Away side shifting to a back-three in build-up.",
        observability: "DERIVED",
        model: "formation-detect-v2",
        confidence: "CONTESTED",
        interval: ["61:00", "70:00"],
      },
    ],
  }
}

/* ---- tactical scene (freeze-frame positions) ---- */
const SURNAMES = [
  "Ekwueme", "Vale", "Ashford", "Calderon", "Dumont", "Fennimore", "Grieve", "Halloran", "Ipsen", "Jarvie",
  "Kessler", "Lindqvist", "Moreau", "Nakamura", "Oyelaran", "Pashley", "Quintero", "Ravenhill", "Sowande", "Thackeray",
  "Ulriksen", "Varga", "Wetherby", "Xhemaili", "Yardley", "Zubiri", "Bramhall", "Corradi", "Delacroix", "Ferreira",
]

/** Places a formation template onto one half. `side` mirrors coordinates. */
function placeFormation(
  fixtureId: string,
  team: "home" | "away",
  teamId: string,
  formationId: string,
): PlayerToken[] {
  const rnd = seeded(`scene-${fixtureId}-${team}`)
  const tpl = FORMATION_TEMPLATES.find((f) => f.id === formationId) ?? FORMATION_TEMPLATES[0]
  return tpl.slots.map((slot, i) => {
    // home occupies x 0..50, away mirrors into 50..100 (attacking left)
    const rawX = slot.x
    const x = team === "home" ? rawX : 100 - rawX
    const y = team === "home" ? slot.y : 100 - slot.y
    // small deterministic jitter so it reads like a real frozen frame
    const jx = (rnd() - 0.5) * 3
    const jy = (rnd() - 0.5) * 3
    return {
      playerId: `${fixtureId}-${team}-${i}`,
      teamId,
      team,
      shirtNumber: slot.role === "GK" ? 1 : i + 1,
      displayName: SURNAMES[(i + (team === "home" ? 0 : 15)) % SURNAMES.length],
      imageRef: null, // no licensed headshots → UI shows number/initials
      imageRights: "UNKNOWN",
      role: slot.role,
      x: Math.max(2, Math.min(98, x + jx)),
      y: Math.max(3, Math.min(97, y + jy)),
      vx: 0,
      vy: 0,
      confidence: "UNVERIFIABLE",
    }
  })
}

function buildScene(fixtureId: string): TacticalScene {
  const f = buildFixtures().find((x) => x.fixtureId === fixtureId)
  const homeId = f?.home.id ?? "home"
  const awayId = f?.away.id ?? "away"
  const homeFormation = "4-3-3"
  const awayFormation = "4-2-3-1"
  const players = [
    ...placeFormation(fixtureId, "home", homeId, homeFormation),
    ...placeFormation(fixtureId, "away", awayId, awayFormation),
  ]
  return {
    fixtureId,
    asOf: `${f?.clock ?? 67}:14.220`,
    period: "2H",
    // No optical feed is wired yet → scene is a synthetic reconstruction, not observed.
    trackingState: "UNAVAILABLE",
    observability: "DERIVED",
    homeFormation,
    awayFormation,
    players,
    ball: { x: 54, y: 46, vx: 0, vy: 0 },
    coverage: "UNVERIFIABLE",
    source: "synthetic:reconstruction",
    dataState: "SYNTHETIC_DEMO",
  }
}

/* ---- multiview ---- */
function buildMultiview(preset: MultiviewPreset, masterId: string | null, screens: string[]): MultiviewLayout {
  const all = buildFixtures()
  const live = all.filter((f) => f.state === "live")
  const pool = (live.length >= preset ? live : all).map((f) => f.fixtureId)
  // Fill requested slots; prefer explicit screens, then master, then pool.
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
  const streamBudget = 4 // studio entitlement: only 4 simultaneous live video tiles
  const tiles = chosen.slice(0, preset).map((fixtureId, slot) => ({
    slot,
    fixtureId,
    streamEntitled: slot < streamBudget,
    pinned: false,
    muted: true,
    layer: "summary" as const,
  }))
  return {
    preset,
    masterFixtureId: masterId && chosen.includes(masterId) ? masterId : (tiles[0]?.fixtureId ?? null),
    tiles,
    streamBudget,
    dataState: "SYNTHETIC_DEMO",
  }
}

/* ---- workspace ---- */
function buildWorkspace(fixtureId: string): WorkspaceLayout {
  const w = (
    widgetType: WorkspaceLayout["widgets"][number]["widgetType"],
    title: string,
    x: number,
    y: number,
    ww: number,
    h: number,
  ): WorkspaceLayout["widgets"][number] => ({
    widgetId: `${fixtureId}-${widgetType}`,
    widgetType,
    title,
    objectContext: { fixtureId },
    position: { x, y },
    size: { w: ww, h },
    filters: {},
    asOf: null,
    detached: false,
    dataState: "SYNTHETIC_DEMO",
  })
  return {
    workspaceId: `ws-${fixtureId}`,
    name: "Default investigation board",
    masterContext: { fixtureId },
    widgets: [
      w("LIVE_EVENT_FEED", "Live Event Feed", 24, 24, 300, 260),
      w("TRANSFER_GRAPH", "Transfer Graph", 348, 24, 320, 240),
      w("SOURCE_LINEAGES", "Source Lineages", 24, 308, 300, 220),
      w("CONTRADICTIONS", "Contradictions", 348, 288, 320, 200),
      w("TACTICAL_HYPOTHESES", "Tactical Hypotheses", 692, 24, 300, 240),
      w("RIGHTS", "Rights & Coverage", 692, 288, 300, 200),
    ],
  }
}

/* ---- investigation ---- */
function buildInvestigation(): Investigation {
  return {
    caseId: "case-001",
    title: "Cross-border transfer corroboration",
    subject: "Reported €70m move — three-way structure",
    status: "corroborating",
    openedAt: "2026-08-05T09:12:00.000Z",
    dataState: "SYNTHETIC_DEMO",
    findings: [
      {
        id: "f1",
        statement: "A structured transfer is being negotiated across three clubs.",
        confidence: "PARTIALLY_CORROBORATED",
        supportingClaimIds: ["c1", "c2"],
      },
      {
        id: "f2",
        statement: "Timeline points to an announcement inside 72 hours.",
        confidence: "CONTESTED",
        supportingClaimIds: ["c2", "c3"],
      },
    ],
    claims: [
      {
        id: "c1",
        family: "LICENSED_DATA",
        statement: "Registration filing lists an active negotiation window.",
        status: "corroborated",
        provenance: { sourceId: "lic-1", sourceName: "Licensed Registry", assertedAt: "2026-08-06T11:00:00.000Z", independentLineages: 2, warnings: [] },
      },
      {
        id: "c2",
        family: "SOURCE_SUBMISSIONS",
        statement: "Two independent sources describe an agreed structure.",
        status: "corroborated",
        provenance: { sourceId: "src-2", sourceName: "Source Submissions", assertedAt: "2026-08-06T14:30:00.000Z", independentLineages: 2, warnings: [] },
      },
      {
        id: "c3",
        family: "SOCIAL_PUBLIC_SOURCE",
        statement: "Public posting hints at medical scheduling.",
        status: "pending",
        provenance: { sourceId: "soc-3", sourceName: "Public Social", assertedAt: "2026-08-07T08:05:00.000Z", independentLineages: 1, warnings: ["Single lineage — unverified"] },
      },
    ],
    reasoningTrace: [
      { at: "09:12", step: "Case opened from God View transfer cluster." },
      { at: "11:04", step: "Licensed registry filing ingested and matched." },
      { at: "14:33", step: "Second independent source raised confidence to corroborated." },
      { at: "08:07", step: "Social signal flagged; held at single lineage." },
    ],
  }
}

/* ------------------------------------------------------------------ */
/* Public synthetic repository surface                                 */
/* ------------------------------------------------------------------ */

function buildTheatre(id: string): MatchTheatre {
  const fixture = buildFixtures().find((f) => f.fixtureId === id) ?? buildFixtures()[0]
  const lead = fixture.scoreProjection.home - fixture.scoreProjection.away
  const posHome = Math.round(50 + lead * 4)
  const stat = (key: string, label: string, home: number, away: number, unit = "") => ({
    key,
    label,
    home,
    away,
    unit,
    observability: "DERIVED" as const,
    dataState: "SYNTHETIC_DEMO" as const,
  })
  const core = {
    fixture,
    pulse: [
      { id: `${id}-ko`, minute: 0, type: "KICKOFF" as const, side: "neutral" as const, label: "Kick-off", observability: "MODEL_INFERRED" as const, dataState: "SYNTHETIC_DEMO" as const },
    ],
    stats: [
      stat("possession", "Possession", posHome, 100 - posHome, "%"),
      stat("shots", "Shots", 12, 9),
      stat("sot", "Shots on target", 5, 3),
      stat("corners", "Corners", 6, 4),
      stat("fouls", "Fouls", 9, 11),
      stat("yellow", "Yellow cards", 2, 1),
      stat("red", "Red cards", 0, 0),
    ],
    winProbability: {
      home: 0.46,
      draw: 0.27,
      away: 0.27,
      impliedOdds: { home: 2.17, draw: 3.7, away: 3.7 },
      method: "Synthetic demo estimate — not a bookmaker price.",
      observability: "MODEL_INFERRED" as const,
      dataState: "SYNTHETIC_DEMO" as const,
    },
  }
  // Single integration point — assembles lineage and reconciles flat tags.
  const ml = buildMatchLineage(core, false)
  return {
    fixture,
    pulse: ml.pulse,
    stats: ml.stats,
    winProbability: ml.winProbability,
    lineage: ml.lineage,
    social: [
      { platform: "x", handle: "FabrizioRomano", label: "Fabrizio Romano", kind: "theme" },
      { platform: "x", handle: "OptaJoe", label: "OptaJoe · Stats", kind: "theme" },
    ],
    broadcast: {
      hasVideoRights: false,
      note: "Synthetic demo — no broadcast feed. Intelligence broadcast only.",
      dataState: "SYNTHETIC_DEMO",
    },
  }
}

function buildNews(): NewsItem[] {
  return Array.from({ length: 8 }).map((_, i) => ({
    id: `synthetic-news-${i}`,
    title: `Sample football headline ${i + 1}`,
    summary: "Synthetic demo headline. Connect the RSS news wire for real, in-app football news.",
    source: "Demo Wire",
    url: "#",
    publishedAt: NOW,
    dataState: "SYNTHETIC_DEMO" as const,
  }))
}

function synthMoney(amount: number, method: string) {
  const display = amount >= 1_000_000 ? `€${(amount / 1_000_000).toFixed(1)}M` : `€${(amount / 1000).toFixed(0)}K`
  return { amount, currency: "EUR", display, asOf: null, method, observability: "DERIVED" as const, dataState: "SYNTHETIC_DEMO" as const }
}

/** A single demo lineage entry so the "Why do we believe this?" drawer works offline. */
function synthLineage(
  fieldId: string,
  label: string,
  valueDisplay: string,
  method: string,
  inputs: string[] = [],
): FieldLineage {
  return {
    fieldId,
    label,
    valueDisplay,
    observability: "DERIVED",
    confidence: "UNVERIFIABLE",
    dataState: "SYNTHETIC_DEMO",
    family: "EDITORIAL_OBSERVATIONS",
    method,
    provenance: [
      {
        sourceId: "synthetic",
        sourceName: "Synthetic demo generator",
        assertedAt: NOW,
        independentLineages: 0,
        warnings: ["Demo value — connect a live provider for observed data."],
      },
    ],
    inputs,
    warnings: [],
  }
}

function buildEntity(kind: EntityKind, id: string): EntityDossier {
  if (kind === "club") {
    return {
      kind: "club",
      id,
      name: "Demo Football Club",
      badge: null,
      jersey: null,
      country: "England",
      competition: "Demo League",
      formedYear: "1900",
      stadium: "Demo Arena",
      stadiumCapacity: 42000,
      bio: "Synthetic demo club. Connect the fixtures provider for real clubs, rosters and bios.",
      clubValue: synthMoney(850_000_000, "Synthetic demo enterprise value."),
      squadValue: synthMoney(420_000_000, "Synthetic demo squad value."),
      ownership: { owner: "Demo Ownership Group (modelled)", ownershipGroup: "Demo Ownership Group", structure: "private", since: "2011", dataState: "SYNTHETIC_DEMO" },
      players: [],
      staff: [],
      transfers: [],
      deals: [],
      brand: [],
      lineage: {
        "valuation.clubValue": synthLineage("valuation.clubValue", "Enterprise value", "€850.0M", "Synthetic demo enterprise value.", ["Demo capacity", "Demo tier"]),
        "ownership.owner": synthLineage("ownership.owner", "Ownership", "Demo Ownership Group · since 2011", "Modelled demo ownership."),
      },
      dataState: "SYNTHETIC_DEMO",
    }
  }
  return {
    kind: kind === "player" ? "player" : kind,
    id,
    name: "Demo Person",
    image: null,
    club: "Demo Football Club",
    clubId: null,
    role: kind === "player" ? "Central Midfield" : "Assistant Coach",
    dateOfBirth: "1998-01-01",
    age: 27,
    height: "1.80 m",
    weight: null,
    bio: "Synthetic demo profile. Connect the fixtures provider for real bios and positioning.",
    positioning: kind === "player" ? { position: "Central Midfield", x: 0.52, y: 0.5, foot: "right", shirtNumber: 8, observability: "DERIVED", dataState: "SYNTHETIC_DEMO" } : null,
    marketValue: kind === "player" ? synthMoney(35_000_000, "Synthetic demo value.") : null,
    contract: { club: "Demo Football Club", since: "2022-07-01", until: "2027-06-30", wage: null, releaseClause: null, status: "active", dataState: "SYNTHETIC_DEMO" },
    eligibility: { nationality: "England", birthLocation: "London, England", citizenships: ["England"], workAuthorisation: { status: "domestic", note: "Synthetic demo eligibility.", observability: "DERIVED", dataState: "SYNTHETIC_DEMO" } },
    performance: kind === "player" ? { season: "2024/25", appearances: 24, goals: 5, assists: 4, minutes: 1980, availability: "available", injuries: [], observability: "DERIVED", dataState: "SYNTHETIC_DEMO" } : null,
    transferHistory: [],
    honours: [],
    deals: [],
    brand: [],
    agent: kind === "player" ? { name: "Demo Representation", agency: null, dataState: "SYNTHETIC_DEMO" } : null,
    representedPlayers: [],
    dealGraph: [],
    lineage: {
      "valuation.marketValue": synthLineage("valuation.marketValue", "Market value", "€35.0M", "Synthetic demo value.", ["Demo age", "Demo position"]),
      "contract.until": synthLineage("contract.until", "Contract until", "2027-06-30", "Modelled demo contract horizon."),
    },
    dataState: "SYNTHETIC_DEMO",
  } as EntityDossier
}

/** A small labelled demo relationship graph so the entity graph works offline. */
function buildEntityGraph(kind: EntityKind, id: string): EntityGraph {
  const model = () => ({ sourceId: "synthetic", sourceName: "Synthetic demo generator", assertedAt: NOW, independentLineages: 0, warnings: ["Demo relationship."] })
  if (kind === "club") {
    const focus = { kind: "club" as const, id, name: "Demo Football Club", subtitle: "Demo League", image: null, nationality: "England" }
    return {
      focus,
      nodes: [
        { id: `club:${id}`, kind: "club", label: "Demo Football Club", sublabel: "England", x: 0.5, y: 0.5, dossier: focus, primary: true, dataState: "SYNTHETIC_DEMO" },
        { id: "comp:demo", kind: "competition", label: "Demo League", sublabel: "Competition", x: 0.5, y: 0.14, dossier: null, primary: false, dataState: "SYNTHETIC_DEMO" },
        { id: "sponsor:demo", kind: "sponsor", label: "Demo Sponsor", sublabel: "shirt sponsor", x: 0.85, y: 0.7, dossier: null, primary: false, dataState: "SYNTHETIC_DEMO" },
        { id: "player:demo", kind: "player", label: "Demo Person", sublabel: "Central Midfield", x: 0.15, y: 0.7, dossier: { kind: "player", id: "demo-player", name: "Demo Person", subtitle: "Central Midfield", image: null, nationality: "England" }, primary: false, dataState: "SYNTHETIC_DEMO" },
      ],
      edges: [
        { id: "e1", from: `club:${id}`, to: "comp:demo", type: "competes-in", label: "competes in", confidence: "UNVERIFIABLE", observability: "MODEL_INFERRED", dataState: "SYNTHETIC_DEMO", provenance: [model()], method: "Demo relationship." },
        { id: "e2", from: "sponsor:demo", to: `club:${id}`, type: "sponsors", label: "sponsors", confidence: "UNVERIFIABLE", observability: "MODEL_INFERRED", dataState: "SYNTHETIC_DEMO", provenance: [model()], method: "Demo relationship." },
        { id: "e3", from: "player:demo", to: `club:${id}`, type: "plays-for", label: "plays for", confidence: "UNVERIFIABLE", observability: "MODEL_INFERRED", dataState: "SYNTHETIC_DEMO", provenance: [model()], method: "Demo relationship." },
      ],
      dataState: "SYNTHETIC_DEMO",
    }
  }
  const focus = { kind: "player" as const, id, name: "Demo Person", subtitle: "Central Midfield", image: null, nationality: "England" }
  return {
    focus,
    nodes: [
      { id: `person:${id}`, kind: "player", label: "Demo Person", sublabel: "Central Midfield", x: 0.5, y: 0.5, dossier: focus, primary: true, dataState: "SYNTHETIC_DEMO" },
      { id: "club:demo", kind: "club", label: "Demo Football Club", sublabel: "Club", x: 0.5, y: 0.15, dossier: { kind: "club", id: "demo-club", name: "Demo Football Club", subtitle: "Club", image: null, nationality: null }, primary: false, dataState: "SYNTHETIC_DEMO" },
      { id: "agent:demo", kind: "agent", label: "Demo Representation", sublabel: "Agent", x: 0.85, y: 0.75, dossier: { kind: "agent", id: "demo-representation", name: "Demo Representation", subtitle: "Representation", image: null, nationality: null }, primary: false, dataState: "SYNTHETIC_DEMO" },
    ],
    edges: [
      { id: "e1", from: `person:${id}`, to: "club:demo", type: "plays-for", label: "plays for", confidence: "UNVERIFIABLE", observability: "MODEL_INFERRED", dataState: "SYNTHETIC_DEMO", provenance: [model()], method: "Demo relationship." },
      { id: "e2", from: `person:${id}`, to: "club:demo", type: "contracted", label: "contracted until 2027", confidence: "UNVERIFIABLE", observability: "MODEL_INFERRED", dataState: "SYNTHETIC_DEMO", provenance: [model()], method: "Demo contract term." },
      { id: "e3", from: `person:${id}`, to: "agent:demo", type: "represented-by", label: "represented by", confidence: "UNVERIFIABLE", observability: "MODEL_INFERRED", dataState: "SYNTHETIC_DEMO", provenance: [model()], method: "Demo representation." },
    ],
    dataState: "SYNTHETIC_DEMO",
  }
}

function buildRegistry(query: string): RegistryResults {
  return {
    query,
    clubs: [{ kind: "club", id: "demo-club", name: "Demo Football Club", subtitle: "Demo League · England", image: null, nationality: "England" }],
    people: [{ kind: "player", id: "demo-player", name: "Demo Person", subtitle: "Central Midfield", image: null, nationality: "England" }],
    dataState: "SYNTHETIC_DEMO",
  }
}

export const synthetic = {
  graph(): EcosystemGraph {
    const nodes = buildFixtures()
    return { nodes, edges: buildEdges(nodes) }
  },
  fixtures(): Fixture[] {
    return buildFixtures()
  },
  fixture(id: string): Fixture | null {
    return buildFixtures().find((f) => f.fixtureId === id) ?? null
  },
  evidence(fixtureId: string): EvidenceTimeline {
    return buildTimeline(fixtureId)
  },
  decisions(): Decision[] {
    return buildDecisions(buildFixtures())
  },
  tactical(fixtureId: string): TacticalReport {
    return buildTactical(fixtureId)
  },
  scene(fixtureId: string): TacticalScene {
    return buildScene(fixtureId)
  },
  multiview(preset: MultiviewPreset, masterId: string | null, screens: string[]): MultiviewLayout {
    return buildMultiview(preset, masterId, screens)
  },
  workspace(fixtureId: string): WorkspaceLayout {
    return buildWorkspace(fixtureId)
  },
  investigation(): Investigation {
    return buildInvestigation()
  },
  matchTheatre(id: string): MatchTheatre {
    return buildTheatre(id)
  },
  news(_query?: string): NewsItem[] {
    return buildNews()
  },
  entity(kind: EntityKind, id: string): EntityDossier {
    return buildEntity(kind, id)
  },
  entityGraph(kind: EntityKind, id: string): EntityGraph {
    return buildEntityGraph(kind, id)
  },
  registry(query?: string): RegistryResults {
    return buildRegistry(query ?? "")
  },
}

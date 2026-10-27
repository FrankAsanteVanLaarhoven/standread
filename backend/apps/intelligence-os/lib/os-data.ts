export type MatchState = "live" | "ht" | "ft" | "pre"

export type Match = {
  id: string
  home: string
  homeShort: string
  away: string
  awayShort: string
  scoreH: number
  scoreA: number
  minute: number
  state: MatchState
  competition: string
  confidence: number
  momentum: number // -1 (away) .. 1 (home)
  threat: number // 0..1 current danger
  x: number // 0..1 layout position in god view
  y: number
}

export const MATCHES: Match[] = [
  { id: "vlc-nbr", home: "Vale City", homeShort: "VLC", away: "Northbridge Athletic", awayShort: "NBR", scoreH: 2, scoreA: 1, minute: 67, state: "live", competition: "Northern First Division", confidence: 0.54, momentum: 0.35, threat: 0.72, x: 0.5, y: 0.5 },
  { id: "mer-atr", home: "Meridian United", homeShort: "MER", away: "Atlas Rovers", awayShort: "ATR", scoreH: 0, scoreA: 0, minute: 41, state: "live", competition: "Northern First Division", confidence: 0.97, momentum: 0.1, threat: 0.3, x: 0.22, y: 0.28 },
  { id: "kes-hbt", home: "Kestrel Park", homeShort: "KES", away: "Harbour Town", awayShort: "HBT", scoreH: 1, scoreA: 2, minute: 78, state: "live", competition: "Coastal League", confidence: 0.88, momentum: -0.42, threat: 0.55, x: 0.78, y: 0.24 },
  { id: "cld-irs", home: "Calder Rangers", homeShort: "CLD", away: "Ironside", awayShort: "IRS", scoreH: 3, scoreA: 1, minute: 55, state: "live", competition: "Highland Championship", confidence: 0.93, momentum: 0.6, threat: 0.4, x: 0.14, y: 0.62 },
  { id: "thn-wsm", home: "Thornbury", homeShort: "THN", away: "Westmoor", awayShort: "WSM", scoreH: 1, scoreA: 1, minute: 62, state: "live", competition: "Union Series", confidence: 0.71, momentum: -0.05, threat: 0.48, x: 0.86, y: 0.58 },
  { id: "ash-slv", home: "Ashcombe", homeShort: "Ashcombe", away: "Silverbeck", awayShort: "SLV", scoreH: 2, scoreA: 0, minute: 33, state: "live", competition: "Federal Division", confidence: 0.9, momentum: 0.5, threat: 0.35, x: 0.36, y: 0.72 },
  { id: "rdh-lnd", home: "Redhill Wanderers", homeShort: "RDH", away: "Lindmere", awayShort: "LND", scoreH: 0, scoreA: 1, minute: 71, state: "live", competition: "Northern First Division", confidence: 0.82, momentum: -0.3, threat: 0.6, x: 0.64, y: 0.74 },
  { id: "grh-okf", home: "Greenhollow", homeShort: "GRH", away: "Oakfield", awayShort: "OKF", scoreH: 1, scoreA: 0, minute: 45, state: "ht", competition: "Coastal League", confidence: 0.95, momentum: 0.2, threat: 0.2, x: 0.5, y: 0.16 },
  { id: "stb-mry", home: "Stonebridge", homeShort: "STB", away: "Marylea", awayShort: "MRY", scoreH: 2, scoreA: 2, minute: 84, state: "live", competition: "Union Series", confidence: 0.66, momentum: 0.08, threat: 0.68, x: 0.7, y: 0.42 },
  { id: "por-ben", home: "Brackwater", homeShort: "POR", away: "Clayburn", awayShort: "BEN", scoreH: 0, scoreA: 0, minute: 12, state: "live", competition: "Primeira", confidence: 0.98, momentum: -0.1, threat: 0.15, x: 0.3, y: 0.44 },
  { id: "aja-psv", home: "Fenwick", homeShort: "AJA", away: "Fairholme", awayShort: "Fairholme", scoreH: 1, scoreA: 3, minute: 69, state: "live", competition: "Delta Cup", confidence: 0.89, momentum: -0.55, threat: 0.5, x: 0.12, y: 0.4 },
  { id: "cel-ran", home: "Holmfell", homeShort: "CEL", away: "Dunvale", awayShort: "DNV", scoreH: 2, scoreA: 1, minute: 58, state: "live", competition: "SPL", confidence: 0.77, momentum: 0.25, threat: 0.52, x: 0.88, y: 0.38 },
  { id: "riv-boc", home: "River", homeShort: "RIV", away: "Boca", awayShort: "BOC", scoreH: 0, scoreA: 0, minute: 27, state: "live", competition: "Primera", confidence: 0.94, momentum: 0.05, threat: 0.42, x: 0.42, y: 0.32 },
  { id: "fla-pal", home: "Flamengo", homeShort: "FLA", away: "Palmeiras", awayShort: "PAL", scoreH: 1, scoreA: 1, minute: 73, state: "live", competition: "Brasileirão", confidence: 0.7, momentum: -0.12, threat: 0.58, x: 0.58, y: 0.6 },
  { id: "gal-fen", home: "Sandgrove", homeShort: "GAL", away: "Prestwich", awayShort: "FEN", scoreH: 3, scoreA: 2, minute: 88, state: "live", competition: "Süper Lig", confidence: 0.61, momentum: 0.15, threat: 0.8, x: 0.24, y: 0.16 },
  { id: "olm-lyo", home: "Bellwater", homeShort: "LYO", away: "Monaco", awayShort: "MON", scoreH: 0, scoreA: 2, minute: 50, state: "live", competition: "Federal Division", confidence: 0.86, momentum: -0.4, threat: 0.45, x: 0.76, y: 0.7 },
  { id: "spo-bra", home: "Sporting", homeShort: "SPO", away: "Ventnor Albion", awayShort: "BRA", scoreH: 1, scoreA: 0, minute: 39, state: "live", competition: "Primeira", confidence: 0.91, momentum: 0.3, threat: 0.33, x: 0.46, y: 0.84 },
  { id: "lei-vil", home: "Leipzig", homeShort: "RBL", away: "Elmsworth", awayShort: "B04", scoreH: 2, scoreA: 2, minute: 65, state: "live", competition: "Highland Championship", confidence: 0.68, momentum: 0.02, threat: 0.64, x: 0.18, y: 0.82 },
  { id: "vil-bet", home: "Easthaven", homeShort: "VIL", away: "Betis", awayShort: "BET", scoreH: 1, scoreA: 1, minute: 56, state: "live", competition: "Coastal League", confidence: 0.79, momentum: -0.08, threat: 0.47, x: 0.66, y: 0.14 },
  { id: "aek-pao", home: "AEK", homeShort: "AEK", away: "PAOK", awayShort: "PAO", scoreH: 0, scoreA: 1, minute: 61, state: "live", competition: "Super League", confidence: 0.83, momentum: -0.22, threat: 0.4, x: 0.34, y: 0.54 },
]

export type EdgeType = "transfer" | "injury" | "agent" | "journalist" | "owner" | "player" | "referee" | "scout"

export const EDGE_META: Record<EdgeType, { label: string; color: string }> = {
  transfer: { label: "Transfer link", color: "oklch(0.88 0.25 148)" },
  injury: { label: "Injury signal", color: "oklch(0.72 0.2 25)" },
  agent: { label: "Shared agent", color: "oklch(0.8 0.16 85)" },
  journalist: { label: "Shared journalist", color: "oklch(0.7 0.14 250)" },
  owner: { label: "Shared owner", color: "oklch(0.78 0.16 300)" },
  player: { label: "Shared player", color: "oklch(0.85 0.12 200)" },
  referee: { label: "Shared referee", color: "oklch(0.7 0.05 250)" },
  scout: { label: "Shared scout", color: "oklch(0.82 0.14 120)" },
}

export const EDGES: { from: string; to: string; type: EdgeType }[] = [
  { from: "vlc-nbr", to: "mer-atr", type: "referee" },
  { from: "vlc-nbr", to: "kes-hbt", type: "transfer" },
  { from: "vlc-nbr", to: "rdh-lnd", type: "player" },
  { from: "kes-hbt", to: "thn-wsm", type: "agent" },
  { from: "kes-hbt", to: "grh-okf", type: "journalist" },
  { from: "cld-irs", to: "lei-vil", type: "scout" },
  { from: "ash-slv", to: "olm-lyo", type: "owner" },
  { from: "mer-atr", to: "stb-mry", type: "injury" },
  { from: "stb-mry", to: "thn-wsm", type: "referee" },
  { from: "rdh-lnd", to: "vil-bet", type: "transfer" },
  { from: "aja-psv", to: "por-ben", type: "player" },
  { from: "cel-ran", to: "gal-fen", type: "agent" },
  { from: "riv-boc", to: "fla-pal", type: "journalist" },
  { from: "gal-fen", to: "grh-okf", type: "transfer" },
  { from: "lei-vil", to: "spo-bra", type: "scout" },
  { from: "aek-pao", to: "por-ben", type: "referee" },
  { from: "olm-lyo", to: "vil-bet", type: "player" },
  { from: "stb-mry", to: "vlc-nbr", type: "transfer" },
]

export type LineageStatus = "confirmed" | "conflict" | "withdrawn" | "pending"

export type EvidenceNode = {
  id: string
  source: string
  claim: string
  time: string
  status: LineageStatus
  trust: number
}

export const TRUTH_EVENT = {
  label: "Goal — 67:14",
  subject: "Vale City 2–1 Northbridge Athletic",
  confidence: 0.54,
  reason: "Official source conflicts with broadcaster. Awaiting VAR confirmation.",
}

export const LINEAGE: EvidenceNode[] = [
  { id: "e1", source: "Provider A", claim: "Goal — Ekwueme", time: "67:14.220", status: "confirmed", trust: 0.86 },
  { id: "e2", source: "Provider B", claim: "Goal — Ekwueme", time: "67:14.480", status: "confirmed", trust: 0.82 },
  { id: "e3", source: "Broadcaster Feed", claim: "Goal awarded", time: "67:15.010", status: "confirmed", trust: 0.9 },
  { id: "e4", source: "Official Match Feed", claim: "Under review", time: "67:31.700", status: "conflict", trust: 0.98 },
  { id: "e5", source: "Provider B", claim: "Scorer corrected → Vale", time: "67:44.120", status: "withdrawn", trust: 0.4 },
  { id: "e6", source: "VAR", claim: "Checking offside", time: "68:02.900", status: "pending", trust: 0.99 },
]

export type TimeMachineFrame = {
  t: string
  headline: string
  detail: string
  confidence: number
  status: LineageStatus
}

export const TIME_MACHINE: TimeMachineFrame[] = [
  { t: "67:14", headline: "First report", detail: "Provider A reports goal by Ekwueme.", confidence: 0.72, status: "pending" },
  { t: "67:15", headline: "Corroboration", detail: "Provider B and Broadcaster confirm. Two independent lineages.", confidence: 0.91, status: "confirmed" },
  { t: "67:31", headline: "Official conflict", detail: "Official feed flags event under review.", confidence: 0.64, status: "conflict" },
  { t: "67:44", headline: "Correction", detail: "Provider B withdraws scorer, attributes to Vale.", confidence: 0.58, status: "withdrawn" },
  { t: "68:02", headline: "VAR intervention", detail: "VAR checking a possible offside in build-up.", confidence: 0.54, status: "pending" },
  { t: "68:40", headline: "Current truth", detail: "Goal stands, scorer unresolved. Confidence gated on VAR.", confidence: 0.54, status: "conflict" },
]

export type Decision = {
  id: string
  priority: "high" | "medium" | "low"
  title: string
  context: string
  action: string
}

export const DECISIONS: Decision[] = [
  { id: "d1", priority: "high", title: "Three providers disagree on scorer", context: "LIV 2–1 ARS · 67:44 · confidence dropped to 0.54", action: "Investigate lineage" },
  { id: "d2", priority: "high", title: "Transfer claim corroborated", context: "Independent second source confirms medical booked", action: "Publish?" },
  { id: "d3", priority: "medium", title: "Player injury confidence fell", context: "BAR — muscular signal downgraded 0.81 → 0.44", action: "Review" },
  { id: "d4", priority: "medium", title: "Referee assignment anomaly", context: "GAL–FEN · same official as flagged prior fixture", action: "Flag" },
  { id: "d5", priority: "low", title: "Momentum shift detected", context: "Ashcombe sustained press, xG delta +0.6 last 5 min", action: "Watch" },
]

export type TacticalStat = { label: string; home: number; away: number }

export const TACTICAL: TacticalStat[] = [
  { label: "Possession", home: 58, away: 42 },
  { label: "xG", home: 1.84, away: 1.12 },
  { label: "Pressing intensity", home: 71, away: 63 },
  { label: "Field tilt", home: 64, away: 36 },
  { label: "Passes in final ⅓", home: 42, away: 27 },
  { label: "Duels won", home: 53, away: 47 },
]

export const SIM_LEVERS = [
  { id: "sub", label: "Substitute Ekwueme → Ashford" },
  { id: "press", label: "Raise press to high block" },
  { id: "shape", label: "Shift 4-3-3 → 4-2-3-1" },
] as const

export type SimOutcome = { label: string; base: number; delta: number; unit?: string }

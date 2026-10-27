import "server-only"

/**
 * Provider configuration.
 *
 * The engine is designed to run against real data providers in production.
 * Each domain (fixtures, tracking, relationships, evidence) can be sourced
 * independently. When a provider's credentials are absent, the repository
 * falls back to the synthetic implementation and tags every record with
 * `dataState: "SYNTHETIC_DEMO"` so the UI can be honest about provenance.
 *
 * Wiring a live source is a matter of:
 *   1. Setting the relevant env var(s).
 *   2. Implementing the matching method in `lib/server/providers/live.ts`.
 * No UI or contract changes are required — the seam is stable.
 */

export type ProviderId =
  | "fixtures"
  | "tracking"
  | "relationships"
  | "evidence"
  | "predictions"
  | "news"

export interface ProviderStatus {
  id: ProviderId
  /** Human label for the upstream source. */
  label: string
  /** Env var that activates the live source. */
  envKey: string
  /** Whether credentials are present in this environment. */
  live: boolean
  /** Freeform note surfaced in the system status widget. */
  note: string
  /**
   * True when the domain has a genuinely free/open upstream that is live even
   * without any env var (e.g. TheSportsDB's public community key). An env key
   * still acts as an upgrade path (higher limits / premium endpoints).
   */
  defaultLive?: boolean
}

function has(key: string): boolean {
  const v = process.env[key]
  return typeof v === "string" && v.trim().length > 0
}

/**
 * Canonical provider registry. Extend this when adding a new upstream.
 * `envKey` is intentionally generic — swap for your vendor of choice
 * (Opta / StatsBomb / Sportradar / Wyscout / internal feeds).
 */
export const PROVIDERS: Omit<ProviderStatus, "live">[] = [
  {
    id: "fixtures",
    label: "Fixtures & Live Scores (TheSportsDB)",
    envKey: "THESPORTSDB_API_KEY",
    // Live out of the box on the free community key; env key raises limits.
    defaultLive: true,
    note: "Real fixtures, live scores & competitions. Data rights only — channels are intelligence, not video.",
  },
  {
    id: "tracking",
    label: "Optical Tracking",
    envKey: "TRACKING_API_KEY",
    note: "25Hz player/ball coordinates, xThreat surfaces.",
  },
  {
    id: "relationships",
    label: "Entity Graph",
    envKey: "GRAPH_DB_URL",
    note: "Transfer, agent, ownership and referee relationships.",
  },
  {
    id: "evidence",
    label: "Evidence Streams",
    envKey: "EVIDENCE_API_KEY",
    note: "Multi-source corroboration & lineage.",
  },
  {
    id: "predictions",
    label: "Prediction Models",
    envKey: "PREDICTION_MODEL_URL",
    note: "Live win/scenario inference service.",
  },
  {
    id: "news",
    label: "News Wire (BBC + Guardian RSS)",
    envKey: "NEWS_RSS_EXTRA",
    // Live out of the box on open RSS feeds; env var appends custom feeds.
    defaultLive: true,
    note: "Real football headlines from open RSS feeds, rendered in-app.",
  },
]

/**
 * Whether third-party connectors may run at all.
 *
 * **Fails closed, and `defaultLive` no longer overrides it.** Two providers
 * shipped as `defaultLive: true` — TheSportsDB fixtures and BBC/Guardian RSS —
 * which meant booting the application made unlicensed requests to third parties
 * with no credential and no decision. Whether NQ-FIN may retrieve, retain,
 * derive from and redistribute another organisation's reporting is a legal
 * determination recorded in `docs/data-sources.md`, not a default.
 *
 * A free or public upstream is not a licensed one. "No key required" answers
 * the technical question and none of the four rights questions, and the tier
 * model here redistributes to paying members — so the answer has to be written
 * down before the request is made, not after.
 *
 * Set `NQFIN_ALLOW_EXTERNAL_PROVIDERS=1` once that review exists. Until then
 * every domain resolves synthetic, which the envelope already reports honestly
 * as `SYNTHETIC_DEMO`.
 */
export function externalProvidersPermitted(): boolean {
  return process.env.NQFIN_ALLOW_EXTERNAL_PROVIDERS === "1"
}

export function providerStatuses(): ProviderStatus[] {
  const permitted = externalProvidersPermitted()
  return PROVIDERS.map((p) => ({
    ...p,
    live: permitted && (has(p.envKey) || p.defaultLive === true),
    note: permitted ? p.note : `${p.note} — external providers are not enabled in this deployment`,
  }))
}

export function isLive(id: ProviderId): boolean {
  if (!externalProvidersPermitted()) return false
  const p = PROVIDERS.find((x) => x.id === id)
  return p ? has(p.envKey) || p.defaultLive === true : false
}

/** Global kill-switch to force synthetic mode even if keys exist (useful for demos). */
export function forceSynthetic(): boolean {
  return process.env.FORCE_SYNTHETIC_DATA === "1"
}

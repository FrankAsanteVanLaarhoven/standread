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
  | "wire"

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
  {
    id: "wire",
    label: "Fact file (X, Redis, Twitch)",
    envKey: "X_BEARER_TOKEN",
    note: "Named correspondents only. X posts are stored when the token is set. REDIS_URL holds the snapshot. Twitch is checked only for a channel on the file.",
  },
]

export function providerStatuses(): ProviderStatus[] {
  return PROVIDERS.map((p) => ({ ...p, live: has(p.envKey) || p.defaultLive === true }))
}

export function isLive(id: ProviderId): boolean {
  const p = PROVIDERS.find((x) => x.id === id)
  return p ? has(p.envKey) || p.defaultLive === true : false
}

/** Global kill-switch to force synthetic mode even if keys exist (useful for demos). */
export function forceSynthetic(): boolean {
  return process.env.FORCE_SYNTHETIC_DATA === "1" && syntheticPermitted()
}

/**
 * Whether this is a production deployment.
 *
 * `NEXT_PUBLIC_APP_ENV` is read first so a preview deployment can declare
 * itself explicitly; `NODE_ENV` is the fallback, and `next build` sets it to
 * "production" for previews too — which is exactly why an explicit variable
 * exists. A preview that inherits production rules would lose its demo data
 * and look broken rather than illustrative.
 */
export function isProduction(): boolean {
  const declared = process.env.NEXT_PUBLIC_APP_ENV?.trim().toLowerCase()
  if (declared) return declared === "production"
  return process.env.NODE_ENV === "production"
}

/**
 * Whether the synthetic repository may be served at all.
 *
 * False in production, unconditionally. There is no environment variable that
 * turns it back on: a flag capable of enabling fabricated data in production is
 * a flag somebody sets during an incident, which is the worst possible moment
 * for the product to start inventing football.
 */
export function syntheticPermitted(): boolean {
  return !isProduction()
}

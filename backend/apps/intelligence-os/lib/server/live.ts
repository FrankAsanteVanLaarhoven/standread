import "server-only"

import type {
  Decision,
  EcosystemGraph,
  EntityDossier,
  EntityGraph,
  EntityKind,
  EvidenceTimeline,
  Fixture,
  Investigation,
  MatchTheatre,
  MultiviewLayout,
  MultiviewPreset,
  NewsItem,
  RegistryResults,
  TacticalReport,
  TacticalScene,
  WorkspaceLayout,
} from "@/lib/contracts"
import { NotWiredError, providerFetch } from "./provider-http"
import {
  getRealFixture,
  getRealFixtures,
  getRealGraph,
  getRealMatchTheatre,
  getRealMultiview,
} from "./providers/thesportsdb"
import { getRealNews } from "./providers/rss"
import { getEntityDossier, getEntityGraph, searchRegistry } from "./providers/entities"

// Re-exported so existing imports (`import { NotWiredError } from "./live"`)
// and provider modules keep working after the helper move.
export { NotWiredError, providerFetch }

/**
 * LIVE PROVIDER SEAM
 * ------------------
 * This is where real, production-grade data wiring lands. Each method has
 * the exact same signature as its synthetic counterpart, so the repository
 * facade can flip a single domain to live without touching the UI.
 *
 * Implementation guide (per method):
 *   1. Read credentials from process.env (already validated in config.ts).
 *   2. Call the upstream (fetch with revalidation, a DB client, a gRPC stub…).
 *   3. Map the vendor payload into the `@/lib/contracts` shape.
 *   4. Set `dataState: "REAL_DATA"` and populate real provenance.
 *   5. Throw `NotWiredError` until step 2–4 are implemented — the facade
 *      catches it and falls back to synthetic, so the app never crashes.
 *
 * Everything is intentionally stubbed. No fake "live" data is fabricated
 * here; returning synthetic-looking data from a "live" method would violate
 * the product's core honesty principle.
 */

export const live = {
  async graph(): Promise<EcosystemGraph> {
    // Real fixture nodes + honest, metadata-derived competition edges.
    // Richer entity edges (transfer/agent/referee) require a dedicated
    // entity-graph provider; until then only SHARED_COMPETITION is drawn.
    return getRealGraph()
  },
  async fixtures(): Promise<Fixture[]> {
    // Real fixtures & live scores from TheSportsDB (free/open source).
    return getRealFixtures()
  },
  async fixture(id: string): Promise<Fixture | null> {
    return getRealFixture(id)
  },
  async evidence(_fixtureId: string): Promise<EvidenceTimeline> {
    throw new NotWiredError("evidence")
  },
  async decisions(): Promise<Decision[]> {
    throw new NotWiredError("fixtures")
  },
  async tactical(_fixtureId: string): Promise<TacticalReport> {
    throw new NotWiredError("tracking")
  },
  async scene(_fixtureId: string): Promise<TacticalScene> {
    // Wire an optical/GPS tracking provider here. Map each tracked object into
    // a PlayerToken with real x/y/vx/vy and confidence, set trackingState to
    // "LIVE_TRACKING" (or "FREEZE_FRAME" for a paused frame) and
    // observability "OBSERVED". Only set imageRef when headshot rights are LICENSED.
    throw new NotWiredError("tracking")
  },
  async multiview(preset: MultiviewPreset, masterId: string | null, screens: string[]): Promise<MultiviewLayout> {
    // Real channels built from live fixtures. We hold DATA rights only, so the
    // stream budget is 0 and every tile is an intelligence channel — no
    // fabricated video. Wire a rights-cleared broadcast provider to raise it.
    return getRealMultiview(preset, masterId, screens)
  },
  async matchTheatre(id: string): Promise<MatchTheatre> {
    // Real scoreboard + score-derived pulse; in-play stats & win probability
    // are transparent model estimates (labelled SYNTHETIC_DEMO) until a
    // premium stats/odds provider is wired. No fabricated video feed.
    return getRealMatchTheatre(id)
  },
  async news(query?: string): Promise<NewsItem[]> {
    // Real football headlines from open RSS feeds, rendered in-app.
    return getRealNews(query)
  },
  async entity(kind: EntityKind, id: string): Promise<EntityDossier> {
    // Real club/person identity, roster & bio from TheSportsDB. Commercial &
    // legal facets (value, contract term, sponsors, royalties, visa) are
    // transparent model estimates until a premium provider is wired.
    return getEntityDossier(kind, id)
  },
  async entityGraph(kind: EntityKind, id: string): Promise<EntityGraph> {
    // Real club↔player↔agent↔sponsor↔competition↔contract relationships,
    // derived from the same dossier sources. Every edge carries its own
    // provenance so the inspector can answer "why does this exist?".
    return getEntityGraph(kind, id)
  },
  async registry(query?: string): Promise<RegistryResults> {
    // Real club & person search across TheSportsDB.
    return searchRegistry(query ?? "")
  },
  async workspace(_fixtureId: string): Promise<WorkspaceLayout> {
    throw new NotWiredError("relationships")
  },
  async investigation(): Promise<Investigation> {
    throw new NotWiredError("evidence")
  },
}

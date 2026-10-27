import "server-only"

import type { EntityKind, Envelope, MultiviewPreset } from "@/lib/contracts"
import { forceSynthetic, isLive, type ProviderId } from "./config"
import { synthetic } from "./synthetic"
import { live, NotWiredError } from "./live"

/**
 * REPOSITORY FACADE
 * -----------------
 * The only module route handlers should import. It decides, per domain,
 * whether to serve live or synthetic data, wraps the result in the standard
 * `Envelope`, and guarantees the app never throws on a not-yet-wired live
 * provider (it degrades to synthetic and records that in `meta`).
 */

function nowIso() {
  return new Date().toISOString()
}

/**
 * Runs the live implementation when its provider is configured, otherwise
 * (or on NotWiredError) falls back to synthetic. Returns the payload plus a
 * fully-populated meta envelope describing exactly what was served.
 */
async function resolve<T>(
  domain: ProviderId,
  liveImpl: () => Promise<T>,
  synthImpl: () => T,
): Promise<Envelope<T>> {
  const wantLive = !forceSynthetic() && isLive(domain)
  if (wantLive) {
    try {
      const data = await liveImpl()
      return { data, meta: { dataState: "REAL_DATA", asOf: nowIso(), source: `live:${domain}` } }
    } catch (err) {
      const reason = err instanceof NotWiredError ? "provider configured, implementation pending" : "live provider error"
      return {
        data: synthImpl(),
        meta: {
          dataState: "SYNTHETIC_DEMO",
          asOf: nowIso(),
          source: `synthetic (fallback: ${domain})`,
          notes: reason,
        },
      }
    }
  }
  return {
    data: synthImpl(),
    meta: { dataState: "SYNTHETIC_DEMO", asOf: nowIso(), source: `synthetic:${domain}` },
  }
}

export const repository = {
  // Graph nodes are fixtures, so it follows the fixtures provider (live by
  // default). Richer entity edges would additionally require the relationships
  // provider; until then live.graph draws only metadata-derived edges.
  graph: () => resolve("fixtures", () => live.graph(), () => synthetic.graph()),
  fixtures: () => resolve("fixtures", () => live.fixtures(), () => synthetic.fixtures()),
  fixture: (id: string) => resolve("fixtures", () => live.fixture(id), () => synthetic.fixture(id)),
  evidence: (fixtureId: string) => resolve("evidence", () => live.evidence(fixtureId), () => synthetic.evidence(fixtureId)),
  decisions: () => resolve("fixtures", () => live.decisions(), () => synthetic.decisions()),
  tactical: (fixtureId: string) => resolve("tracking", () => live.tactical(fixtureId), () => synthetic.tactical(fixtureId)),
  scene: (fixtureId: string) => resolve("tracking", () => live.scene(fixtureId), () => synthetic.scene(fixtureId)),
  multiview: (preset: MultiviewPreset, masterId: string | null, screens: string[]) =>
    resolve("fixtures", () => live.multiview(preset, masterId, screens), () => synthetic.multiview(preset, masterId, screens)),
  workspace: (fixtureId: string) => resolve("relationships", () => live.workspace(fixtureId), () => synthetic.workspace(fixtureId)),
  investigation: () => resolve("evidence", () => live.investigation(), () => synthetic.investigation()),
  // The in-app live window: real scoreboard/pulse follow the fixtures provider.
  matchTheatre: (id: string) => resolve("fixtures", () => live.matchTheatre(id), () => synthetic.matchTheatre(id)),
  // Real football headlines from open RSS feeds (live by default).
  news: (query?: string) => resolve("news", () => live.news(query), () => synthetic.news(query)),
  // Entity dossiers (clubs, players, staff) — real identity/roster/bio from the
  // fixtures provider; private commercial/legal facets are labelled estimates.
  entity: (kind: EntityKind, id: string) => resolve("fixtures", () => live.entity(kind, id), () => synthetic.entity(kind, id)),
  // Entity relationship graph (club↔player↔agent↔sponsor↔competition↔contract).
  entityGraph: (kind: EntityKind, id: string) => resolve("fixtures", () => live.entityGraph(kind, id), () => synthetic.entityGraph(kind, id)),
  // Registry search across clubs & people (live by default).
  registry: (query?: string) => resolve("fixtures", () => live.registry(query), () => synthetic.registry(query)),
}

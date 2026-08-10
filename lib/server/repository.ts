import "server-only"

import type { EntityKind, Envelope, MultiviewPreset } from "@/lib/contracts"
import { forceSynthetic, isLive, isProduction, syntheticPermitted, type ProviderId } from "./config"
import { synthetic } from "./synthetic"
import { live, NotWiredError } from "./live"

/**
 * REPOSITORY FACADE
 * -----------------
 * The only module route handlers should import. It decides, per domain,
 * whether to serve live or synthetic data, wraps the result in the standard
 * `Envelope`, and guarantees the app never throws on a not-yet-wired live
 * provider.
 *
 * WHAT HAPPENS WHEN A LIVE PROVIDER FAILS depends on the environment, and the
 * difference is deliberate:
 *
 *   development / preview   synthetic, tagged SYNTHETIC_DEMO
 *   production              the last real answer, tagged STALE_REAL_DATA;
 *                           or UNAVAILABLE when there has never been one
 *
 * Production never serves synthetic data. A provider outage silently swapping
 * real match data for invented match data is not acceptable in a product that
 * sells intelligence, however honestly the result is labelled — a correctly
 * badged fabrication is still a fabrication in a screenshot, a report, or a
 * glance. `syntheticPermitted()` is the single gate, and
 * `repository.test.ts` fails if a production composition can reach the
 * synthetic provider at all.
 */

function nowIso() {
  return new Date().toISOString()
}

/**
 * The last answer each domain's live provider actually gave.
 *
 * In-process and deliberately simple: it survives a provider blip, not a
 * deploy. That is the honest bound — a durable cache would be a second store of
 * record with its own staleness and invalidation rules, and this exists to keep
 * a wall readable across a thirty-second outage, not to be a database.
 *
 * Empty after a restart, which is why `UNAVAILABLE` is a real outcome rather
 * than a theoretical one.
 */
const lastKnownGood = new Map<string, { data: unknown; observedAt: string }>()

/** Reset point for tests. Not exported from the package's public surface. */
export function __resetLastKnownGood() {
  lastKnownGood.clear()
}

/**
 * Runs the live implementation when its provider is configured, otherwise falls
 * back per the policy above. Returns the payload plus a meta envelope
 * describing exactly what was served.
 */
async function resolve<T>(
  domain: ProviderId,
  liveImpl: () => Promise<T>,
  synthImpl: () => T,
  cacheKey: string = domain,
): Promise<Envelope<T>> {
  const wantLive = !forceSynthetic() && isLive(domain)

  if (wantLive) {
    try {
      const data = await liveImpl()
      lastKnownGood.set(cacheKey, { data, observedAt: nowIso() })
      return { data, meta: { dataState: "REAL_DATA", asOf: nowIso(), source: `live:${domain}` } }
    } catch (err) {
      const reason =
        err instanceof NotWiredError ? "provider configured, implementation pending" : "live provider error"

      if (!syntheticPermitted()) {
        const cached = lastKnownGood.get(cacheKey)
        if (cached) {
          // The observation timestamp is the provider's, not this response's.
          // Rewriting it to now would turn "we last heard 22 seconds ago" into
          // "this is current", which is the one thing a stale badge exists to
          // prevent.
          return {
            data: cached.data as T,
            meta: {
              dataState: "STALE_REAL_DATA",
              asOf: nowIso(),
              source: `stale:${domain}`,
              notes: reason,
              lastObservedAt: cached.observedAt,
            },
          }
        }
        return {
          data: null,
          meta: { dataState: "UNAVAILABLE", asOf: nowIso(), source: `unavailable:${domain}`, notes: reason },
        }
      }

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

  if (!syntheticPermitted()) {
    // A production domain with no live provider configured has nothing to say.
    // Serving the demo repository here is how a "live" deployment quietly
    // becomes a demo one.
    return {
      data: null,
      meta: {
        dataState: "UNAVAILABLE",
        asOf: nowIso(),
        source: `unavailable:${domain}`,
        notes: "no live provider configured for this domain",
      },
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
  graph: () => resolve("fixtures", () => live.graph(), () => synthetic.graph(), "graph"),
  fixtures: () => resolve("fixtures", () => live.fixtures(), () => synthetic.fixtures(), "fixtures"),
  fixture: (id: string) =>
    resolve("fixtures", () => live.fixture(id), () => synthetic.fixture(id), `fixture:${id}`),
  evidence: (fixtureId: string) =>
    resolve("evidence", () => live.evidence(fixtureId), () => synthetic.evidence(fixtureId), `evidence:${fixtureId}`),
  decisions: () => resolve("fixtures", () => live.decisions(), () => synthetic.decisions(), "decisions"),
  tactical: (fixtureId: string) =>
    resolve("tracking", () => live.tactical(fixtureId), () => synthetic.tactical(fixtureId), `tactical:${fixtureId}`),
  scene: (fixtureId: string) =>
    resolve("tracking", () => live.scene(fixtureId), () => synthetic.scene(fixtureId), `scene:${fixtureId}`),
  multiview: (preset: MultiviewPreset, masterId: string | null, screens: string[]) =>
    resolve(
      "fixtures",
      () => live.multiview(preset, masterId, screens),
      () => synthetic.multiview(preset, masterId, screens),
      `multiview:${preset}:${masterId ?? "-"}:${screens.join(",")}`,
    ),
  workspace: (fixtureId: string) =>
    resolve(
      "relationships",
      () => live.workspace(fixtureId),
      () => synthetic.workspace(fixtureId),
      `workspace:${fixtureId}`,
    ),
  investigation: () =>
    resolve("evidence", () => live.investigation(), () => synthetic.investigation(), "investigation"),
  // The in-app live window: real scoreboard/pulse follow the fixtures provider.
  matchTheatre: (id: string) =>
    resolve("fixtures", () => live.matchTheatre(id), () => synthetic.matchTheatre(id), `matchTheatre:${id}`),
  // Real football headlines from open RSS feeds (live by default).
  news: (query?: string) =>
    resolve("news", () => live.news(query), () => synthetic.news(query), `news:${query ?? "-"}`),
  // Entity dossiers (clubs, players, staff) — real identity/roster/bio from the
  // fixtures provider; private commercial/legal facets are labelled estimates.
  entity: (kind: EntityKind, id: string) =>
    resolve("fixtures", () => live.entity(kind, id), () => synthetic.entity(kind, id), `entity:${kind}:${id}`),
  // Entity relationship graph (club↔player↔agent↔sponsor↔competition↔contract).
  entityGraph: (kind: EntityKind, id: string) =>
    resolve(
      "fixtures",
      () => live.entityGraph(kind, id),
      () => synthetic.entityGraph(kind, id),
      `entityGraph:${kind}:${id}`,
    ),
  // Registry search across clubs & people (live by default).
  registry: (query?: string) =>
    resolve("fixtures", () => live.registry(query), () => synthetic.registry(query), `registry:${query ?? "-"}`),
}

export { isProduction }

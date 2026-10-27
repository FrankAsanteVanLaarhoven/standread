"use client"

import useSWR from "swr"
import type { FactWire } from "@/lib/news/fact-file"
import type {
  Decision,
  EcosystemGraph,
  EntityDossier,
  EntityGraph,
  EntityKind,
  Envelope,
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

/**
 * Typed client bindings for the backend seam. Every hook returns the parsed
 * `Envelope`, so components always have access to `meta.dataState` and can
 * render provenance honestly. SWR handles caching, revalidation and polling.
 */

async function fetcher<T>(url: string): Promise<Envelope<T>> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Request failed: ${res.status}`)
  return (await res.json()) as Envelope<T>
}

const LIVE_POLL = 5000
const SLOW_POLL = 30000

export interface SystemStatus {
  mode: "SYNTHETIC_DEMO" | "SYNTHETIC_FORCED" | "MIXED_OR_LIVE"
  providers: { id: string; label: string; envKey: string; live: boolean; note: string }[]
}

export function useStatus() {
  return useSWR<Envelope<SystemStatus>>("/api/status", fetcher, {
    refreshInterval: SLOW_POLL,
  })
}

export function useGraph() {
  return useSWR<Envelope<EcosystemGraph>>("/api/graph", fetcher, { refreshInterval: SLOW_POLL })
}

export function useFixtures() {
  return useSWR<Envelope<Fixture[]>>("/api/fixtures", fetcher, { refreshInterval: LIVE_POLL })
}

export function useFixture(id: string | null) {
  return useSWR<Envelope<Fixture>>(id ? `/api/fixtures/${id}` : null, fetcher, { refreshInterval: LIVE_POLL })
}

export function useEvidence(fixtureId: string | null) {
  return useSWR<Envelope<EvidenceTimeline>>(fixtureId ? `/api/evidence/${fixtureId}` : null, fetcher, {
    refreshInterval: LIVE_POLL,
  })
}

export function useDecisions() {
  return useSWR<Envelope<Decision[]>>("/api/decisions", fetcher, { refreshInterval: LIVE_POLL })
}

export function useTactical(fixtureId: string | null) {
  return useSWR<Envelope<TacticalReport>>(fixtureId ? `/api/tactical/${fixtureId}` : null, fetcher, {
    refreshInterval: LIVE_POLL,
  })
}

export function useScene(fixtureId: string | null) {
  return useSWR<Envelope<TacticalScene>>(fixtureId ? `/api/tactical/${fixtureId}/scene` : null, fetcher, {
    refreshInterval: LIVE_POLL,
  })
}

export function useMultiview(preset: MultiviewPreset, master: string | null, screens: string[]) {
  const key = `/api/multiview?layout=${preset}${master ? `&master=${master}` : ""}${
    screens.length ? `&screens=${screens.join(",")}` : ""
  }`
  return useSWR<Envelope<MultiviewLayout>>(key, fetcher, { refreshInterval: LIVE_POLL })
}

export function useWorkspace(fixtureId: string | null) {
  return useSWR<Envelope<WorkspaceLayout>>(fixtureId ? `/api/workspace/${fixtureId}` : null, fetcher, {
    refreshInterval: SLOW_POLL,
  })
}

export function useInvestigation() {
  return useSWR<Envelope<Investigation>>("/api/investigation", fetcher, { refreshInterval: SLOW_POLL })
}

/** The in-app live "watch" window payload. Polls fast while a match is live. */
export function useMatchTheatre(id: string | null) {
  return useSWR<Envelope<MatchTheatre>>(id ? `/api/match/${id}` : null, fetcher, {
    refreshInterval: LIVE_POLL,
  })
}

/** Real football headlines (RSS). Optional query filters by team/competition. */
export function useNews(query?: string | null) {
  const key = query ? `/api/news?q=${encodeURIComponent(query)}` : "/api/news"
  return useSWR<Envelope<NewsItem[]>>(key, fetcher, { refreshInterval: SLOW_POLL })
}

/** Named correspondents. The server reads X and Redis. The desk polls the snapshot. */
export function useFactWire() {
  return useSWR<Envelope<FactWire>>("/api/wire", fetcher, { refreshInterval: 15000 })
}

/** A club/person dossier. `ref` is `{ kind, id }` or null when closed. */
export function useEntityDossier(ref: { kind: EntityKind; id: string } | null) {
  const key = ref ? `/api/entity/${ref.kind}/${encodeURIComponent(ref.id)}` : null
  return useSWR<Envelope<EntityDossier>>(key, fetcher)
}

/** The entity relationship graph focused on one club/person. */
export function useEntityGraph(ref: { kind: EntityKind; id: string } | null) {
  const key = ref ? `/api/entity-graph/${ref.kind}/${encodeURIComponent(ref.id)}` : null
  return useSWR<Envelope<EntityGraph>>(key, fetcher)
}

/** Registry search across clubs & people. Debounce the query in the caller. */
export function useRegistry(query: string) {
  const q = query.trim()
  return useSWR<Envelope<RegistryResults>>(q ? `/api/registry?q=${encodeURIComponent(q)}` : null, fetcher, {
    keepPreviousData: true,
  })
}

"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import type { EcosystemGraph, Fixture } from "@/lib/contracts"
import { useGraph } from "@/lib/client/api"

function clamp(v: number, a = 0, b = 1) {
  return Math.max(a, Math.min(b, v))
}

/**
 * Wraps the server-provided ecosystem graph (`/api/graph`) and layers gentle
 * client-side drift on top so live fixtures feel alive between SWR refreshes.
 *
 * The server payload is always the source of truth (including `dataState`);
 * drift only nudges presentation values for `live` fixtures. When the source
 * flips to REAL_DATA, this hook keeps working unchanged.
 */
export function useLiveGraph(intervalMs = 2600): {
  nodes: Fixture[]
  edges: EcosystemGraph["edges"]
  dataState: Fixture["dataState"]
  asOf: string | null
  isLoading: boolean
} {
  const { data, isLoading } = useGraph()
  const [drift, setDrift] = useState<Record<string, { momentum: number; threat: number; clock: number }>>({})
  const baseRef = useRef<EcosystemGraph | null>(null)

  // Reset drift whenever a fresh server snapshot arrives.
  useEffect(() => {
    if (data?.data) {
      baseRef.current = data.data
      setDrift({})
    }
  }, [data])

  useEffect(() => {
    const base = baseRef.current
    if (!base) return
    const i = setInterval(() => {
      setDrift((prev) => {
        const next = { ...prev }
        base.nodes.forEach((n) => {
          if (n.state !== "live") return
          const cur = next[n.fixtureId] ?? { momentum: n.signals.momentum, threat: n.signals.threat, clock: n.clock }
          next[n.fixtureId] = {
            momentum: clamp(cur.momentum + (Math.random() - 0.5) * 0.2, -1, 1),
            threat: clamp(cur.threat + (Math.random() - 0.5) * 0.24),
            clock: Math.min(90, cur.clock + (Math.random() > 0.6 ? 1 : 0)),
          }
        })
        return next
      })
    }, intervalMs)
    return () => clearInterval(i)
  }, [intervalMs, data])

  const nodes = useMemo<Fixture[]>(() => {
    const base = data?.data?.nodes ?? []
    return base.map((n) => {
      const d = drift[n.fixtureId]
      if (!d || n.state !== "live") return n
      return {
        ...n,
        clock: d.clock,
        signals: { ...n.signals, momentum: d.momentum, threat: d.threat },
      }
    })
  }, [data, drift])

  return {
    nodes,
    edges: data?.data?.edges ?? [],
    dataState: data?.meta.dataState ?? "SYNTHETIC_DEMO",
    asOf: data?.meta.asOf ?? null,
    isLoading,
  }
}

/** Smoothly animated number that ticks toward a target — for live counters. */
export function useTicker(target: number, step = 0.02) {
  const [v, setV] = useState(target)
  useEffect(() => {
    let raf = 0
    const loop = () => {
      setV((cur) => {
        const d = target - cur
        if (Math.abs(d) < 0.001) return target
        return cur + d * step
      })
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [target, step])
  return v
}

"use client"

import { useEffect, useState } from "react"
import type { EcosystemGraph, Fixture } from "@/lib/contracts"
import { useGraph } from "@/lib/client/api"

/**
 * The ecosystem graph from `/api/graph`.
 *
 * The server snapshot is the whole reading. The clock and the score are not
 * moved on the client between refreshes.
 */
export function useLiveGraph(): {
  nodes: Fixture[]
  edges: EcosystemGraph["edges"]
  dataState: Fixture["dataState"]
  asOf: string | null
  isLoading: boolean
} {
  const { data, isLoading } = useGraph()
  return {
    nodes: data?.data?.nodes ?? [],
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

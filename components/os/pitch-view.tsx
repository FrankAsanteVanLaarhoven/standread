"use client"

import { motion } from "framer-motion"
import { useEffect, useMemo, useState } from "react"
import { useTactical } from "@/lib/client/api"
import { DataStateBadge, Label, LiveDot } from "./ui"

type Dot = { id: number; x: number; y: number; team: "h" | "a" }

function initialDots(): Dot[] {
  // A rough 4-3-3 vs 4-2-3-1 shape.
  const home: [number, number][] = [
    [8, 50], [22, 22], [22, 42], [22, 58], [22, 78], [42, 32], [42, 50], [42, 68], [62, 26], [62, 50], [62, 74],
  ]
  const away: [number, number][] = [
    [92, 50], [78, 24], [78, 42], [78, 58], [78, 76], [60, 40], [60, 60], [46, 30], [46, 50], [46, 70], [34, 50],
  ]
  return [
    ...home.map(([x, y], i) => ({ id: i, x, y, team: "h" as const })),
    ...away.map(([x, y], i) => ({ id: i + 100, x, y, team: "a" as const })),
  ]
}

export function PitchView({ fixtureId }: { fixtureId: string | null }) {
  const { data } = useTactical(fixtureId)
  const trackingAvailable = data?.data?.trackingAvailable ?? false
  const base = useMemo(initialDots, [])
  const [dots, setDots] = useState<Dot[]>(base)
  const [ball, setBall] = useState({ x: 52, y: 48 })

  useEffect(() => {
    const t = setInterval(() => {
      setDots((prev) =>
        prev.map((d, i) => ({
          ...d,
          x: Math.max(3, Math.min(97, base[i].x + (Math.random() - 0.5) * 7)),
          y: Math.max(6, Math.min(94, base[i].y + (Math.random() - 0.5) * 9)),
        })),
      )
      setBall((b) => ({
        x: Math.max(6, Math.min(94, b.x + (Math.random() - 0.5) * 22)),
        y: Math.max(10, Math.min(90, b.y + (Math.random() - 0.5) * 22)),
      }))
    }, 1400)
    return () => clearInterval(t)
  }, [base])

  return (
    <div className="relative">
      <div className="mb-2 flex items-center gap-2">
        <LiveDot />
        <span className="text-sm font-semibold tracking-tight">Reality Layer — Positional View</span>
        {data && <DataStateBadge state={trackingAvailable ? data.meta.dataState : "UNAVAILABLE"} title={trackingAvailable ? undefined : "No optical tracking feed connected — positions are a synthetic reconstruction"} />}
        <Label className="ml-auto">{trackingAvailable ? "optical feed" : "reconstructed shape"}</Label>
      </div>
      <div
        className="relative aspect-[16/10] w-full overflow-hidden rounded-xl border border-border"
        style={{
          background:
            "linear-gradient(0deg, oklch(0.2 0.03 155 / 0.5), oklch(0.16 0.02 265 / 0.7))",
        }}
      >
        {/* Pitch markings */}
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 62" preserveAspectRatio="none">
          <g stroke="oklch(0.88 0.25 148 / 0.25)" strokeWidth="0.25" fill="none" vectorEffect="non-scaling-stroke">
            <rect x="2" y="2" width="96" height="58" />
            <line x1="50" y1="2" x2="50" y2="60" />
            <circle cx="50" cy="31" r="8" />
            <rect x="2" y="16" width="12" height="30" />
            <rect x="86" y="16" width="12" height="30" />
          </g>
        </svg>

        {/* Players */}
        {dots.map((d) => (
          <motion.span
            key={d.id}
            className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
            animate={{ left: `${d.x}%`, top: `${d.y}%` }}
            transition={{ duration: 1.3, ease: "easeInOut" }}
            style={{
              background: d.team === "h" ? "var(--neon)" : "oklch(0.95 0.02 250)",
              boxShadow: d.team === "h" ? "0 0 8px var(--neon)" : "0 0 6px oklch(1 0 0 / 0.6)",
            }}
          />
        ))}
        {/* Ball */}
        <motion.span
          className="absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[color:var(--warning)]"
          animate={{ left: `${ball.x}%`, top: `${ball.y}%` }}
          transition={{ duration: 1.3, ease: "easeInOut" }}
          style={{ boxShadow: "0 0 10px var(--warning)" }}
        />
        {/* Scanning sweep */}
        <div
          className="pointer-events-none absolute inset-y-0 w-1/4"
          style={{
            background: "linear-gradient(90deg, transparent, oklch(0.88 0.25 148 / 0.08), transparent)",
            animation: "sweep 5s linear infinite",
          }}
        />
      </div>
    </div>
  )
}

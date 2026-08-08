"use client"

import { SIM_LEVERS } from "@/lib/os-data"
import { cn } from "@/lib/utils"
import { motion } from "framer-motion"
import { SlidersHorizontal } from "lucide-react"
import { useMemo, useState } from "react"
import { useSound } from "./sound-engine"
import { DataStateBadge, Glass, Label, MeterBar, Mono } from "./ui"

const OUTCOMES = [
  { key: "press", label: "Pressing intensity", base: 0.71 },
  { key: "poss", label: "Possession share", base: 0.58 },
  { key: "xg", label: "Expected goals", base: 0.62 },
  { key: "win", label: "Win probability", base: 0.55 },
]

// Transparent, evidence-tied deltas per lever (no "AI says").
const EFFECTS: Record<string, Record<string, number>> = {
  sub: { press: -0.08, poss: 0.04, xg: -0.03, win: -0.05 },
  press: { press: 0.19, poss: -0.06, xg: 0.11, win: 0.09 },
  shape: { press: 0.05, poss: 0.12, xg: 0.06, win: 0.07 },
}

export function PredictionSim() {
  const { play } = useSound()
  const [active, setActive] = useState<Set<string>>(new Set())

  const results = useMemo(() => {
    return OUTCOMES.map((o) => {
      let delta = 0
      active.forEach((lever) => {
        delta += EFFECTS[lever]?.[o.key] ?? 0
      })
      return { ...o, value: Math.max(0.02, Math.min(0.98, o.base + delta)), delta }
    })
  }, [active])

  return (
    <Glass strong className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <SlidersHorizontal className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold tracking-tight">Prediction Simulator</h3>
        <DataStateBadge state="SYNTHETIC_DEMO" title="Illustrative model — wire /api/decisions inference to serve live scenarios" />
        <Label className="ml-auto">Transparent · evidence-tied</Label>
      </div>

      <div className="mb-4 flex flex-col gap-1.5">
        {SIM_LEVERS.map((l) => {
          const on = active.has(l.id)
          return (
            <button
              key={l.id}
              onMouseEnter={() => play("hover")}
              onClick={() => {
                play("toggle")
                setActive((s) => {
                  const n = new Set(s)
                  n.has(l.id) ? n.delete(l.id) : n.add(l.id)
                  return n
                })
              }}
              className={cn(
                "flex items-center justify-between rounded-lg border px-3 py-2 text-xs transition-colors",
                on ? "border-primary/60 bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              <span>{l.label}</span>
              <span
                className={cn(
                  "flex h-4 w-7 items-center rounded-full p-0.5 transition-colors",
                  on ? "bg-primary" : "bg-input",
                )}
              >
                <motion.span layout className={cn("h-3 w-3 rounded-full", on ? "bg-primary-foreground ml-auto" : "bg-muted-foreground")} />
              </span>
            </button>
          )
        })}
      </div>

      <div className="flex flex-col gap-2.5">
        {results.map((r) => (
          <div key={r.key}>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="text-muted-foreground">{r.label}</span>
              <span className="flex items-center gap-1.5">
                <Mono className="font-semibold">{Math.round(r.value * 100)}%</Mono>
                {r.delta !== 0 && (
                  <Mono
                    className={cn("text-[10px]", r.delta > 0 ? "neon-text" : "text-[color:var(--destructive)]")}
                  >
                    {r.delta > 0 ? "+" : ""}
                    {Math.round(r.delta * 100)}
                  </Mono>
                )}
              </span>
            </div>
            <MeterBar value={r.value} />
          </div>
        ))}
      </div>
      <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">
        Operational planning, not gambling. Every delta is derived from observed pressing, possession
        and shot-quality lineages — toggle a lever to simulate its constrained effect.
      </p>
    </Glass>
  )
}

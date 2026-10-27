"use client"

import { motion } from "framer-motion"
import { Crosshair } from "lucide-react"
import { isObservedTier, OBSERVABILITY_META } from "@/lib/contracts"
import { useTactical } from "@/lib/client/api"
import { ConfidencePill, DataStateBadge, Glass, Label, Mono } from "./ui"

export function TacticalBrain({ fixtureId }: { fixtureId: string | null }) {
  const { data } = useTactical(fixtureId)
  const report = data?.data

  return (
    <Glass strong className="p-4">
      <div className="mb-4 flex items-center gap-2">
        <Crosshair className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold tracking-tight">Tactical Brain</h3>
        {data && <DataStateBadge state={data.meta.dataState} />}
        <Label className="ml-auto">{report?.trackingAvailable ? "Tracking feed" : "No tracking feed"}</Label>
      </div>

      {!report ? (
        <div className="py-8 text-center text-xs text-muted-foreground">Loading tactical report…</div>
      ) : (
        <>
          <div className="mb-4 flex items-center justify-between text-xs">
            <span className="font-semibold text-primary">Home</span>
            <span className="text-muted-foreground">Away</span>
          </div>

          <div className="flex flex-col gap-3">
            {report.metrics.map((s, i) => {
              const total = s.home + s.away || 1
              const homePct = (s.home / total) * 100
              return (
                <div key={s.label}>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <Mono className="font-semibold">{s.home}</Mono>
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      {s.label}
                      <span
                        className="rounded border border-border px-1 py-px text-[8px] uppercase tracking-wider"
                        title={OBSERVABILITY_META[s.observability].definition}
                      >
                        {isObservedTier(s.observability) ? "obs" : "der"}
                      </span>
                    </span>
                    <Mono className="text-muted-foreground">{s.away}</Mono>
                  </div>
                  <div className="flex h-2 items-center gap-0.5">
                    <div className="flex h-full flex-1 justify-end overflow-hidden rounded-l-full bg-input">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${homePct}%` }}
                        transition={{ delay: i * 0.05, type: "spring", stiffness: 120, damping: 20 }}
                        className="h-full rounded-l-full bg-primary"
                        style={{ boxShadow: "0 0 10px var(--neon)" }}
                      />
                    </div>
                    <div className="flex h-full flex-1 overflow-hidden rounded-r-full bg-input">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${100 - homePct}%` }}
                        transition={{ delay: i * 0.05, type: "spring", stiffness: 120, damping: 20 }}
                        className="h-full rounded-r-full"
                        style={{ background: "oklch(0.5 0.02 260)" }}
                      />
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Derived hypotheses — clearly labelled as model output, never fact */}
          <div className="mt-4 border-t border-border pt-3">
            <Label>Derived hypotheses</Label>
            <div className="mt-2 flex flex-col gap-2">
              {report.hypotheses.map((h) => (
                <div key={h.id} className="rounded-lg border border-border bg-input/20 p-2.5">
                  <p className="text-[11px] leading-relaxed text-pretty">{h.statement}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <ConfidencePill state={h.confidence} />
                    <span className="font-mono text-[9px] text-muted-foreground">
                      {h.model} · {h.interval[0]}–{h.interval[1]} · DERIVED
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </Glass>
  )
}

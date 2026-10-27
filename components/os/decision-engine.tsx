"use client"

import { cn } from "@/lib/utils"
import { AnimatePresence, motion } from "framer-motion"
import { ArrowRight, Zap } from "lucide-react"
import { useState, type ReactNode } from "react"
import type { Decision } from "@/lib/contracts"
import { useDecisions } from "@/lib/client/api"
import { useSound } from "./sound-engine"
import { ConfidencePill, DataStateBadge, Glass, Label } from "./ui"

const P_META: Record<Decision["severity"], { color: string; label: string }> = {
  high: { color: "var(--destructive)", label: "High" },
  medium: { color: "var(--warning)", label: "Medium" },
  low: { color: "var(--neon)", label: "Low" },
}

export function DecisionEngine({
  compact,
  onOperation,
  actions,
}: {
  compact?: boolean
  onOperation?: (op: Decision["recommendedOperation"]) => void
  actions?: ReactNode
}) {
  const { play } = useSound()
  const { data } = useDecisions()
  const [done, setDone] = useState<Set<string>>(new Set())

  const all = data?.data ?? []
  const list = all.filter((d) => !done.has(d.decisionId))

  return (
    <Glass strong className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <Zap className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold tracking-tight">Decision Engine</h3>
        {data && <DataStateBadge state={data.meta.dataState} />}
        <Label className="ml-auto">What requires attention</Label>
        {actions}
      </div>

      <div className="flex flex-col gap-2">
        <AnimatePresence initial={false}>
          {list.map((d) => {
            const meta = P_META[d.severity]
            return (
              <motion.div
                key={d.decisionId}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: 40, transition: { duration: 0.25 } }}
                className="group relative overflow-hidden rounded-xl border border-border bg-input/20 p-3"
              >
                <span className="absolute left-0 top-0 h-full w-[3px]" style={{ background: meta.color, boxShadow: `0 0 12px ${meta.color}` }} />
                <div className="flex items-start justify-between gap-2 pl-1.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider"
                        style={{ color: meta.color, background: `color-mix(in oklab, ${meta.color} 16%, transparent)` }}
                      >
                        {meta.label}
                      </span>
                      <span className="truncate text-sm font-medium">{d.subject}</span>
                    </div>
                    {!compact && (
                      <>
                        <div className="mt-1 text-[11px] text-muted-foreground">{d.condition}</div>
                        <div className="mt-1.5 flex items-center gap-2">
                          <ConfidencePill state={d.confidence} />
                          <span className="text-[10px] text-muted-foreground">{d.whyNow}</span>
                        </div>
                      </>
                    )}
                  </div>
                </div>
                <button
                  onMouseEnter={() => play("hover")}
                  onClick={() => {
                    play("success")
                    onOperation?.(d.recommendedOperation)
                    setDone((s) => new Set(s).add(d.decisionId))
                  }}
                  className="mt-2 ml-1.5 flex items-center gap-1.5 rounded-lg border border-primary/40 px-2.5 py-1 text-[11px] font-medium text-primary transition-colors hover:border-primary/70 hover:bg-primary/10"
                >
                  {d.recommendedOperation.label} <ArrowRight className="h-3 w-3" />
                </button>
              </motion.div>
            )
          })}
        </AnimatePresence>
        {list.length === 0 && (
          <div className="rounded-xl border border-dashed border-border py-6 text-center text-xs text-muted-foreground">
            {data ? "Queue cleared. All signals resolved." : "Loading decision feed…"}
          </div>
        )}
      </div>
    </Glass>
  )
}

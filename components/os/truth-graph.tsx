"use client"

import { LINEAGE, TRUTH_EVENT, type LineageStatus } from "@/lib/os-data"
import { cn } from "@/lib/utils"
import { AnimatePresence, motion } from "framer-motion"
import { Check, GitBranch, Minus, TriangleAlert, X } from "lucide-react"
import { useState } from "react"
import { useSound } from "./sound-engine"
import { DataStateBadge, Glass, Label, MeterBar, Mono } from "./ui"

const STATUS_META: Record<LineageStatus, { color: string; icon: typeof Check; label: string }> = {
  confirmed: { color: "var(--neon)", icon: Check, label: "Confirmed" },
  conflict: { color: "var(--destructive)", icon: TriangleAlert, label: "Conflict" },
  withdrawn: { color: "oklch(0.6 0.02 260)", icon: Minus, label: "Withdrawn" },
  pending: { color: "var(--warning)", icon: X, label: "Pending" },
}

export function TruthGraph() {
  const { play } = useSound()
  const [open, setOpen] = useState(false)

  return (
    <Glass strong className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <GitBranch className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold tracking-tight">Live Truth Graph</h3>
        <DataStateBadge state="SYNTHETIC_DEMO" />
        <Label className="ml-auto">{TRUTH_EVENT.label}</Label>
      </div>

      {/* Lineage lanes */}
      <div className="flex flex-col gap-1.5">
        {LINEAGE.map((n, i) => {
          const meta = STATUS_META[n.status]
          const Icon = meta.icon
          return (
            <motion.div
              key={n.id}
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.06 }}
              className="flex items-center gap-3 rounded-lg border border-border bg-input/20 px-3 py-2"
            >
              <span
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
                style={{ background: `color-mix(in oklab, ${meta.color} 20%, transparent)`, color: meta.color }}
              >
                <Icon className="h-3 w-3" strokeWidth={2.5} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-xs font-medium">{n.source}</span>
                  <Mono className="text-[10px] text-muted-foreground">{n.time}</Mono>
                </div>
                <div className="truncate text-[11px] text-muted-foreground">{n.claim}</div>
              </div>
              <div className="hidden w-20 sm:block">
                <MeterBar value={n.trust} />
              </div>
            </motion.div>
          )
        })}
      </div>

      {/* Current confidence + explain */}
      <div className="mt-4 rounded-xl border border-border bg-input/20 p-3">
        <div className="flex items-end justify-between">
          <div>
            <Label>Current confidence</Label>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span className="text-3xl font-semibold neon-text">
                <Mono>{TRUTH_EVENT.confidence.toFixed(2)}</Mono>
              </span>
              <span className="text-[11px] text-muted-foreground">gated on VAR</span>
            </div>
          </div>
          <button
            onMouseEnter={() => play("hover")}
            onClick={() => {
              play("soft")
              setOpen((o) => !o)
            }}
            className="rounded-lg border border-primary/40 px-2.5 py-1 text-[11px] font-medium text-primary transition-colors hover:border-primary/70"
          >
            {open ? "Hide" : "Why?"}
          </button>
        </div>
        <div className="mt-2">
          <MeterBar value={TRUTH_EVENT.confidence} />
        </div>
        <AnimatePresence>
          {open && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-3 text-xs">
                <Explain k="Independent lineages" v="4" />
                <Explain k="Contradictions" v="1" warn />
                <Explain k="Official confirmation" v="Pending" warn />
                <Explain k="Withdrawn lineage" v="1" />
                <Explain k="Model" v="Truth Engine v2" />
                <Explain k="Observations" v="12" />
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">{TRUTH_EVENT.reason}</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Glass>
  )
}

function Explain({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{k}</span>
      <span className={cn("font-mono font-medium", warn ? "text-[color:var(--warning)]" : "text-foreground")}>{v}</span>
    </div>
  )
}

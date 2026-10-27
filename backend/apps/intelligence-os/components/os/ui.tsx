"use client"

import { cn } from "@/lib/utils"
import { motion } from "framer-motion"
import type { ComponentProps, ReactNode } from "react"
import { useSound } from "./sound-engine"
import {
  type ConfidenceState,
  type DataState,
  CONFIDENCE_META,
  DATA_STATE_META,
} from "@/lib/contracts"

/* Glass surface */
export function Glass({
  className,
  strong,
  children,
  ...props
}: ComponentProps<"div"> & { strong?: boolean }) {
  return (
    <div className={cn(strong ? "glass-strong" : "glass", "rounded-2xl", className)} {...props}>
      {children}
    </div>
  )
}

/* Neon-haloed button. No AI iconography — pure operational controls. */
export function NeonButton({
  children,
  className,
  variant = "solid",
  sound = "click",
  onClick,
  ...props
}: /* Typed as what it actually renders. It was `ComponentProps<"button">`
    while the element is `motion.button`, whose props differ — so the handler
    and the spread each needed an `as any`, and two casts hid every real
    mismatch between them. */
Omit<ComponentProps<typeof motion.button>, "children"> & {
  /* `children` is narrowed back to `ReactNode`. Motion widens it to accept a
     `MotionValue`, which this button wraps in a `<span>` and cannot render. */
  children?: ReactNode
  variant?: "solid" | "ghost" | "outline"
  sound?: "click" | "soft" | "toggle" | "open" | "success"
}) {
  const { play } = useSound()
  return (
    <motion.button
      whileHover={{ y: -1 }}
      whileTap={{ scale: 0.96 }}
      onMouseEnter={() => play("hover")}
      onClick={(e) => {
        play(sound)
        onClick?.(e)
      }}
      className={cn(
        "group relative inline-flex select-none items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium tracking-tight transition-colors",
        variant === "solid" && "bg-primary text-primary-foreground neon-halo",
        variant === "outline" && "border border-primary/40 text-foreground hover:border-primary/70",
        variant === "ghost" && "text-muted-foreground hover:text-foreground",
        className,
      )}
      {...props}
    >
      {/* Light-tube sweep on hover */}
      {variant === "solid" && (
        <span className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl">
          <span
            className="absolute top-0 h-full w-1/3 opacity-0 transition-opacity group-hover:opacity-100"
            style={{
              background: "linear-gradient(90deg, transparent, oklch(1 0 0 / 0.45), transparent)",
              animation: "sweep 1.1s linear infinite",
            }}
          />
        </span>
      )}
      <span className="relative z-10 inline-flex items-center gap-2">{children}</span>
    </motion.button>
  )
}

export function LiveDot({ className }: { className?: string }) {
  return (
    <span className={cn("relative inline-flex h-2 w-2", className)}>
      <span className="absolute inline-flex h-full w-full rounded-full bg-primary" style={{ animation: "pulse-ring 1.6s ease-out infinite" }} />
      <span className="relative inline-flex h-2 w-2 rounded-full bg-primary neon-tube" />
    </span>
  )
}

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("font-mono tabular-nums", className)}>{children}</span>
}

export function Label({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground", className)}>
      {children}
    </span>
  )
}

/* Animated confidence / ratio bar */
export function MeterBar({ value, className }: { value: number; className?: string }) {
  const pct = Math.round(value * 100)
  const color =
    value >= 0.75 ? "var(--neon)" : value >= 0.5 ? "var(--warning)" : "var(--destructive)"
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-input", className)}>
      <motion.div
        className="h-full rounded-full"
        style={{ background: color, boxShadow: `0 0 10px ${color}` }}
        initial={{ width: 0 }}
        animate={{ width: `${pct}%` }}
        transition={{ type: "spring", stiffness: 120, damping: 20 }}
      />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Provenance primitives — the honesty layer                          */
/* ------------------------------------------------------------------ */

const DATA_TONE: Record<string, string> = {
  real: "border-primary/50 text-primary bg-primary/10",
  demo: "border-warning/50 text-warning bg-warning/10",
  off: "border-destructive/50 text-destructive bg-destructive/10",
  planned: "border-border text-muted-foreground bg-muted/40",
}

/** Every rendered surface should carry one of these to declare provenance. */
export function DataStateBadge({
  state,
  className,
  title,
}: {
  state: DataState
  className?: string
  title?: string
}) {
  const meta = DATA_STATE_META[state]
  return (
    <span
      title={title ?? `Data state: ${meta.label}`}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.14em]",
        DATA_TONE[meta.tone],
        className,
      )}
    >
      {meta.tone === "real" && <LiveDot />}
      {meta.label}
    </span>
  )
}

const CONF_TONE: Record<ConfidenceState, string> = {
  UNVERIFIABLE: "text-muted-foreground border-border",
  CONTESTED: "text-destructive border-destructive/40",
  PARTIALLY_CORROBORATED: "text-warning border-warning/40",
  CORROBORATED: "text-primary border-primary/40",
  OFFICIALLY_CONFIRMED: "text-primary border-primary/70",
}

/** Semantic confidence — never a fake probability number. */
export function ConfidencePill({ state, className }: { state: ConfidenceState; className?: string }) {
  const meta = CONFIDENCE_META[state]
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] font-medium tracking-tight",
        CONF_TONE[state],
        className,
      )}
    >
      <span className="flex gap-0.5">
        {[0, 1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={cn("h-2.5 w-0.5 rounded-full", i <= meta.rank ? "bg-current" : "bg-current/20")}
          />
        ))}
      </span>
      {meta.label}
    </span>
  )
}

/** Compact lineage readout used by inspectors and evidence surfaces. */
export function LineageChip({ count, className }: { count: number; className?: string }) {
  const ok = count >= 2
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px]",
        ok ? "border-primary/40 text-primary" : "border-warning/40 text-warning",
        className,
      )}
      title={ok ? "Independently corroborated" : "Single lineage — treat as unverified"}
    >
      {count}× lineage
    </span>
  )
}

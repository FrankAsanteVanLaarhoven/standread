"use client"

import type { ReactNode } from "react"
import { motion } from "framer-motion"
import {
  Activity,
  Brain,
  Camera,
  Check,
  Network,
  ShieldCheck,
  Sparkles,
} from "lucide-react"
import { cn } from "@/lib/utils"

/** Small pill used across scenes to label a data field's honesty state. */
function LineageTag({ tone, children }: { tone: "real" | "derived" | "model" | "unavailable"; children: ReactNode }) {
  const styles: Record<string, string> = {
    real: "border-primary/40 bg-primary/10 text-primary",
    derived: "border-warning/40 bg-warning/10 text-warning",
    model: "border-accent bg-accent/60 text-foreground",
    unavailable: "border-destructive/40 bg-destructive/10 text-destructive",
  }
  return (
    <span className={cn("rounded-full border px-2 py-0.5 text-[9px] font-medium uppercase tracking-wide", styles[tone])}>
      {children}
    </span>
  )
}

interface SceneProps {
  /** True once this scene's cursor has "clicked" — gate the payoff animation on this. */
  revealed: boolean
}

/* ---------------------------------------------------------------------- */
/* 1. God View — the live ecosystem graph                                  */
/* ---------------------------------------------------------------------- */
function GodViewScene({ revealed }: SceneProps) {
  const nodes = [
    { x: 18, y: 30 },
    { x: 34, y: 18 },
    { x: 52, y: 34, focus: true },
    { x: 68, y: 20 },
    { x: 78, y: 44 },
    { x: 60, y: 58 },
    { x: 40, y: 64 },
    { x: 24, y: 52 },
  ]
  return (
    <div className="relative h-full w-full">
      <svg className="absolute inset-0 h-full w-full opacity-40">
        <line x1="52%" y1="34%" x2="60%" y2="58%" stroke="oklch(0.88 0.25 148 / 40%)" strokeWidth="1" />
        <line x1="52%" y1="34%" x2="34%" y2="18%" stroke="oklch(0.88 0.25 148 / 25%)" strokeWidth="1" />
      </svg>
      {nodes.map((n, i) => (
        <div
          key={i}
          className="absolute -translate-x-1/2 -translate-y-1/2"
          style={{ left: `${n.x}%`, top: `${n.y}%` }}
        >
          <motion.div
            animate={n.focus && revealed ? { scale: 1.18 } : { scale: 1 }}
            className={cn(
              "flex h-11 w-11 flex-col items-center justify-center rounded-full border text-[9px] font-semibold",
              n.focus && revealed
                ? "border-primary bg-primary/20 text-primary neon-halo"
                : "border-border bg-card/80 text-muted-foreground",
            )}
          >
            <span>v</span>
          </motion.div>
        </div>
      ))}
      <motion.div
        initial={{ opacity: 0, x: 12 }}
        animate={revealed ? { opacity: 1, x: 0 } : { opacity: 0, x: 12 }}
        transition={{ duration: 0.4 }}
        className="absolute right-3 top-3 w-44 rounded-lg border border-border bg-popover/95 p-3 text-[10px] shadow-xl"
      >
        <p className="mb-1 font-semibold text-foreground">Fixture graph</p>
        <p className="text-muted-foreground">Illustration. A node is a match on the public list.</p>
        <div className="mt-2">
          <LineageTag tone="real">Published list</LineageTag>
        </div>
      </motion.div>
    </div>
  )
}

/* ---------------------------------------------------------------------- */
/* 2. Reality Engine — live pulse + watch theatre                          */
/* ---------------------------------------------------------------------- */
function RealityScene({ revealed }: SceneProps) {
  const pulses = [
    { t: "Score", label: "Published when the list has one", tone: "real" as const },
    { t: "Clock", label: "The match clock from that list", tone: "real" as const },
    { t: "Hypothesis", label: "Only before kickoff", tone: "model" as const },
    { t: "Shot map", label: "Unavailable. The feed does not send one", tone: "unavailable" as const },
  ]
  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <div className="flex items-center justify-between rounded-lg border border-border bg-card/60 px-3 py-2">
        <div className="flex items-center gap-2 text-xs font-medium">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
          Home <span className="text-muted-foreground">v</span> Away
        </div>
        <span className="rounded-md border border-border px-2 py-1 text-[10px] font-medium text-muted-foreground">
          Illustration
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 overflow-hidden">
        {pulses.map((p, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0, y: 6 }}
            animate={revealed ? { opacity: 1, y: 0 } : { opacity: 0.35, y: 0 }}
            transition={{ delay: revealed ? i * 0.12 : 0, duration: 0.35 }}
            className="flex items-center justify-between rounded-md border border-border bg-input/20 px-2.5 py-1.5 text-[10px]"
          >
            <span className="text-muted-foreground">{p.t}</span>
            <span className="flex-1 px-2">{p.label}</span>
            <LineageTag tone={p.tone}>{p.tone === "real" ? "Real" : p.tone === "model" ? "Modeled" : "Unavailable"}</LineageTag>
          </motion.div>
        ))}
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------------- */
/* 3. Tactical sandbox — 2D drag & formations                              */
/* ---------------------------------------------------------------------- */
function TacticalScene({ revealed }: SceneProps) {
  const positions = [
    [20, 70], [35, 55], [50, 68], [65, 55], [80, 70],
    [30, 35], [50, 30], [70, 35], [40, 15], [60, 15], [50, 48],
  ]
  return (
    <div className="relative h-full w-full">
      <div className="absolute inset-4 rounded-lg border border-primary/25">
        <div className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-primary/15" />
        <div className="absolute left-1/2 top-1/2 h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/20" />
      </div>
      {positions.map(([x, y], i) => (
        <motion.div
          key={i}
          initial={false}
          animate={
            i === 10 && revealed
              ? { left: `${x + 14}%`, top: `${y - 10}%` }
              : { left: `${x}%`, top: `${y}%` }
          }
          transition={{ duration: 1, ease: "easeInOut" }}
          className={cn(
            "absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border text-[9px] font-bold",
            i === 10 ? "border-primary bg-primary/25 text-primary neon-halo z-10" : "border-border bg-card text-muted-foreground",
          )}
        >
          {i + 1}
        </motion.div>
      ))}
      <motion.div
        initial={{ opacity: 0 }}
        animate={revealed ? { opacity: 1 } : { opacity: 0 }}
        className="absolute bottom-3 left-3 rounded-md border border-border bg-popover/95 px-3 py-1.5 text-[10px]"
      >
        Formation → <span className="font-semibold text-primary">4-2-3-1</span> · sandbox clone
      </motion.div>
    </div>
  )
}

/* ---------------------------------------------------------------------- */
/* 4. 3D Stadium — camera presets                                          */
/* ---------------------------------------------------------------------- */
function StadiumScene({ revealed }: SceneProps) {
  const presets = ["Eagle-eye", "Drone", "Bench cam", "Free orbit"]
  return (
    <div className="flex h-full flex-col">
      <div
        className="relative flex-1 overflow-hidden"
        style={{ perspective: "800px" }}
      >
        <motion.div
          animate={{ rotateX: revealed ? 46 : 30, scale: revealed ? 1.08 : 1 }}
          transition={{ duration: 1, ease: "easeInOut" }}
          className="absolute inset-6 rounded-xl border border-primary/30 bg-gradient-to-b from-primary/10 to-transparent"
          style={{ transformStyle: "preserve-3d" }}
        >
          <div className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-primary/20" />
          <div className="absolute left-1/2 top-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/25" />
          {[...Array(6)].map((_, i) => (
            <div
              key={i}
              className="absolute h-2 w-2 rounded-full bg-primary/70"
              style={{ left: `${18 + i * 12}%`, top: `${30 + (i % 3) * 18}%` }}
            />
          ))}
        </motion.div>
      </div>
      <div className="flex gap-1.5 px-4 pb-4">
        {presets.map((p, i) => (
          <span
            key={p}
            className={cn(
              "rounded-md border px-2 py-1 text-[9px] font-medium",
              i === 1 && revealed ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground",
            )}
          >
            <Camera className="mr-1 inline h-2.5 w-2.5" />
            {p}
          </span>
        ))}
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------------- */
/* 5. Hypothesis Intelligence Desk                                         */
/* ---------------------------------------------------------------------- */
function IntelligenceScene({ revealed }: SceneProps) {
  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <div className="flex items-center gap-2 rounded-lg border border-border bg-card/60 px-3 py-2 text-[10px]">
        <Brain className="h-3.5 w-3.5 text-primary" />
        <span className="text-muted-foreground">&ldquo;This press-shape wins the midfield battle&rdquo;</span>
      </div>
      <motion.button
        animate={revealed ? { boxShadow: "0 0 24px oklch(0.88 0.25 148 / 55%)" } : {}}
        className="flex w-fit items-center gap-1.5 self-start rounded-md border border-primary/50 px-2.5 py-1.5 text-[10px] font-medium text-primary"
      >
        <Sparkles className="h-3 w-3" /> Generate brief
      </motion.button>
      <motion.div
        initial={{ opacity: 0, height: 0 }}
        animate={revealed ? { opacity: 1, height: "auto" } : { opacity: 0, height: 0 }}
        transition={{ duration: 0.4 }}
        className="flex flex-col gap-1.5 overflow-hidden rounded-lg border border-border bg-input/20 p-3 text-[10px]"
      >
        <p className="font-semibold text-foreground">Claim: this shape compresses the middle.</p>
        <p className="text-muted-foreground">Supports: the marks placed on this board.</p>
        <p className="text-muted-foreground">Weakens: a fact the feed did not send.</p>
        <div className="mt-1">
          <LineageTag tone="derived">HYPOTHESIS</LineageTag>
        </div>
      </motion.div>
    </div>
  )
}

/* ---------------------------------------------------------------------- */
/* 6. Investigation graph                                                   */
/* ---------------------------------------------------------------------- */
function InvestigationScene({ revealed }: SceneProps) {
  const nodes = [
    { x: 20, y: 25, label: "Club" },
    { x: 45, y: 15, label: "Agent" },
    { x: 70, y: 30, label: "Transfer" },
    { x: 30, y: 60, label: "Player" },
    { x: 60, y: 65, label: "Official" },
  ]
  const path: [number, number][] = [[0, 1], [1, 2], [3, 0], [4, 2]]
  return (
    <div className="relative h-full w-full p-4">
      <svg className="absolute inset-0 h-full w-full">
        {path.map(([a, b], i) => (
          <motion.line
            key={i}
            x1={`${nodes[a].x}%`}
            y1={`${nodes[a].y}%`}
            x2={`${nodes[b].x}%`}
            y2={`${nodes[b].y}%`}
            stroke="oklch(0.88 0.25 148 / 45%)"
            strokeWidth={revealed && (i === 0 || i === 1) ? 2 : 1}
            initial={false}
            animate={{ opacity: revealed && (i === 0 || i === 1) ? 1 : 0.35 }}
          />
        ))}
      </svg>
      {nodes.map((n, i) => (
        <motion.div
          key={i}
          animate={revealed && i <= 2 ? { scale: 1.12 } : { scale: 1 }}
          className={cn(
            "absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 rounded-lg border px-2 py-1.5 text-[9px]",
            revealed && i <= 2 ? "border-primary bg-primary/15 text-primary" : "border-border bg-card/80 text-muted-foreground",
          )}
          style={{ left: `${n.x}%`, top: `${n.y}%` }}
        >
          <Network className="h-3 w-3" />
          {n.label}
        </motion.div>
      ))}
    </div>
  )
}

/* ---------------------------------------------------------------------- */
/* 7. Evidence drawer                                                       */
/* ---------------------------------------------------------------------- */
function EvidenceScene({ revealed }: SceneProps) {
  return (
    <div className="relative flex h-full">
      <div className="flex-1 space-y-1.5 p-4">
        {["Published score", "Season count", "Win probability", "Shot map"].map((s, i) => (
          <div
            key={s}
            className={cn(
              "flex items-center justify-between rounded-md border px-2.5 py-1.5 text-[10px]",
              i === 0 && revealed ? "border-primary/50 bg-primary/10" : "border-border bg-input/15",
            )}
          >
            <span className={i === 0 && revealed ? "text-primary" : "text-muted-foreground"}>{s}</span>
            <span className="font-mono text-[9px] text-muted-foreground">
              {["Real", "Derived", "Model", "Unavailable"][i]}
            </span>
          </div>
        ))}
      </div>
      <motion.div
        initial={{ x: "100%" }}
        animate={revealed ? { x: "0%" } : { x: "100%" }}
        transition={{ duration: 0.5, ease: "easeOut" }}
        className="absolute right-0 top-0 h-full w-[62%] border-l border-border bg-popover/95 p-3 text-[10px]"
      >
        <div className="mb-2 flex items-center gap-1.5 font-semibold text-foreground">
          <ShieldCheck className="h-3.5 w-3.5 text-primary" /> Why we believe this
        </div>
        <p className="mb-2 text-muted-foreground">A published score keeps its source. A shot map stays unavailable when the feed does not send one.</p>
        <LineageTag tone="real">Provider reported</LineageTag>
      </motion.div>
    </div>
  )
}

/* ---------------------------------------------------------------------- */
/* 8. Account & tiers                                                       */
/* ---------------------------------------------------------------------- */
function AccountScene({ revealed }: SceneProps) {
  const tiers = [
    { name: "Supporter", caps: ["God View", "Night League"] },
    { name: "Professional", caps: ["3D stadium", "Board editing", "Recorder"] },
    { name: "Enterprise", caps: ["Seats", "API, when granted"] },
  ]
  return (
    <div className="flex h-full flex-col gap-3 p-4 pb-24">
      <div className="grid grid-cols-3 gap-2">
        {tiers.map((t, i) => (
          <motion.div
            key={t.name}
            animate={i === 1 && revealed ? { scale: 1.05, y: -2 } : { scale: 1, y: 0 }}
            className={cn(
              "rounded-lg border p-2.5 text-[10px]",
              i === 1 && revealed ? "border-primary bg-primary/10 neon-halo" : "border-border bg-input/15",
            )}
          >
            <p className={cn("mb-1.5 font-semibold", i === 1 && revealed ? "text-primary" : "text-foreground")}>{t.name}</p>
            <ul className="space-y-1">
              {t.caps.map((c) => (
                <li key={c} className="flex items-center gap-1 text-muted-foreground">
                  <Check className={cn("h-2.5 w-2.5 shrink-0", i === 1 && revealed && "text-primary")} />
                  {c}
                </li>
              ))}
            </ul>
          </motion.div>
        ))}
      </div>
      <motion.div
        animate={revealed ? { boxShadow: "0 0 26px oklch(0.88 0.25 148 / 55%)" } : {}}
        className="mt-auto flex items-center justify-center gap-1.5 rounded-md border border-primary/60 bg-primary/10 py-2 text-[11px] font-medium text-primary"
      >
        <Activity className="h-3.5 w-3.5" /> Sign up opens Supporter
      </motion.div>
    </div>
  )
}

/* ---------------------------------------------------------------------- */
/* Script                                                                    */
/* ---------------------------------------------------------------------- */

export interface TrailerScene {
  id: string
  service: string
  title: string
  caption: string
  durationMs: number
  cursor: { x: string; y: string }
  Component: (props: SceneProps) => ReactNode
}

export const TRAILER_SCENES: TrailerScene[] = [
  {
    id: "godview",
    service: "God View",
    title: "Fixtures on one graph",
    caption: "An illustration of the fixture graph. Open God View for the matches on the public list. A node is a match.",
    durationMs: 3800,
    cursor: { x: "52%", y: "34%" },
    Component: GodViewScene,
  },
  {
    id: "reality",
    service: "Reality Engine",
    title: "The match, as published",
    caption: "An illustration. Reality opens after an account. A minute stays unavailable when the feed omits it.",
    durationMs: 3800,
    cursor: { x: "82%", y: "22%" },
    Component: RealityScene,
  },
  {
    id: "tactical",
    service: "Tactical Board",
    title: "A board you can read",
    caption: "An illustration of the sandbox. Editing the board stays with the Professional tier. This shape is not an optical feed.",
    durationMs: 3800,
    cursor: { x: "64%", y: "38%" },
    Component: TacticalScene,
  },
  {
    id: "stadium",
    service: "3D Stadium",
    title: "Camera presets in the stadium",
    caption: "An illustration. Eagle-eye, drone, bench cam, and free orbit sit inside the 3D stadium. That stadium stays with the Professional tier.",
    durationMs: 3600,
    cursor: { x: "28%", y: "88%" },
    Component: StadiumScene,
  },
  {
    id: "intelligence",
    service: "Hypothesis Desk",
    title: "A labelled hypothesis",
    caption: "An illustration. A brief from this desk is labelled HYPOTHESIS. It stays with the Professional tier.",
    durationMs: 3800,
    cursor: { x: "22%", y: "34%" },
    Component: IntelligenceScene,
  },
  {
    id: "investigation",
    service: "Investigation",
    title: "The investigation desk",
    caption: "An illustration. Investigation opens after an account. A missing fact stays unavailable.",
    durationMs: 3600,
    cursor: { x: "45%", y: "15%" },
    Component: InvestigationScene,
  },
  {
    id: "evidence",
    service: "Evidence Drawer",
    title: "\u201cWhy do we believe this?\u201d",
    caption: "An illustration of the labels. A missing feed stays unavailable. One source is not two feeds.",
    durationMs: 3600,
    cursor: { x: "22%", y: "16%" },
    Component: EvidenceScene,
  },
  {
    id: "account",
    service: "Account & Tiers",
    title: "Sign-up opens Supporter",
    caption: "Sign-up opens Supporter. Professional and Enterprise are granted.",
    durationMs: 3600,
    cursor: { x: "50%", y: "20%" },
    Component: AccountScene,
  },
]

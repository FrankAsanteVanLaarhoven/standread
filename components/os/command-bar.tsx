"use client"

import { cn } from "@/lib/utils"
import { motion } from "framer-motion"
import { Bot, Briefcase, Clapperboard, FolderSearch, Globe, Layers, Lock, PenLine, Radio, ScanSearch, Search, Trophy, Volume2, VolumeX } from "lucide-react"
import { useEffect, useState } from "react"
import type { Workspace } from "./os-shell"
import { useSound } from "./sound-engine"
import { Glass, LiveDot, Mono } from "./ui"
import { useStatus } from "@/lib/client/api"
import { AccountChip } from "@/components/auth/account-chip"
import { useViewer } from "@/components/auth/tier-context"

const TABS: { id: Workspace; label: string; name: string; icon: typeof Globe; gated?: boolean }[] = [
  { id: "live", label: "Live", name: "Standread Live", icon: Radio },
  { id: "match", label: "Reality", name: "Standread Reality", icon: Layers, gated: true },
  { id: "scout", label: "Scout", name: "Standread Scout", icon: ScanSearch },
  { id: "reel", label: "Reel", name: "Standread Reel", icon: Clapperboard },
  { id: "league", label: "Play", name: "Standread Play", icon: Trophy },
  { id: "agents", label: "Agents", name: "Standread Agents", icon: Bot },
  { id: "studio", label: "Studio", name: "Standread Studio", icon: PenLine },
  { id: "pro", label: "Pro", name: "Standread Pro", icon: Briefcase },
  { id: "god", label: "Graph", name: "God View", icon: Globe },
  { id: "investigation", label: "Investigate", name: "Investigation", icon: FolderSearch, gated: true },
]

export function CommandBar({
  workspace,
  onWorkspace,
  onOpenRegistry,
}: {
  workspace: Workspace
  onWorkspace: (w: Workspace) => void
  onOpenRegistry: () => void
}) {
  const { play, enabled, setEnabled } = useSound()
  const { authed } = useViewer()
  const { data: status } = useStatus()
  const [clock, setClock] = useState("--:--:--")
  const [showStatus, setShowStatus] = useState(false)

  const mode = status?.data?.mode ?? "SYNTHETIC_DEMO"
  const liveCount = status?.data?.providers.filter((p) => p.live).length ?? 0
  const modeLabel = mode === "MIXED_OR_LIVE" ? `${liveCount} live source${liveCount === 1 ? "" : "s"}` : "Demo data"
  const modeTone = mode === "MIXED_OR_LIVE" ? "border-primary/50 text-primary" : "border-warning/50 text-warning"

  useEffect(() => {
    const tick = () =>
      setClock(
        new Date().toLocaleTimeString("en-GB", { hour12: false }),
      )
    tick()
    const i = setInterval(tick, 1000)
    return () => clearInterval(i)
  }, [])

  return (
    <div className="sticky top-0 z-30 px-3 pt-3 md:px-5">
      <Glass strong className="flex items-center gap-3 rounded-2xl px-3 py-2 md:px-4">
        {/* Brand — links back to the platform's public landing / demo page */}
        <a
          href="/"
          title="Back to the Standread landing page"
          className="flex shrink-0 items-center gap-2 rounded-lg pr-2 transition-opacity hover:opacity-80"
        >
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/15 neon-halo">
            <span className="h-2.5 w-2.5 rounded-sm bg-primary neon-tube" />
          </div>
          <div className="hidden leading-none sm:block">
            <div className="text-sm font-semibold tracking-[0.08em]">
              Stand<span className="neon-text">read</span>
            </div>
            <div className="text-[9px] uppercase leading-tight tracking-[0.12em] text-muted-foreground">
              <span className="block">Feel the game.</span>
              <span className="block">Read the game.</span>
            </div>
          </div>
        </a>

        {/* Workspace switcher */}
        <nav className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-xl bg-input/40 p-1">
          {TABS.map((t) => {
            const active = workspace === t.id
            const locked = !!t.gated && !authed
            const Icon = t.icon
            return (
              <button
                key={t.id}
                onClick={() => {
                  play("toggle")
                  onWorkspace(t.id)
                }}
                onMouseEnter={() => play("hover")}
                aria-label={t.name}
                title={locked ? "Sign up to unlock" : t.name}
                className={cn(
                  "relative flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium tracking-tight transition-colors",
                  active
                    ? "text-primary-foreground"
                    : locked
                      ? "text-muted-foreground/60 hover:text-muted-foreground"
                      : "text-muted-foreground hover:text-foreground",
                )}
              >
                {active && (
                  <motion.span
                    layoutId="ws-pill"
                    className="absolute inset-0 rounded-lg bg-primary neon-halo"
                    transition={{ type: "spring", stiffness: 380, damping: 32 }}
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5" strokeWidth={2} />
                <span className="relative z-10 hidden md:inline">{t.label}</span>
                {locked && <Lock className="relative z-10 h-3 w-3 shrink-0 opacity-70" strokeWidth={2} />}
              </button>
            )
          })}
        </nav>

        {/* Registry search launcher */}
        <button
          onClick={() => {
            play("open")
            onOpenRegistry()
          }}
          onMouseEnter={() => play("hover")}
          className="ml-1 hidden items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground lg:flex"
        >
          <Search className="h-3.5 w-3.5" />
          <span>Search clubs &amp; people</span>
          <kbd className="rounded bg-input px-1.5 py-0.5 font-mono text-[10px]">⌘K</kbd>
        </button>

        <div className="ml-auto flex items-center gap-3">
          {/* Data provenance status */}
          <div className="relative">
            <button
              onMouseEnter={() => play("hover")}
              onClick={() => {
                play("soft")
                setShowStatus((s) => !s)
              }}
              className={cn(
                "flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] transition-colors",
                modeTone,
              )}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-current" style={{ boxShadow: "0 0 6px currentColor" }} />
              <span className="hidden sm:inline">{modeLabel}</span>
            </button>
            {showStatus && status && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                className="absolute right-0 top-full z-50 mt-2 w-72"
              >
                <Glass strong className="p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                      Data provenance
                    </span>
                    <Mono className="text-[9px] text-muted-foreground">{mode}</Mono>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {status.data?.providers.map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-2 rounded-md border border-border bg-input/20 px-2 py-1.5">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium">{p.label}</div>
                          <div className="truncate text-[9px] text-muted-foreground">{p.note}</div>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 rounded-full border px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-wider",
                            p.live ? "border-primary/50 text-primary" : "border-warning/40 text-warning",
                          )}
                        >
                          {p.live ? "Live" : "Demo"}
                        </span>
                      </div>
                    ))}
                  </div>
                  <p className="mt-2 text-[9px] leading-relaxed text-muted-foreground">
                    Providers activate automatically when their credentials are present. Until then the engine serves clearly-labelled
                    synthetic data — never fabricated as real.
                  </p>
                </Glass>
              </motion.div>
            )}
          </div>
          <div className="hidden items-center gap-2 sm:flex">
            <LiveDot />
            <Mono className="text-xs text-muted-foreground">{clock}</Mono>
          </div>
          <div className="hidden h-5 w-px bg-border sm:block" />
          <button
            onClick={() => {
              setEnabled(!enabled)
              play("toggle")
            }}
            onMouseEnter={() => play("hover")}
            aria-label={enabled ? "Mute interface sound" : "Enable interface sound"}
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-lg border transition-colors",
              enabled ? "border-primary/50 text-primary neon-halo" : "border-border text-muted-foreground",
            )}
          >
            {enabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <AccountChip />
        </div>
      </Glass>
    </div>
  )
}

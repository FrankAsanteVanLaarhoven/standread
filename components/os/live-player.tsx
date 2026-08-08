"use client"

import { motion } from "framer-motion"
import {
  ArrowLeftRight,
  CircleDot,
  Clock,
  Flag,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  ShieldAlert,
  TrendingUp,
  VideoOff,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react"
import type { MatchPulseEvent, MatchTheatre as MatchTheatreData } from "@/lib/contracts"
import { cn } from "@/lib/utils"
import { Fact } from "./evidence-drawer"
import { useSound } from "./sound-engine"
import { Glass, Label, LiveDot, Mono } from "./ui"

const PULSE_ICON: Record<MatchPulseEvent["type"], typeof CircleDot> = {
  KICKOFF: Clock,
  GOAL: CircleDot,
  YELLOW: Flag,
  RED: Flag,
  SUB: ArrowLeftRight,
  CORNER: Flag,
  CHANCE: TrendingUp,
  HALFTIME: Clock,
  FULLTIME: Clock,
  VAR: ShieldAlert,
}

/** 1× replays one match-minute every 0.5s (≈45s for a full match). */
const SECONDS_PER_MATCH_MINUTE_AT_1X = 0.5
const SPEEDS = [1, 2, 4] as const
type Speed = (typeof SPEEDS)[number]

/* ------------------------------------------------------------------ */
/* Replay clock — a controllable playhead over the match timeline       */
/* ------------------------------------------------------------------ */

/**
 * Drives play/pause/scrub over the KNOWN match timeline. The playhead can only
 * travel up to `timelineEnd` — the furthest point we actually have evidence
 * for — so we never let the operator "replay" minutes that have not happened.
 */
function useReplayClock(timelineEnd: number) {
  const [playhead, setPlayhead] = useState(timelineEnd)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<Speed>(1)
  const raf = useRef<number | null>(null)
  const last = useRef<number | null>(null)
  const headRef = useRef(playhead)

  useEffect(() => {
    headRef.current = playhead
  }, [playhead])

  // If the known extent shrinks below the playhead (data changed), clamp it.
  useEffect(() => {
    setPlayhead((p) => Math.min(p, timelineEnd))
  }, [timelineEnd])

  useEffect(() => {
    if (!playing) {
      last.current = null
      if (raf.current) cancelAnimationFrame(raf.current)
      return
    }
    const tick = (t: number) => {
      if (last.current == null) last.current = t
      const dt = (t - last.current) / 1000
      last.current = t
      setPlayhead((p) => {
        const next = p + (dt / SECONDS_PER_MATCH_MINUTE_AT_1X) * speed
        if (next >= timelineEnd) {
          setPlaying(false)
          return timelineEnd
        }
        return next
      })
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current)
    }
  }, [playing, speed, timelineEnd])

  const toggle = useCallback(() => {
    setPlaying((pl) => {
      if (!pl && headRef.current >= timelineEnd - 0.05) {
        // At the end → rewind and replay from kick-off.
        setPlayhead(0)
      }
      return !pl
    })
  }, [timelineEnd])

  const seek = useCallback(
    (v: number) => {
      setPlaying(false)
      setPlayhead(Math.max(0, Math.min(v, timelineEnd)))
    },
    [timelineEnd],
  )

  const cycleSpeed = useCallback(() => {
    setSpeed((s) => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length])
  }, [])

  return { playhead, playing, speed, toggle, seek, cycleSpeed }
}

/* ------------------------------------------------------------------ */
/* Fullscreen — native FS on our container, with a graceful fallback    */
/* ------------------------------------------------------------------ */

function useFullscreen(ref: RefObject<HTMLElement | null>) {
  const [isFs, setIsFs] = useState(false)
  const [blocked, setBlocked] = useState(false)

  useEffect(() => {
    const onChange = () => setIsFs(Boolean(document.fullscreenElement))
    document.addEventListener("fullscreenchange", onChange)
    return () => document.removeEventListener("fullscreenchange", onChange)
  }, [])

  const toggle = useCallback(async () => {
    const el = ref.current
    if (!el) return
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await el.requestFullscreen()
    } catch {
      // Sandboxed previews often block the Fullscreen API. The Live Room is
      // already a full-viewport in-app surface, so we flag it and move on.
      setBlocked(true)
    }
  }, [ref])

  return { isFs, blocked, toggle }
}

/* ------------------------------------------------------------------ */
/* Live Player — the honest, controllable "watch" surface               */
/* ------------------------------------------------------------------ */

export function LivePlayer({ theatre }: { theatre: MatchTheatreData }) {
  const f = theatre.fixture
  const live = f.state === "live" || f.state === "ht"
  // Fullscreen targets the PLAYER panel only (this Glass), not the whole Live
  // Room — so expanding fills the window with the display screen alone, leaving
  // the stats / evidence / social columns out of the fullscreen view.
  const playerRef = useRef<HTMLDivElement>(null)

  // The furthest KNOWN point on the timeline — we can replay up to here only.
  const { timelineEnd, knownBeats, unplacedBeats } = useMemo(() => {
    const known = theatre.pulse.filter((e) => e.minute != null)
    const unplaced = theatre.pulse.filter((e) => e.minute == null)
    const edge =
      f.state === "live" ? f.clock : f.state === "ft" ? 90 : f.state === "ht" ? 45 : 0
    const end = Math.max(edge, 0, ...known.map((e) => e.minute as number))
    return { timelineEnd: end, knownBeats: known, unplacedBeats: unplaced }
  }, [theatre.pulse, f.state, f.clock])

  const started = timelineEnd > 0 || theatre.pulse.length > 1
  const { playhead, playing, speed, toggle, seek, cycleSpeed } = useReplayClock(timelineEnd)
  const { isFs, toggle: toggleFs } = useFullscreen(playerRef)

  // Beats revealed at the current playhead: known beats up to the playhead,
  // newest first, followed by the always-visible unplaced tray.
  const revealed = useMemo(
    () => knownBeats.filter((e) => (e.minute as number) <= playhead + 0.001),
    [knownBeats, playhead],
  )
  const momentumPct = ((f.signals.momentum + 1) / 2) * 100

  return (
    <Glass
      ref={playerRef}
      strong
      className={cn(
        "flex min-h-0 flex-col overflow-hidden p-0",
        // When fullscreen, the Glass IS the viewport: fill it, drop the rounded
        // corners, and give it a solid backdrop so nothing shows through.
        isFs && "h-screen w-screen rounded-none bg-background",
      )}
    >
      {/* honest broadcast banner */}
      <div className="flex items-center gap-2 border-b border-border/60 bg-input/30 px-4 py-2">
        <ShieldAlert className="h-3.5 w-3.5 text-primary" />
        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
          Intelligence broadcast — no video rights. {theatre.broadcast.note.split(" — ")[0]}.
        </span>
      </div>

      {/* video stage — a REAL <video> element behind an honest overlay */}
      <div className="relative aspect-video w-full shrink-0 overflow-hidden bg-black">
        {/* The actual playback surface. Sourceless until a licensed feed is
            wired; kept mounted so future rights just set a src + hide overlay. */}
        <video
          className="h-full w-full object-cover"
          playsInline
          muted
          controls={false}
          aria-hidden="true"
        />

        {/* neon signal backdrop (this is a data broadcast, not a video feed) */}
        <div className="pointer-events-none absolute inset-0 opacity-[0.16]">
          <div className="grid h-full w-full grid-cols-8 grid-rows-5">
            {Array.from({ length: 40 }).map((_, i) => (
              <div key={i} className="border border-primary/30" />
            ))}
          </div>
        </div>

        {/* STREAM UNAVAILABLE — the honest empty state */}
        {!theatre.broadcast.hasVideoRights && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
            <VideoOff className="h-7 w-7 text-primary/80" />
            <p className="text-sm font-semibold uppercase tracking-[0.24em] text-foreground">Stream unavailable</p>
            <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              No licensed video source connected
            </p>
            <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-muted-foreground text-pretty">
              {theatre.broadcast.note}
            </p>
          </div>
        )}

        {/* live scoreline overlay (top-left) */}
        <div className="absolute left-3 top-3 flex items-center gap-2 rounded-lg bg-background/70 px-2.5 py-1 backdrop-blur-md">
          {live && <LiveDot />}
          <Mono className="text-sm font-bold">
            {f.home.short} {f.scoreProjection.home}–{f.scoreProjection.away} {f.away.short}
          </Mono>
          <span className="text-[9px] uppercase tracking-wider text-muted-foreground">
            {live ? `${f.clock}'` : f.state.toUpperCase()}
          </span>
        </div>
      </div>

      {/* transport bar — full playback control, always visible */}
      <div className="flex items-center gap-2 border-y border-border/60 bg-input/20 px-3 py-2">
        <button
          type="button"
          onClick={toggle}
          disabled={!started}
          aria-label={playing ? "Pause timeline" : "Play timeline"}
          className={cn(
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors",
            started
              ? "border-primary bg-primary/10 text-primary neon-halo hover:bg-primary/20"
              : "cursor-not-allowed border-border text-muted-foreground/50",
          )}
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>

        <input
          type="range"
          min={0}
          max={Math.max(timelineEnd, 1)}
          step={0.5}
          value={playhead}
          disabled={!started}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label="Scrub match timeline"
          className="h-1 flex-1 cursor-pointer accent-[var(--neon)] disabled:cursor-not-allowed disabled:opacity-40"
        />

        <Mono className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
          {Math.round(playhead)}&apos; / {Math.round(timelineEnd)}&apos;
        </Mono>

        <button
          type="button"
          onClick={cycleSpeed}
          disabled={!started}
          aria-label="Playback speed"
          className="shrink-0 rounded-md border border-border px-2 py-1 text-[10px] font-semibold tabular-nums text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-40"
        >
          {speed}×
        </button>

        <button
          type="button"
          onClick={toggleFs}
          aria-label={isFs ? "Exit fullscreen" : "Enter fullscreen"}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
        >
          {isFs ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* momentum + team pulse */}
      <div className="flex items-center gap-4 px-4 py-3">
        <TeamPulse name={f.home.short} accent momentum={f.signals.momentum > 0} />
        <div className="flex-1">
          <div className="mb-1 flex items-center justify-between text-[9px] uppercase tracking-wider text-muted-foreground">
            <span>Momentum (inferred)</span>
            <span>{f.home.short} vs {f.away.short}</span>
          </div>
          <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-input">
            <span className="absolute inset-y-0 left-1/2 w-px bg-border" />
            <motion.span
              className="absolute inset-y-0 rounded-full bg-primary"
              style={{ boxShadow: "0 0 10px var(--neon)" }}
              initial={false}
              animate={{
                left: f.signals.momentum >= 0 ? "50%" : `${momentumPct}%`,
                right: f.signals.momentum >= 0 ? `${100 - momentumPct}%` : "50%",
              }}
              transition={{ type: "spring", stiffness: 120, damping: 20 }}
            />
          </div>
        </div>
        <TeamPulse name={f.away.short} momentum={f.signals.momentum < 0} />
      </div>

      {/* match pulse timeline — revealed up to the playhead */}
      <div className="min-h-0 flex-1 overflow-y-auto border-t border-border/60 px-4 py-3">
        <div className="mb-2 flex items-center gap-2">
          <Label>Match Pulse</Label>
          <span className="text-[9px] uppercase tracking-wider text-muted-foreground">{pulseHonesty(theatre)}</span>
        </div>

        {!started && <p className="text-xs text-muted-foreground">No beats yet — match not started.</p>}

        {/* known-minute beats revealed by the playhead (newest first) */}
        <div className="space-y-1.5">
          {[...revealed].reverse().map((ev) => (
            <PulseRow key={ev.id} ev={ev} homeShort={f.home.short} awayShort={f.away.short} lineage={theatre.lineage} />
          ))}
        </div>

        {/* unplaced beats — real events whose exact minute is unavailable, so we
            can NOT honestly drop them onto the timeline. Always shown. */}
        {unplacedBeats.length > 0 && (
          <div className="mt-3 border-t border-dashed border-border/60 pt-2.5">
            <p className="mb-1.5 text-[9px] uppercase tracking-wider text-amber-500/80">
              Minute unavailable · not placed on timeline
            </p>
            <div className="space-y-1.5">
              {unplacedBeats.map((ev) => (
                <PulseRow key={ev.id} ev={ev} homeShort={f.home.short} awayShort={f.away.short} lineage={theatre.lineage} />
              ))}
            </div>
          </div>
        )}
      </div>
    </Glass>
  )
}

/* ------------------------------------------------------------------ */
/* Sub-components (moved from match-theatre — this is their home now)   */
/* ------------------------------------------------------------------ */

function TeamPulse({ name, accent, momentum }: { name: string; accent?: boolean; momentum: boolean }) {
  return (
    <div className="relative flex flex-col items-center gap-2">
      <div
        className={cn(
          "flex h-14 w-14 items-center justify-center rounded-2xl border text-sm font-bold tracking-tight md:h-16 md:w-16",
          accent ? "border-primary/50 text-primary" : "border-border text-foreground",
        )}
      >
        {name}
        {momentum && (
          <motion.span
            className="absolute inset-0 rounded-2xl border border-primary/60"
            animate={{ opacity: [0.6, 0, 0.6], scale: [1, 1.12, 1] }}
            transition={{ duration: 2, repeat: Number.POSITIVE_INFINITY }}
          />
        )}
      </div>
    </div>
  )
}

/**
 * Match Pulse honesty caption, DERIVED from the lineage rather than hardcoded.
 * If any goal's minute is UNAVAILABLE we say so; otherwise we describe the
 * source posture (real feed vs synthetic demo).
 */
function pulseHonesty(theatre: MatchTheatreData): string {
  const minuteUnavailable = Object.values(theatre.lineage).some(
    (l) => l.fieldId.startsWith("pulse.") && l.fieldId.endsWith(".minute") && l.observability === "UNAVAILABLE",
  )
  const anyReal = theatre.pulse.some((e) => e.dataState === "REAL_DATA")
  if (anyReal && minuteUnavailable) return "goals real · exact minutes unavailable on free tier"
  if (anyReal) return "provider-reported beats"
  return "synthetic demo beats"
}

function PulseRow({
  ev,
  homeShort,
  awayShort,
  lineage,
}: {
  ev: MatchPulseEvent
  homeShort: string
  awayShort: string
  lineage: MatchTheatreData["lineage"]
}) {
  const Icon = PULSE_ICON[ev.type]
  const isCard = ev.type === "YELLOW" || ev.type === "RED"
  const alignRight = ev.side === "away"
  const minuteFieldId = ev.fieldId ? `${ev.fieldId}.minute` : undefined
  const minuteUnavailable = minuteFieldId ? lineage[minuteFieldId]?.observability === "UNAVAILABLE" : false
  const minuteDisplay = ev.minute != null ? `${ev.minute}'` : minuteUnavailable ? "?" : "—"

  return (
    <div className={cn("flex items-center gap-2 rounded-lg bg-input/25 px-2.5 py-1.5", alignRight && "flex-row-reverse text-right")}>
      <span
        className={cn(
          "flex h-6 w-6 shrink-0 items-center justify-center rounded-md",
          ev.type === "GOAL" ? "bg-primary/20 text-primary" : "bg-input/60 text-muted-foreground",
          ev.type === "RED" && "bg-destructive/20 text-destructive",
        )}
      >
        {isCard ? (
          <span className={cn("h-3 w-2 rounded-[1px]", ev.type === "YELLOW" ? "bg-[oklch(0.85_0.17_95)]" : "bg-destructive")} />
        ) : (
          <Icon className="h-3.5 w-3.5" />
        )}
      </span>
      <div className={cn("flex min-w-0 flex-1 items-center gap-2", alignRight && "flex-row-reverse")}>
        {/* The minute is its own inspectable field — a "?" is an honest, clickable "unavailable". */}
        {minuteFieldId ? (
          <Fact fieldId={minuteFieldId} inline>
            <Mono className={cn("text-[10px]", minuteUnavailable ? "text-amber-500/80" : "text-muted-foreground")}>
              {minuteDisplay}
            </Mono>
          </Fact>
        ) : (
          <Mono className="text-[10px] text-muted-foreground">{minuteDisplay}</Mono>
        )}
        {/* The beat's FACT is separately inspectable. */}
        {ev.fieldId ? (
          <Fact fieldId={ev.fieldId} inline>
            <span className="truncate text-xs font-medium">{ev.label}</span>
          </Fact>
        ) : (
          <span className="truncate text-xs font-medium">{ev.label}</span>
        )}
        {ev.side !== "neutral" && (
          <span className="text-[9px] uppercase tracking-wider text-muted-foreground">{ev.side === "home" ? homeShort : awayShort}</span>
        )}
      </div>
    </div>
  )
}

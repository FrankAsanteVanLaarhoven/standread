"use client"

import { cn } from "@/lib/utils"
import { motion } from "framer-motion"
import { GitBranch, History, Pause, Play, Rewind } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { useEvidence } from "@/lib/client/api"
import {
  clockToMs,
  logExtent,
  reconstructAsOf,
  timelineMarkers,
} from "@/lib/contracts/time-machine"
import { useSound } from "./sound-engine"
import { ConfidencePill, DataStateBadge, Glass, Label, Mono } from "./ui"

/**
 * Evidence Time Machine (computed).
 * ---------------------------------
 * Scrubs an `as_of` instant across the assertion log and RECONSTRUCTS the
 * believed state at that instant on the client via `reconstructAsOf`. Nothing
 * is pre-baked: dragging back past a correction genuinely un-knows it, and
 * supersession is evaluated relative to the scrub position — the panel proves
 * the reconstruction is derived from history, not replayed from canned frames.
 */
export function EvidenceTimeMachine({ fixtureId }: { fixtureId: string | null }) {
  const { play } = useSound()
  const { data } = useEvidence(fixtureId)
  const assertions = useMemo(() => data?.data?.assertions ?? [], [data])

  const markers = useMemo(() => timelineMarkers(assertions), [assertions])
  const { startMs, endMs } = useMemo(() => logExtent(assertions), [assertions])
  const span = Math.max(1, endMs - startMs)

  // Scrub position in ms. Defaults to the settled end whenever a log loads.
  const [atMs, setAtMs] = useState(endMs)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    setAtMs(endMs)
    setPlaying(false)
  }, [endMs])

  // Playback sweeps the scrubber from start to end, snapping through markers.
  const raf = useRef<number | null>(null)
  useEffect(() => {
    if (!playing) return
    let start: number | null = null
    const DURATION = 4200
    const from = atMs >= endMs ? startMs : atMs
    const step = (t: number) => {
      if (start === null) start = t
      const p = Math.min(1, (t - start) / DURATION)
      const next = from + (endMs - from) * p
      setAtMs(next)
      if (p >= 1) {
        setPlaying(false)
        return
      }
      raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing])

  const frame = useMemo(() => reconstructAsOf(assertions, atMs), [assertions, atMs])

  if (!assertions.length) {
    return (
      <Glass strong className="flex min-h-[280px] items-center justify-center p-4">
        <span className="text-xs text-muted-foreground">Loading evidence lineage…</span>
      </Glass>
    )
  }

  const pct = (ms: number) => ((ms - startMs) / span) * 100
  const activeMarkerId = frame.currentId

  return (
    <Glass strong className="p-4">
      <div className="mb-1 flex items-center gap-2">
        <History className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold tracking-tight">Evidence Time Machine</h3>
        {data && <DataStateBadge state={data.meta.dataState} />}
        <Label className="ml-auto">Reconstructed as of scrub</Label>
      </div>
      <p className="mb-4 text-[11px] text-muted-foreground">{data?.data?.label}</p>

      {/* Reconstructed belief at the current scrub instant */}
      <motion.div
        key={frame.currentId ?? "none"}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className={cn(
          "rounded-xl border bg-input/20 p-3",
          frame.contested ? "border-[oklch(0.72_0.19_35)]/60" : "border-border",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-pretty">{frame.headline}</span>
          <Mono className="shrink-0 text-xs text-primary">{frame.at}</Mono>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground text-pretty">{frame.detail}</p>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-2">
            <Label>confidence</Label>
            <ConfidencePill state={frame.confidence} />
          </div>
          {frame.lineages > 0 && (
            <Mono className="text-[10px] text-muted-foreground">
              {frame.lineages} independent {frame.lineages === 1 ? "lineage" : "lineages"}
            </Mono>
          )}
          {frame.supersededIds.length > 0 && (
            <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
              <GitBranch className="h-3 w-3" />
              {frame.supersededIds.length} superseded
            </span>
          )}
        </div>
      </motion.div>

      {/* Scrubber track */}
      <div className="relative mb-2 mt-6 h-1 rounded-full bg-input">
        <div
          className="absolute left-0 top-0 h-full rounded-full bg-primary neon-tube"
          style={{ width: `${pct(atMs)}%` }}
        />
        {markers.map((m) => {
          const superseded = frame.supersededIds.includes(m.id)
          const isCurrent = m.id === activeMarkerId
          const reached = m.atMs <= atMs
          return (
            <button
              key={m.id}
              onMouseEnter={() => play("hover")}
              onClick={() => {
                play("soft")
                setAtMs(m.atMs)
                setPlaying(false)
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${pct(m.atMs)}%`, top: "50%" }}
              aria-label={`Reconstruct as of ${m.at}`}
            >
              <span
                className={cn(
                  "block rounded-full transition-all",
                  reached ? "bg-primary neon-tube" : "bg-input ring-1 ring-border",
                  superseded && "bg-muted-foreground/50 ring-1 ring-muted-foreground/40 line-through",
                  isCurrent ? "h-4 w-4 ring-2 ring-primary/50" : reached ? "h-3 w-3" : "h-2.5 w-2.5",
                )}
              />
            </button>
          )
        })}
      </div>

      {/* Continuous scrub range — the whole point: any instant, not just marks */}
      <input
        type="range"
        min={startMs}
        max={endMs}
        step={Math.max(1, Math.round(span / 240))}
        value={Math.round(atMs)}
        onChange={(e) => {
          setAtMs(Number(e.target.value))
          setPlaying(false)
        }}
        className="h-1 w-full cursor-pointer appearance-none bg-transparent accent-primary"
        aria-label="Scrub reconstruction time"
      />

      <div className="mt-1 flex justify-between px-0.5">
        {markers.map((m) => (
          <Mono
            key={m.id}
            className={cn("text-[9px]", m.id === activeMarkerId ? "text-primary" : "text-muted-foreground/60")}
          >
            {m.at.split(".")[0]}
          </Mono>
        ))}
      </div>

      {/* Transport */}
      <div className="mt-4 flex items-center gap-2">
        <TransportBtn
          onClick={() => {
            play("soft")
            setAtMs(startMs)
            setPlaying(false)
          }}
        >
          <Rewind className="h-3.5 w-3.5" />
        </TransportBtn>
        <TransportBtn
          primary
          onClick={() => {
            play("toggle")
            if (atMs >= endMs) setAtMs(startMs)
            setPlaying((p) => !p)
          }}
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span className="text-xs">{playing ? "Pause" : "Replay truth"}</span>
        </TransportBtn>
        <Mono className="ml-auto text-[10px] text-muted-foreground">
          {clockToMs(markers[0].at) === atMs ? "start" : atMs >= endMs ? "now" : "rewound"}
        </Mono>
      </div>
    </Glass>
  )
}

function TransportBtn({
  children,
  onClick,
  primary,
}: {
  children: React.ReactNode
  onClick: () => void
  primary?: boolean
}) {
  const { play } = useSound()
  return (
    <button
      onMouseEnter={() => play("hover")}
      onClick={onClick}
      className={cn(
        "flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors",
        primary
          ? "bg-primary text-primary-foreground neon-halo"
          : "border border-border text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  )
}

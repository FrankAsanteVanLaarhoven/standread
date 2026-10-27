"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { Pause, Play, Volume2 } from "lucide-react"
import { TRAILER_SCENES } from "@/components/landing/trailer-scenes"
import { TrailerCursor } from "@/components/landing/trailer-cursor"
import { cn } from "@/lib/utils"

const CLICK_AT_MS = 1100

/**
 * The self-playing 30-second capability trailer. Cycles through every
 * major surface of the platform — God View, Reality Engine, the tactical
 * board (2D + 3D), the Hypothesis Desk, Investigation graph, the evidence
 * drawer, and account/tiers — with a scripted cursor "clicking" through
 * each one, then loops. Entirely self-contained mock UI; no live data or
 * heavy 3D engine, so it's safe to autoplay on the landing page.
 */
export function TrailerDemo() {
  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [playing, setPlaying] = useState(true)
  const [elapsed, setElapsed] = useState(0)
  const startRef = useRef(Date.now())

  const scene = TRAILER_SCENES[index]
  const totalMs = useMemo(() => TRAILER_SCENES.reduce((sum, s) => sum + s.durationMs, 0), [])

  // Advance scenes.
  useEffect(() => {
    if (!playing) return
    setRevealed(false)
    const revealTimer = setTimeout(() => setRevealed(true), CLICK_AT_MS)
    const advanceTimer = setTimeout(() => {
      setIndex((i) => (i + 1) % TRAILER_SCENES.length)
    }, scene.durationMs)
    return () => {
      clearTimeout(revealTimer)
      clearTimeout(advanceTimer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, playing])

  // Elapsed-time readout (loops with the reel).
  useEffect(() => {
    if (!playing) return
    startRef.current = Date.now() - elapsed
    const id = setInterval(() => {
      setElapsed((Date.now() - startRef.current) % totalMs)
    }, 100)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing])

  const elapsedSec = Math.floor(elapsed / 1000)
  const totalSec = Math.round(totalMs / 1000)

  return (
    <div className="mx-auto w-full max-w-4xl">
      {/* Window chrome */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card/60 shadow-2xl shadow-black/40">
        <div className="flex items-center gap-3 border-b border-border bg-secondary/40 px-4 py-2.5">
          <div className="flex gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-destructive/70" />
            <span className="h-2.5 w-2.5 rounded-full bg-warning/70" />
            <span className="h-2.5 w-2.5 rounded-full bg-primary/70" />
          </div>
          <div className="mx-auto flex items-center gap-1.5 rounded-md bg-input/40 px-3 py-1 text-[10px] text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
            Illustration · {scene.service}
          </div>
          <button
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? "Pause trailer" : "Play trailer"}
            className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>
        </div>

        {/* Stage */}
        <div className="relative aspect-[16/10] w-full overflow-hidden bg-background">
          <AnimatePresence mode="wait">
            <motion.div
              key={scene.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.35 }}
              className="absolute inset-0"
            >
              <scene.Component revealed={revealed} />
            </motion.div>
          </AnimatePresence>
          {playing && <TrailerCursor x={scene.cursor.x} y={scene.cursor.y} clickKey={scene.id} />}

          {/* Scene label */}
          <div className="pointer-events-none absolute bottom-0 left-0 right-0 bg-gradient-to-t from-background/95 to-transparent p-4 pt-10">
            <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-primary">{scene.service}</p>
            <p className="text-sm font-semibold text-foreground">{scene.title}</p>
            <p className="mt-0.5 max-w-md text-[11px] text-muted-foreground">{scene.caption}</p>
          </div>
        </div>

        {/* Scrubber / progress rail */}
        <div className="flex items-center gap-3 border-t border-border bg-secondary/30 px-4 py-2.5">
          <Volume2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <div className="flex flex-1 gap-1">
            {TRAILER_SCENES.map((s, i) => (
              <div key={s.id} className="h-1 flex-1 overflow-hidden rounded-full bg-input/50">
                <motion.div
                  className="h-full bg-primary"
                  initial={false}
                  animate={{
                    width: i < index ? "100%" : i === index ? (playing ? "100%" : "0%") : "0%",
                  }}
                  transition={i === index && playing ? { duration: scene.durationMs / 1000, ease: "linear" } : { duration: 0.2 }}
                />
              </div>
            ))}
          </div>
          <span className="w-16 shrink-0 text-right font-mono text-[10px] text-muted-foreground">
            0:{String(elapsedSec).padStart(2, "0")} / 0:{totalSec}
          </span>
        </div>
      </div>

      {/* Scene chooser (jump to any capability directly) */}
      <div className="mt-4 flex flex-wrap justify-center gap-1.5">
        {TRAILER_SCENES.map((s, i) => (
          <button
            key={s.id}
            onClick={() => {
              setIndex(i)
              setPlaying(true)
            }}
            className={cn(
              "rounded-full border px-3 py-1 text-[10px] font-medium transition-colors",
              i === index ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            {s.service}
          </button>
        ))}
      </div>
    </div>
  )
}

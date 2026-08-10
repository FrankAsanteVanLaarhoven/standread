"use client"

import { cn } from "@/lib/utils"
import { AnimatePresence, motion } from "framer-motion"
import { Crosshair, GitBranch, Pin, PinOff, Radio, Star, Volume2, VolumeX, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import type { Fixture, MultiviewPreset } from "@/lib/contracts"
import { useFixtures, useMultiview } from "@/lib/client/api"
import { useSound } from "./sound-engine"
import { DataStateBadge, Glass, Label, LiveDot, Mono } from "./ui"

const COLS: Record<MultiviewPreset, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  4: "grid-cols-2",
  6: "grid-cols-3",
  9: "grid-cols-3",
  12: "grid-cols-4",
  16: "grid-cols-4",
  20: "grid-cols-5",
}

interface Tile {
  fixtureId: string
  pinned: boolean
  muted: boolean
  streamEntitled: boolean
}

/* ------------------------------------------------------------------ */
/* Screens chooser — the transient preset picker                       */
/* ------------------------------------------------------------------ */

export function ScreensChooser({
  presets,
  active,
  current,
  onPick,
  onClose,
}: {
  presets: MultiviewPreset[]
  active: boolean
  current: MultiviewPreset
  onPick: (p: MultiviewPreset) => void
  onClose: () => void
}) {
  const { play } = useSound()
  return (
    <motion.div
      initial={{ opacity: 0, y: -8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -8, scale: 0.98 }}
      transition={{ type: "spring", stiffness: 380, damping: 30 }}
      className="absolute right-0 top-full z-50 mt-2 w-72"
    >
      <Glass strong className="p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Multiview</span>
          {active && (
            <button
              onClick={() => {
                play("soft")
                onClose()
              }}
              className="text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
            >
              Collapse
            </button>
          )}
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {presets.map((p) => {
            const on = active && current === p
            return (
              <button
                key={p}
                onMouseEnter={() => play("hover")}
                onClick={() => {
                  play("toggle")
                  onPick(p)
                }}
                className={cn(
                  "flex aspect-square flex-col items-center justify-center rounded-lg border text-sm font-semibold transition-colors",
                  on
                    ? "border-primary/60 bg-primary/15 text-primary neon-halo"
                    : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
                )}
              >
                <MiniGridGlyph n={p} />
                <span className="mt-1 text-[11px]">{p}</span>
              </button>
            )
          })}
        </div>
        <p className="mt-2 text-[9px] leading-relaxed text-muted-foreground">
          Ephemeral operational layout. Press <kbd className="rounded bg-input px-1">Esc</kbd> or Collapse to return to the
          Reality Engine without losing your selected matches.
        </p>
      </Glass>
    </motion.div>
  )
}

function MiniGridGlyph({ n }: { n: number }) {
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : n <= 16 ? 4 : 5
  const cells = Math.min(n, 20)
  return (
    <div className="grid gap-px" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, width: 22, height: 16 }}>
      {Array.from({ length: cells }).map((_, i) => (
        <span key={i} className="rounded-[1px] bg-current opacity-70" />
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Multiview grid — the ephemeral operational workspace                */
/* ------------------------------------------------------------------ */

export function Multiview({
  preset,
  master,
  screens,
  onMaster,
  onScreens,
  onTactical,
  onEvidence,
  onWatch,
}: {
  preset: MultiviewPreset
  master: string | null
  screens: string[]
  onMaster: (id: string | null) => void
  onScreens: (ids: string[]) => void
  onTactical: (id: string) => void
  onEvidence: (id: string) => void
  onWatch: (id: string) => void
}) {
  const { play } = useSound()
  const { data: layoutEnv } = useMultiview(preset, master, screens)
  const { data: fixturesEnv } = useFixtures()
  const fixtures = fixturesEnv?.data ?? []
  const byId = useMemo(() => new Map(fixtures.map((f) => [f.fixtureId, f])), [fixtures])

  const [tiles, setTiles] = useState<Tile[]>([])
  const [dragIdx, setDragIdx] = useState<number | null>(null)

  // Seed local tile state from the server layout (entitlements live server-side).
  useEffect(() => {
    if (!layoutEnv?.data) return
    setTiles(
      layoutEnv.data.tiles.map((t) => ({
        fixtureId: t.fixtureId,
        pinned: t.pinned,
        muted: t.muted,
        streamEntitled: t.streamEntitled,
      })),
    )
  }, [layoutEnv])

  // Keep the URL's screens list in sync with the working order.
  const syncScreens = useCallback(
    (next: Tile[]) => {
      onScreens(next.map((t) => t.fixtureId))
    },
    [onScreens],
  )

  const unusedPool = useMemo(
    () => fixtures.filter((f) => !tiles.some((t) => t.fixtureId === f.fixtureId)).map((f) => f.fixtureId),
    [fixtures, tiles],
  )

  const swap = (a: number, b: number) => {
    if (a === b) return
    const next = [...tiles]
    ;[next[a], next[b]] = [next[b], next[a]]
    setTiles(next)
    syncScreens(next)
  }

  const promote = (fixtureId: string) => {
    play("open")
    onMaster(fixtureId)
  }

  const removeTile = (idx: number) => {
    play("soft")
    const next = [...tiles]
    const backfill = unusedPool[0]
    if (backfill) next[idx] = { fixtureId: backfill, pinned: false, muted: true, streamEntitled: next[idx].streamEntitled }
    else next.splice(idx, 1)
    setTiles(next)
    syncScreens(next)
  }

  const soloAudio = (idx: number) => {
    play("toggle")
    setTiles((prev) => prev.map((t, i) => ({ ...t, muted: i !== idx })))
  }

  const togglePin = (idx: number) => {
    play("toggle")
    setTiles((prev) => prev.map((t, i) => (i === idx ? { ...t, pinned: !t.pinned } : t)))
  }

  const masterFixture = master ? byId.get(master) : undefined
  const stripTiles = master ? tiles.filter((t) => t.fixtureId !== master) : tiles

  return (
    <div className="flex flex-col gap-3">
      {/* Master + strip mode */}
      {masterFixture ? (
        <>
          <div className="relative">
            <Glass strong className="overflow-hidden p-4">
              <div className="mb-3 flex items-center gap-2">
                <Star className="h-4 w-4 text-primary" fill="currentColor" />
                <Label>Master</Label>
                <DataStateBadge state={masterFixture.dataState} className="ml-1" />
                <button
                  onClick={() => {
                    play("soft")
                    onMaster(null)
                  }}
                  className="ml-auto rounded-md border border-border px-2 py-1 text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
                >
                  Back to grid
                </button>
              </div>
              <MasterTile
                fixture={masterFixture}
                onTactical={() => onTactical(masterFixture.fixtureId)}
                onEvidence={() => onEvidence(masterFixture.fixtureId)}
                onWatch={() => onWatch(masterFixture.fixtureId)}
              />
            </Glass>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {stripTiles.map((t) => {
              const f = byId.get(t.fixtureId)
              if (!f) return null
              return (
                <button
                  key={t.fixtureId}
                  onMouseEnter={() => play("hover")}
                  onDoubleClick={() => promote(t.fixtureId)}
                  onClick={() => promote(t.fixtureId)}
                  className="w-40 shrink-0 text-left"
                  title="Click to promote to master"
                >
                  <MiniTile fixture={f} tile={t} compact />
                </button>
              )
            })}
          </div>
        </>
      ) : (
        /* Full grid mode */
        <div className={cn("grid gap-2", COLS[preset])}>
          {tiles.map((t, idx) => {
            const f = byId.get(t.fixtureId)
            if (!f) {
              return (
                <div
                  key={idx}
                  className="flex min-h-24 items-center justify-center rounded-xl border border-dashed border-border text-[10px] uppercase tracking-wider text-muted-foreground"
                >
                  Empty slot
                </div>
              )
            }
            return (
              <div
                key={t.fixtureId}
                draggable
                onDragStart={() => {
                  setDragIdx(idx)
                  play("soft")
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx !== null) swap(dragIdx, idx)
                  setDragIdx(null)
                }}
                onDoubleClick={() => promote(t.fixtureId)}
                className={cn(
                  "group relative cursor-grab active:cursor-grabbing transition-opacity",
                  dragIdx === idx && "opacity-40",
                )}
              >
                <MiniTile
                  fixture={f}
                  tile={t}
                  slot={idx + 1}
                  onMaster={() => promote(t.fixtureId)}
                  onTactical={() => onTactical(t.fixtureId)}
                  onEvidence={() => onEvidence(t.fixtureId)}
                  onWatch={() => onWatch(t.fixtureId)}
                  onPin={() => togglePin(idx)}
                  onMute={() => soloAudio(idx)}
                  onRemove={() => removeTile(idx)}
                />
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Tiles                                                               */
/* ------------------------------------------------------------------ */

function MomentumBar({ m }: { m: number }) {
  const pct = ((m + 1) / 2) * 100
  return (
    <div className="relative h-1 w-full overflow-hidden rounded-full bg-input">
      <span className="absolute inset-y-0 left-1/2 w-px bg-border" />
      <motion.span
        className="absolute inset-y-0 rounded-full bg-primary"
        style={{ boxShadow: "0 0 8px var(--neon)" }}
        initial={false}
        animate={{
          left: m >= 0 ? "50%" : `${pct}%`,
          right: m >= 0 ? `${100 - pct}%` : "50%",
        }}
        transition={{ type: "spring", stiffness: 120, damping: 20 }}
      />
    </div>
  )
}

function MiniTile({
  fixture,
  tile,
  slot,
  compact,
  onMaster,
  onTactical,
  onEvidence,
  onWatch,
  onPin,
  onMute,
  onRemove,
}: {
  fixture: Fixture
  tile: Tile
  slot?: number
  compact?: boolean
  onMaster?: () => void
  onTactical?: () => void
  onEvidence?: () => void
  onWatch?: () => void
  onPin?: () => void
  onMute?: () => void
  onRemove?: () => void
}) {
  const isLive = fixture.state === "live"
  return (
    <div
      className={cn(
        "relative flex h-full flex-col justify-between overflow-hidden rounded-xl border p-2.5 backdrop-blur-md transition-colors",
        tile.pinned ? "border-primary/50" : "border-border hover:border-primary/30",
        "bg-card/60",
      )}
    >
      {/* top row */}
      <div className="flex items-center gap-1.5">
        {slot != null && <Mono className="text-[9px] text-muted-foreground">{String(slot).padStart(2, "0")}</Mono>}
        {isLive ? <LiveDot /> : <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/40" />}
        <span className="truncate text-[9px] uppercase tracking-wider text-muted-foreground">{fixture.competition}</span>
        {tile.pinned && <Pin className="ml-auto h-3 w-3 text-primary" />}
        {!tile.muted && <Volume2 className="ml-auto h-3 w-3 text-primary" />}
      </div>

      {/* scoreline */}
      <div className="my-1.5 flex items-center justify-between">
        <span className="truncate text-xs font-semibold tracking-tight">{fixture.home.short}</span>
        <Mono className={cn("px-1.5 text-sm font-bold", compact && "text-xs")}>
          {fixture.scoreProjection.home}-{fixture.scoreProjection.away}
        </Mono>
        <span className="truncate text-xs font-semibold tracking-tight text-muted-foreground">{fixture.away.short}</span>
      </div>

      <MomentumBar m={fixture.signals.momentum} />

      <div className="mt-1.5 flex items-center justify-between">
        <span className="text-[8px] uppercase tracking-wider text-muted-foreground">
          {isLive ? `${fixture.clock}'` : fixture.state.toUpperCase()}
        </span>
        <span
          className={cn(
            "rounded border px-1 py-px text-[7px] font-semibold uppercase tracking-wider",
            tile.streamEntitled ? "border-primary/40 text-primary" : "border-border text-muted-foreground",
          )}
          title={tile.streamEntitled ? "Entitled to a live video stream (video feed planned)" : "Intelligence-only tile"}
        >
          {tile.streamEntitled ? "video" : "intel"}
        </span>
      </div>

      {/* hover action bar */}
      {!compact && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-gradient-to-t from-background/95 to-transparent p-1.5 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100">
          <TileAction icon={Radio} label="Watch Live" onClick={onWatch} />
          <TileAction icon={Star} label="Master" onClick={onMaster} />
          <TileAction icon={Crosshair} label="Tactical" onClick={onTactical} />
          <TileAction icon={GitBranch} label="Evidence" onClick={onEvidence} />
          <TileAction icon={tile.pinned ? PinOff : Pin} label="Pin" onClick={onPin} />
          <TileAction icon={tile.muted ? VolumeX : Volume2} label="Solo audio" onClick={onMute} />
          <TileAction icon={X} label="Remove" onClick={onRemove} />
        </div>
      )}
    </div>
  )
}

function TileAction({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof Star
  label: string
  onClick?: () => void
}) {
  const { play } = useSound()
  if (!onClick) return null
  return (
    <button
      title={label}
      aria-label={label}
      onMouseEnter={() => play("hover")}
      onClick={(e) => {
        e.stopPropagation()
        play("soft")
        onClick()
      }}
      className="flex h-6 w-6 items-center justify-center rounded-md border border-border bg-card/80 text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
    >
      <Icon className="h-3 w-3" />
    </button>
  )
}

function MasterTile({
  fixture,
  onTactical,
  onEvidence,
  onWatch,
}: {
  fixture: Fixture
  onTactical: () => void
  onEvidence: () => void
  onWatch: () => void
}) {
  const { play } = useSound()
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-center">
      <div className="flex flex-1 items-center justify-between gap-4">
        <div className="text-right">
          <div className="text-lg font-semibold tracking-tight">{fixture.home.name}</div>
          <Mono className="text-[10px] text-muted-foreground">{fixture.home.short}</Mono>
        </div>
        <div className="rounded-xl bg-input/50 px-4 py-2">
          <Mono className="text-3xl font-bold">
            {fixture.scoreProjection.home}-{fixture.scoreProjection.away}
          </Mono>
        </div>
        <div>
          <div className="text-lg font-semibold tracking-tight text-muted-foreground">{fixture.away.name}</div>
          <Mono className="text-[10px] text-muted-foreground">{fixture.away.short}</Mono>
        </div>
      </div>
      <div className="flex items-center gap-2 md:flex-col">
        <button
          onMouseEnter={() => play("hover")}
          onClick={() => {
            play("open")
            onWatch()
          }}
          className="flex items-center gap-1.5 rounded-lg border border-primary bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary neon-halo"
        >
          <Radio className="h-3.5 w-3.5" /> Watch Live
        </button>
        <button
          onMouseEnter={() => play("hover")}
          onClick={() => {
            play("open")
            onTactical()
          }}
          className="flex items-center gap-1.5 rounded-lg border border-primary/40 px-3 py-1.5 text-xs font-medium text-primary neon-halo"
        >
          <Crosshair className="h-3.5 w-3.5" /> Tactical
        </button>
        <button
          onMouseEnter={() => play("hover")}
          onClick={() => {
            play("open")
            onEvidence()
          }}
          className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <GitBranch className="h-3.5 w-3.5" /> Evidence
        </button>
      </div>
    </div>
  )
}

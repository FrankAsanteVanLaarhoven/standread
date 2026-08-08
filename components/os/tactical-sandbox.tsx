"use client"

import { cn } from "@/lib/utils"
import { motion } from "framer-motion"
import {
  ArrowUpRight,
  Box,
  Copy,
  Eraser,
  GitCompareArrows,
  MousePointer2,
  Pause,
  Pen,
  Play,
  Plus,
  Radio,
  Redo2,
  RotateCcw,
  Square,
  Undo2,
  Video,
} from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { FORMATION_TEMPLATES, TRACKING_STATE_META, type TacticalScene } from "@/lib/contracts"
import { useFixture, useScene } from "@/lib/client/api"
import type { FrameSource, RecFrame } from "@/lib/tactical/recorder"
import dynamic from "next/dynamic"
import { useViewer } from "@/components/auth/tier-context"
import { UpgradeGate } from "@/components/auth/upgrade-gate"
import { useSound } from "./sound-engine"
import { PitchRecorderPanel } from "./tactical-3d/pitch-recorder"
import { DataStateBadge, Glass, Label, Mono } from "./ui"

// Three.js is client-only; load the 3D stadium lazily so it never runs on the
// server and doesn't bloat the initial bundle when the analyst stays in 2D.
const Tactical3DView = dynamic(() => import("./tactical-3d/tactical-3d-view").then((m) => m.Tactical3DView), {
  ssr: false,
  loading: () => (
    <div className="flex aspect-[3/2] w-full items-center justify-center rounded-xl border border-border bg-input/20 text-xs text-muted-foreground">
      Loading 3D stadium…
    </div>
  ),
})

type Vec = { x: number; y: number }
type Work = { players: Record<string, Vec>; ball: Vec }
type Drawing =
  | { id: string; type: "arrow"; from: Vec; to: Vec }
  | { id: string; type: "path"; points: Vec[] }
type Tool = "select" | "arrow" | "freehand" | "ball" | "erase"

const TOOLS: { id: Tool; label: string; icon: typeof MousePointer2 }[] = [
  { id: "select", label: "Select / Move player", icon: MousePointer2 },
  { id: "ball", label: "Move ball", icon: Radio },
  { id: "arrow", label: "Arrow / pass path", icon: ArrowUpRight },
  { id: "freehand", label: "Freehand run path", icon: Pen },
  { id: "erase", label: "Erase drawings", icon: Eraser },
]

function snapshot(scene: TacticalScene): Work {
  return {
    players: Object.fromEntries(scene.players.map((p) => [p.playerId, { x: p.x, y: p.y }])),
    ball: { x: scene.ball.x, y: scene.ball.y },
  }
}

function relCoords(e: PointerEvent | React.PointerEvent, el: HTMLElement): Vec {
  const r = el.getBoundingClientRect()
  return {
    x: Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)),
    y: Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100)),
  }
}

export function TacticalSandbox({ fixtureId }: { fixtureId: string | null }) {
  const { play } = useSound()
  const { can } = useViewer()
  // Free tier is view-only: editing the board requires the "tactical.edit"
  // capability (Pro & Enterprise). Everyone can still watch & explore.
  const canEdit = can("tactical.edit")
  const { data: sceneEnv } = useScene(fixtureId)
  const scene = sceneEnv?.data
  // Real fixture context (team names + scoreline + clock) for the 3D scoreboard.
  const { data: fixtureEnv } = useFixture(fixtureId)
  const fixture = fixtureEnv?.data

  const pitchRef = useRef<HTMLDivElement>(null)
  const [mode, setMode] = useState<"tracking" | "sandbox">("tracking")
  const [work, setWork] = useState<Work | null>(null) // null = not cloned (view observed only)
  const [tool, setTool] = useState<Tool>("select")
  const [compare, setCompare] = useState(false)
  const [drawings, setDrawings] = useState<Drawing[]>([])
  const [draft, setDraft] = useState<Drawing | null>(null)
  const [keyframes, setKeyframes] = useState<Work[]>([])
  const [playing, setPlaying] = useState(false)
  const [formationTeam, setFormationTeam] = useState<"home" | "away">("home")
  const [view, setView] = useState<"2d" | "3d">("2d")
  // Once the 3D view has mounted we keep it alive (hidden) so re-opening it is
  // instant — no WebGL re-initialization on every 2D/3D toggle.
  const [mounted3D, setMounted3D] = useState(false)
  const [recorderOpen, setRecorderOpen] = useState(false)
  const [replaying, setReplaying] = useState(false) // true while a recording drives the board

  // history
  const histRef = useRef<Work[]>([])
  const redoRef = useRef<Work[]>([])
  const dragRef = useRef<{ kind: "player"; id: string } | { kind: "ball" } | null>(null)
  // Throttles history snapshots during continuous 3D drags/keyboard nudges.
  const last3dEditRef = useRef(0)

  const observed = scene ? snapshot(scene) : null
  const display = mode === "sandbox" && work ? work : observed

  const pushHistory = useCallback((w: Work) => {
    histRef.current.push(JSON.parse(JSON.stringify(w)))
    if (histRef.current.length > 40) histRef.current.shift()
    redoRef.current = []
  }, [])

  const enterSandbox = useCallback(() => {
    if (!scene || !canEdit) return
    play("open")
    setWork(snapshot(scene))
    setMode("sandbox")
  }, [scene, play, canEdit])

  const cloneShape = useCallback(() => {
    if (!scene || !canEdit) return
    play("click")
    const w = snapshot(scene)
    pushHistory(w)
    setWork(w)
    setMode("sandbox")
  }, [scene, play, pushHistory, canEdit])

  const applyFormation = useCallback(
    (formationId: string) => {
      if (!scene || !canEdit) return
      play("toggle")
      const base = work ?? snapshot(scene)
      pushHistory(base)
      const tpl = FORMATION_TEMPLATES.find((f) => f.id === formationId) ?? FORMATION_TEMPLATES[0]
      const teamPlayers = scene.players.filter((p) => p.team === formationTeam)
      const next: Work = { players: { ...base.players }, ball: { ...base.ball } }
      teamPlayers.forEach((p, i) => {
        const slot = tpl.slots[i % tpl.slots.length]
        const x = formationTeam === "home" ? slot.x : 100 - slot.x
        const y = formationTeam === "home" ? slot.y : 100 - slot.y
        next.players[p.playerId] = { x, y }
      })
      setWork(next)
      setMode("sandbox")
    },
    [scene, work, formationTeam, play, pushHistory, canEdit],
  )

  const undo = useCallback(() => {
    if (!histRef.current.length || !work) return
    play("soft")
    redoRef.current.push(JSON.parse(JSON.stringify(work)))
    const prev = histRef.current.pop()!
    setWork(prev)
  }, [work, play])

  const redo = useCallback(() => {
    if (!redoRef.current.length) return
    play("soft")
    const next = redoRef.current.pop()!
    if (work) histRef.current.push(JSON.parse(JSON.stringify(work)))
    setWork(next)
  }, [work, play])

  const reset = useCallback(() => {
    if (!scene) return
    play("soft")
    setWork(null)
    setMode("tracking")
    setDrawings([])
    setKeyframes([])
    setCompare(false)
    histRef.current = []
    redoRef.current = []
  }, [scene, play])

  const captureKeyframe = useCallback(() => {
    if (!work) return
    play("success")
    setKeyframes((k) => [...k, JSON.parse(JSON.stringify(work))])
  }, [work, play])

  /* -------- 3D edit handlers (auto-enter sandbox, throttled history) -------- */
  const beginOrThrottleHistory = useCallback(
    (base: Work) => {
      const now = Date.now()
      if (now - last3dEditRef.current > 350) pushHistory(base)
      last3dEditRef.current = now
    },
    [pushHistory],
  )
  const move3dPlayer = useCallback(
    (id: string, x: number, y: number) => {
      if (!scene || !canEdit) return
      setMode("sandbox")
      setWork((prev) => {
        const base = prev ?? snapshot(scene)
        beginOrThrottleHistory(base)
        return { players: { ...base.players, [id]: { x, y } }, ball: { ...base.ball } }
      })
    },
    [scene, beginOrThrottleHistory, canEdit],
  )
  const move3dBall = useCallback(
    (x: number, y: number) => {
      if (!scene || !canEdit) return
      setMode("sandbox")
      setWork((prev) => {
        const base = prev ?? snapshot(scene)
        beginOrThrottleHistory(base)
        return { players: { ...base.players }, ball: { x, y } }
      })
    },
    [scene, beginOrThrottleHistory, canEdit],
  )

  /* -------- pitch recorder: sample live state & replay it back -------- */
  const frameSource: FrameSource = useCallback(
    () => ({
      players: display ? { ...display.players } : {},
      ball: display ? { ...display.ball } : { x: 50, y: 50 },
      drawings: JSON.parse(JSON.stringify(drawings)),
      view,
    }),
    [display, drawings, view],
  )
  const applyRecordedFrame = useCallback((f: RecFrame) => {
    setMode("sandbox")
    setView(f.view)
    setWork({ players: f.players as Record<string, Vec>, ball: f.ball as Vec })
    setDrawings(f.drawings as Drawing[])
  }, [])

  /* -------- pointer handlers for token dragging -------- */
  const onTokenDown = (e: React.PointerEvent, id: string) => {
    if (replaying || !canEdit) return
    if (tool !== "select" || mode !== "sandbox" || !work) return
    e.stopPropagation()
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    pushHistory(work)
    dragRef.current = { kind: "player", id }
  }
  const onBallDown = (e: React.PointerEvent) => {
    if (replaying || !canEdit) return
    if (tool !== "ball" || mode !== "sandbox" || !work) return
    e.stopPropagation()
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    pushHistory(work)
    dragRef.current = { kind: "ball" }
  }

  /* -------- pointer handlers on the pitch (drag + drawing) -------- */
  const onPitchDown = (e: React.PointerEvent) => {
    if (replaying || !canEdit) return
    if (!pitchRef.current) return
    if (tool === "arrow" || tool === "freehand") {
      const p = relCoords(e, pitchRef.current)
      const id = `d-${Date.now()}`
      setDraft(tool === "arrow" ? { id, type: "arrow", from: p, to: p } : { id, type: "path", points: [p] })
    }
  }
  const onPitchMove = (e: React.PointerEvent) => {
    if (!pitchRef.current) return
    const p = relCoords(e, pitchRef.current)
    // dragging a token
    if (dragRef.current && work) {
      if (dragRef.current.kind === "ball") {
        setWork({ ...work, ball: p })
      } else {
        const id = dragRef.current.id
        setWork({ ...work, players: { ...work.players, [id]: p } })
      }
      return
    }
    // drawing
    if (draft) {
      if (draft.type === "arrow") setDraft({ ...draft, to: p })
      else setDraft({ ...draft, points: [...draft.points, p] })
    }
  }
  const onPitchUp = () => {
    if (dragRef.current) {
      play("soft")
      dragRef.current = null
    }
    if (draft) {
      setDrawings((d) => [...d, draft])
      setDraft(null)
      play("soft")
    }
  }

  /* -------- 3D: warm the chunk on idle so first open is instant -------- */
  useEffect(() => {
    const warm = () => {
      void import("./tactical-3d/tactical-3d-view")
    }
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number }
    const id = w.requestIdleCallback ? w.requestIdleCallback(warm) : window.setTimeout(warm, 200)
    return () => {
      const cancel = (window as Window & { cancelIdleCallback?: (h: number) => void }).cancelIdleCallback
      if (cancel) cancel(id)
      else clearTimeout(id)
    }
  }, [])

  /* -------- keep the 3D scene alive once shown (instant re-toggle) -------- */
  useEffect(() => {
    if (view === "3d") setMounted3D(true)
  }, [view])

  /* -------- scenario playback: interpolate through keyframes -------- */
  useEffect(() => {
    if (!playing || keyframes.length < 2) return
    let raf = 0
    const start = performance.now()
    const segMs = 1400
    const total = segMs * (keyframes.length - 1)
    const tick = (t: number) => {
      const elapsed = (t - start) % total
      const seg = Math.floor(elapsed / segMs)
      const f = (elapsed - seg * segMs) / segMs
      const a = keyframes[seg]
      const b = keyframes[seg + 1] ?? keyframes[seg]
      const lerp = (u: Vec, v: Vec): Vec => ({ x: u.x + (v.x - u.x) * f, y: u.y + (v.y - u.y) * f })
      const players: Record<string, Vec> = {}
      for (const id of Object.keys(a.players)) players[id] = lerp(a.players[id], b.players[id] ?? a.players[id])
      setWork({ players, ball: lerp(a.ball, b.ball) })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, keyframes])

  if (!scene || !display || !observed) {
    return (
      <Glass strong className="flex h-96 items-center justify-center p-4 text-xs text-muted-foreground">
        Loading tactical scene…
      </Glass>
    )
  }

  const tsMeta = TRACKING_STATE_META[scene.trackingState]
  const editable = mode === "sandbox" && !!work && canEdit

  return (
    <Glass strong className="p-4">
      {!canEdit && <UpgradeGate feature="Editing the tactical board" className="mb-3" />}
      {/* Header: mode + provenance */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Crosshair className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold tracking-tight">Tactical Board</h3>
        <div className="ml-1 flex items-center gap-1 rounded-lg bg-input/50 p-0.5">
          <ModeChip active={mode === "tracking"} onClick={() => { play("toggle"); setMode("tracking") }}>
            Real Tracking
          </ModeChip>
          <ModeChip active={mode === "sandbox"} onClick={editable ? () => { play("toggle"); setMode("sandbox") } : enterSandbox}>
            Sandbox
          </ModeChip>
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-input/50 p-0.5">
          <ModeChip active={view === "2d"} onClick={() => { play("toggle"); setView("2d") }}>
            <Square className="mr-1 inline h-3 w-3" />2D
          </ModeChip>
          <ModeChip active={view === "3d"} onClick={() => { play("toggle"); setView("3d") }}>
            <Box className="mr-1 inline h-3 w-3" />3D Stadium
          </ModeChip>
        </div>
        <span className="ml-auto flex items-center gap-2">
          <button
            onClick={() => { play("toggle"); setRecorderOpen((o) => !o) }}
            className={cn(
              "flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors",
              recorderOpen
                ? "border-primary/50 bg-primary/10 text-primary"
                : "border-border bg-input/40 text-muted-foreground hover:text-foreground",
            )}
            title="Record & replay this tactical discussion"
          >
            <Video className="h-3.5 w-3.5" /> Recorder
          </button>
          <DataStateBadge
            state={mode === "sandbox" ? "SYNTHETIC_DEMO" : scene.dataState}
            title={mode === "sandbox" ? "Analyst-authored hypothesis — not observed data" : tsMeta.note}
          />
          <Mono className="text-[10px] text-muted-foreground">{scene.asOf}</Mono>
        </span>
      </div>

      {/* Honesty banner */}
      <div
        className={cn(
          "mb-3 flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[11px]",
          mode === "sandbox"
            ? "border-warning/40 bg-warning/5 text-warning"
            : tsMeta.observed
              ? "border-primary/40 bg-primary/5 text-primary"
              : "border-border bg-input/20 text-muted-foreground",
        )}
      >
        {mode === "sandbox" ? (
          <>Analyst scenario — positions are a hypothesis, not observed tracking.</>
        ) : (
          <>
            {tsMeta.label}: {tsMeta.note}. No optical feed is connected, so this shape is a synthetic reconstruction.
          </>
        )}
      </div>

      {mounted3D && (
        <div className={cn(view !== "3d" && "hidden")}>
          <Tactical3DView
            fixtureId={scene.fixtureId}
            players={scene.players.map((p) => {
              const pos = display.players[p.playerId] ?? { x: p.x, y: p.y }
              return { playerId: p.playerId, x: pos.x, y: pos.y, team: p.team, number: p.shirtNumber, name: p.displayName }
            })}
            ball={display.ball}
            editable={editable && !replaying}
            active={view === "3d"}
            homeShort={fixture?.home.short ?? "HOME"}
            awayShort={fixture?.away.short ?? "AWAY"}
            score={fixture ? { home: fixture.scoreProjection.home, away: fixture.scoreProjection.away } : { home: 0, away: 0 }}
            clockLabel={fixture ? (fixture.state === "pre" ? "PRE" : `${fixture.clock}'`) : scene.asOf}
            onMovePlayer={move3dPlayer}
            onMoveBall={move3dBall}
          />
        </div>
      )}
      <div className={cn("grid grid-cols-1 gap-3 lg:grid-cols-[1fr_180px]", view === "3d" && "hidden")}>
        {/* PITCH */}
        <div
          ref={pitchRef}
          onPointerDown={onPitchDown}
          onPointerMove={onPitchMove}
          onPointerUp={onPitchUp}
          className="relative aspect-[3/2] w-full touch-none select-none overflow-hidden rounded-xl border border-border"
          style={{
            background:
              "radial-gradient(circle at 50% 50%, oklch(0.28 0.05 155 / 0.5), oklch(0.16 0.02 250 / 0.6)), oklch(0.14 0.02 250)",
            cursor: tool === "arrow" || tool === "freehand" ? "crosshair" : "default",
          }}
        >
          <PitchLines />

          {/* drawings + vectors overlay */}
          <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
            <defs>
              <marker id="ah" markerWidth="6" markerHeight="6" refX="4" refY="3" orient="auto">
                <path d="M0,0 L6,3 L0,6 Z" fill="var(--neon)" />
              </marker>
              <marker id="ahc" markerWidth="6" markerHeight="6" refX="4" refY="3" orient="auto">
                <path d="M0,0 L6,3 L0,6 Z" fill="oklch(0.75 0.14 55)" />
              </marker>
            </defs>

            {/* Compare Reality vectors: observed → proposed */}
            {compare &&
              editable &&
              scene.players.map((p) => {
                const w = work!.players[p.playerId]
                if (!w) return null
                const dx = w.x - p.x
                const dy = w.y - p.y
                if (Math.hypot(dx, dy) < 1.2) return null
                return (
                  <line
                    key={`v-${p.playerId}`}
                    x1={p.x}
                    y1={p.y}
                    x2={w.x}
                    y2={w.y}
                    stroke="oklch(0.75 0.14 55)"
                    strokeWidth={0.4}
                    strokeDasharray="1.5 1"
                    markerEnd="url(#ahc)"
                    vectorEffect="non-scaling-stroke"
                  />
                )
              })}

            {/* committed drawings */}
            {drawings.map((d) =>
              d.type === "arrow" ? (
                <line
                  key={d.id}
                  x1={d.from.x}
                  y1={d.from.y}
                  x2={d.to.x}
                  y2={d.to.y}
                  stroke="var(--neon)"
                  strokeWidth={0.5}
                  markerEnd="url(#ah)"
                  vectorEffect="non-scaling-stroke"
                />
              ) : (
                <polyline
                  key={d.id}
                  points={d.points.map((p) => `${p.x},${p.y}`).join(" ")}
                  fill="none"
                  stroke="var(--neon)"
                  strokeWidth={0.5}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              ),
            )}
            {/* draft drawing */}
            {draft &&
              (draft.type === "arrow" ? (
                <line
                  x1={draft.from.x}
                  y1={draft.from.y}
                  x2={draft.to.x}
                  y2={draft.to.y}
                  stroke="var(--neon)"
                  strokeWidth={0.5}
                  strokeDasharray="1 1"
                  markerEnd="url(#ah)"
                  vectorEffect="non-scaling-stroke"
                />
              ) : (
                <polyline
                  points={draft.points.map((p) => `${p.x},${p.y}`).join(" ")}
                  fill="none"
                  stroke="var(--neon)"
                  strokeWidth={0.5}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
          </svg>

          {/* observed ghosts (compare mode) */}
          {compare &&
            editable &&
            scene.players.map((p) => (
              <span
                key={`g-${p.playerId}`}
                className="absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-muted-foreground/60"
                style={{ left: `${p.x}%`, top: `${p.y}%`, width: 18, height: 18 }}
                title={`Observed ${p.displayName}`}
              />
            ))}

          {/* ball */}
          <button
            aria-label="Ball"
            onPointerDown={onBallDown}
            className="absolute z-30 -translate-x-1/2 -translate-y-1/2"
            style={{
              left: `${display.ball.x}%`,
              top: `${display.ball.y}%`,
              cursor: tool === "ball" && editable ? "grab" : "default",
              pointerEvents: tool === "arrow" || tool === "freehand" ? "none" : "auto",
            }}
          >
            <span className="block h-2.5 w-2.5 rounded-full bg-foreground ring-2 ring-background" style={{ boxShadow: "0 0 8px var(--foreground)" }} />
          </button>

          {/* player tokens */}
          {scene.players.map((p) => {
            const pos = display.players[p.playerId] ?? { x: p.x, y: p.y }
            const home = p.team === "home"
            return (
              <motion.button
                key={p.playerId}
                onPointerDown={(e) => onTokenDown(e, p.playerId)}
                initial={false}
                animate={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                transition={playing ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 40 }}
                className="absolute z-20 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
                style={{
                  cursor: tool === "select" && editable ? "grab" : "default",
                  pointerEvents: tool === "arrow" || tool === "freehand" ? "none" : "auto",
                }}
              >
                <span
                  className={cn(
                    "flex items-center justify-center rounded-full text-[9px] font-bold ring-2",
                    home
                      ? "bg-primary text-primary-foreground ring-primary/40"
                      : "bg-card text-foreground ring-border",
                  )}
                  style={{ width: 22, height: 22, boxShadow: home ? "0 0 10px var(--neon)" : undefined }}
                >
                  {p.shirtNumber}
                </span>
                <span className="mt-0.5 max-w-14 truncate text-[7px] font-medium text-foreground/80">{p.displayName}</span>
              </motion.button>
            )
          })}
        </div>

        {/* SIDE CONTROLS */}
        <div className="flex flex-col gap-3">
          {/* Primary actions */}
          <div className="flex flex-col gap-1.5">
            <ActionButton icon={Copy} label="Clone Current Shape" primary onClick={cloneShape} />
            <ActionButton
              icon={GitCompareArrows}
              label={compare ? "Hide Reality" : "Compare Reality"}
              active={compare}
              disabled={!editable}
              onClick={() => { play("toggle"); setCompare((c) => !c) }}
            />
          </div>

          {/* Toolbar */}
          <div>
            <Label>Tools</Label>
            <div className="mt-1.5 grid grid-cols-5 gap-1 lg:grid-cols-3">
              {TOOLS.map((t) => {
                const Icon = t.icon
                const on = tool === t.id
                return (
                  <button
                    key={t.id}
                    title={t.label}
                    aria-label={t.label}
                    onMouseEnter={() => play("hover")}
                    onClick={() => { play("soft"); t.id === "erase" ? (setDrawings([]), setTool("select")) : setTool(t.id) }}
                    disabled={!editable && t.id !== "select"}
                    className={cn(
                      "flex aspect-square items-center justify-center rounded-lg border transition-colors disabled:opacity-30",
                      on ? "border-primary/60 bg-primary/15 text-primary neon-halo" : "border-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                )
              })}
            </div>
          </div>

          {/* Formations */}
          <div>
            <div className="flex items-center justify-between">
              <Label>Formation</Label>
              <div className="flex items-center gap-0.5 rounded-md bg-input/50 p-0.5">
                {(["home", "away"] as const).map((tm) => (
                  <button
                    key={tm}
                    onClick={() => { play("soft"); setFormationTeam(tm) }}
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase",
                      formationTeam === tm ? "bg-primary text-primary-foreground" : "text-muted-foreground",
                    )}
                  >
                    {tm === "home" ? scene.homeFormation && "Home" : "Away"}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-1">
              {FORMATION_TEMPLATES.map((f) => (
                <button
                  key={f.id}
                  onMouseEnter={() => play("hover")}
                  onClick={() => applyFormation(f.id)}
                  className="rounded-lg border border-border px-2 py-1 text-[10px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  {f.name}
                </button>
              ))}
            </div>
          </div>

          {/* Scenario */}
          <div>
            <div className="flex items-center justify-between">
              <Label>Scenario</Label>
              <Mono className="text-[9px] text-muted-foreground">{keyframes.length} keyframes</Mono>
            </div>
            <div className="mt-1.5 flex items-center gap-1">
              <ActionButton icon={Plus} label="Keyframe" small disabled={!editable} onClick={captureKeyframe} />
              <ActionButton
                icon={playing ? Pause : Play}
                label={playing ? "Pause" : "Play"}
                small
                disabled={keyframes.length < 2}
                active={playing}
                onClick={() => { play("toggle"); setPlaying((p) => !p) }}
              />
            </div>
          </div>

          {/* History */}
          <div className="mt-auto flex items-center gap-1">
            <ActionButton icon={Undo2} label="Undo" small disabled={!histRef.current.length} onClick={undo} />
            <ActionButton icon={Redo2} label="Redo" small disabled={!redoRef.current.length} onClick={redo} />
            <ActionButton icon={RotateCcw} label="Reset" small onClick={reset} />
          </div>
        </div>
      </div>

      <PitchRecorderPanel
        open={recorderOpen}
        onClose={() => { play("soft"); setRecorderOpen(false) }}
        source={frameSource}
        fixtureId={scene.fixtureId}
        home={fixture?.home.short ?? "HOME"}
        away={fixture?.away.short ?? "AWAY"}
        score={fixture ? { home: fixture.scoreProjection.home, away: fixture.scoreProjection.away } : undefined}
        annotations={drawings.length}
        onApplyFrame={applyRecordedFrame}
        onPlaybackActiveChange={setReplaying}
      />
    </Glass>
  )
}

/* ------------------------------------------------------------------ */
/* Bits                                                               */
/* ------------------------------------------------------------------ */

function Crosshair({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="9" />
      <line x1="12" y1="2" x2="12" y2="6" />
      <line x1="12" y1="18" x2="12" y2="22" />
      <line x1="2" y1="12" x2="6" y2="12" />
      <line x1="18" y1="12" x2="22" y2="12" />
    </svg>
  )
}

function PitchLines() {
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
      <g stroke="oklch(0.85 0.12 155 / 0.28)" strokeWidth={0.3} fill="none" vectorEffect="non-scaling-stroke">
        <rect x={2} y={3} width={96} height={94} rx={1} />
        <line x1={50} y1={3} x2={50} y2={97} />
        <circle cx={50} cy={50} r={9} />
        <circle cx={50} cy={50} r={0.6} fill="oklch(0.85 0.12 155 / 0.4)" />
        {/* boxes */}
        <rect x={2} y={28} width={14} height={44} />
        <rect x={2} y={39} width={6} height={22} />
        <rect x={84} y={28} width={14} height={44} />
        <rect x={92} y={39} width={6} height={22} />
      </g>
    </svg>
  )
}

function ModeChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "rounded-md px-2 py-1 text-[10px] font-semibold uppercase tracking-wider transition-colors",
        active ? "bg-primary text-primary-foreground neon-halo" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  )
}

function ActionButton({
  icon: Icon,
  label,
  onClick,
  primary,
  active,
  disabled,
  small,
}: {
  icon: typeof Copy
  label: string
  onClick?: () => void
  primary?: boolean
  active?: boolean
  disabled?: boolean
  small?: boolean
}) {
  const { play } = useSound()
  return (
    <button
      onMouseEnter={() => !disabled && play("hover")}
      onClick={onClick}
      disabled={disabled}
      title={label}
      className={cn(
        "flex items-center justify-center gap-1.5 rounded-lg border font-medium transition-colors disabled:opacity-30",
        small ? "flex-1 px-2 py-1.5 text-[10px]" : "px-3 py-2 text-xs",
        primary
          ? "border-primary/50 bg-primary/15 text-primary neon-halo"
          : active
            ? "border-primary/60 bg-primary/10 text-primary"
            : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
      )}
    >
      <Icon className={small ? "h-3.5 w-3.5" : "h-4 w-4"} />
      {!small && <span>{label}</span>}
    </button>
  )
}

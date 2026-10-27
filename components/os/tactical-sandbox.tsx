"use client"

import { cn } from "@/lib/utils"
import {
  ArrowUpRight,
  Box,
  Circle,
  Copy,
  Eraser,
  GitCompareArrows,
  Minus,
  MousePointer2,
  Pause,
  Pen,
  Play,
  Plus,
  Radio,
  Redo2,
  RotateCcw,
  Square,
  Trash2,
  Undo2,
  Video,
} from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { FORMATION_TEMPLATES, TRACKING_STATE_META, type TacticalScene } from "@/lib/contracts"
import { playbackSegment } from "@/lib/tactical/playback"
import { portraitSrc } from "@/lib/tactical/portrait"
import { useFixture, useFixtures, useScene } from "@/lib/client/api"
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
  | { id: string; type: "arrow" | "dashed" | "line"; from: Vec; to: Vec }
  | { id: string; type: "zone"; at: Vec; rx: number; ry: number }
  | { id: string; type: "path"; points: Vec[] }
type Tool = "select" | "arrow" | "dashed" | "line" | "zone" | "freehand" | "ball" | "rub" | "erase"

const TOOLS: { id: Tool; label: string; icon: typeof MousePointer2 }[] = [
  { id: "select", label: "Move", icon: MousePointer2 },
  { id: "ball", label: "Ball", icon: Radio },
  { id: "arrow", label: "Arrow", icon: ArrowUpRight },
  { id: "dashed", label: "Dash", icon: ArrowUpRight },
  { id: "line", label: "Line", icon: Minus },
  { id: "zone", label: "Zone", icon: Circle },
  { id: "freehand", label: "Draw", icon: Pen },
  { id: "rub", label: "Erase", icon: Eraser },
  { id: "erase", label: "Clear", icon: Trash2 },
]

function drawingDistance(drawing: Drawing, point: Vec): number {
  if (drawing.type === "zone") {
    const rx = Math.max(drawing.rx, 0.4)
    const ry = Math.max(drawing.ry, 0.4)
    const norm = Math.hypot((point.x - drawing.at.x) / rx, (point.y - drawing.at.y) / ry)
    if (norm <= 1) return 0
    return (norm - 1) * Math.min(rx, ry)
  }
  if (drawing.type === "path") {
    return drawing.points.reduce((best, spot) => Math.min(best, Math.hypot(spot.x - point.x, spot.y - point.y)), Number.POSITIVE_INFINITY)
  }
  const dx = drawing.to.x - drawing.from.x
  const dy = drawing.to.y - drawing.from.y
  const len = dx * dx + dy * dy
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - drawing.from.x) * dx + (point.y - drawing.from.y) * dy) / len))
  return Math.hypot(drawing.from.x + t * dx - point.x, drawing.from.y + t * dy - point.y)
}

function drawingTool(tool: Tool): boolean {
  return tool === "arrow" || tool === "dashed" || tool === "line" || tool === "zone" || tool === "freehand"
}

/** Keep a piece on the pitch, including both boxes and both touchlines. */
function clampPiece(point: Vec): Vec {
  return {
    x: Math.max(2, Math.min(98, point.x)),
    y: Math.max(3, Math.min(97, point.y)),
  }
}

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

export function TacticalSandbox({
  fixtureId,
  onFixture,
}: {
  fixtureId: string | null
  onFixture?: (fixtureId: string) => void
}) {
  const { play } = useSound()
  const { can } = useViewer()
  // Supporter is view-only. Editing, the 3D stadium, and the recorder are
  // separate Professional capabilities. A partial grant still opens the one it has.
  const canEdit = can("tactical.edit")
  const can3d = can("tactical.3d")
  const canRecord = can("recorder")
  const { data: sceneEnv } = useScene(fixtureId)
  const scene = sceneEnv?.data
  // Real fixture context (team names + scoreline + clock) for the 3D scoreboard.
  const { data: fixtureEnv } = useFixture(fixtureId)
  const { data: fixturesEnv } = useFixtures()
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
  const workRef = useRef<Work | null>(null)
  const [dragging, setDragging] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [presenting, setPresenting] = useState(false)
  const [histTick, setHistTick] = useState(0)
  // Throttles history snapshots during continuous 3D drags/keyboard nudges.
  const last3dEditRef = useRef(0)

  useEffect(() => {
    workRef.current = work
  }, [work])

  const pieceKey = scene ? `${scene.fixtureId}:${scene.source}:${scene.players.map((player) => player.playerId).join("|")}` : ""
  useEffect(() => {
    if (!pieceKey) return
    setWork(null)
    workRef.current = null
    setMode("tracking")
    setSelectedId(null)
    setPresenting(false)
    histRef.current = []
    redoRef.current = []
    setHistTick((tick) => tick + 1)
  }, [pieceKey])

  const observed = scene ? snapshot(scene) : null
  const display = mode === "sandbox" && work ? work : observed

  const pushHistory = useCallback((w: Work) => {
    histRef.current.push(JSON.parse(JSON.stringify(w)))
    if (histRef.current.length > 40) histRef.current.shift()
    redoRef.current = []
    setHistTick((tick) => tick + 1)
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
    setHistTick((tick) => tick + 1)
  }, [work, play])

  const redo = useCallback(() => {
    if (!redoRef.current.length) return
    play("soft")
    const next = redoRef.current.pop()!
    if (work) histRef.current.push(JSON.parse(JSON.stringify(work)))
    setWork(next)
    setHistTick((tick) => tick + 1)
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
    setHistTick((tick) => tick + 1)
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

  const armBoard = useCallback(() => {
    if (!scene || !canEdit) return null
    const current = workRef.current ?? snapshot(scene)
    if (mode !== "sandbox" || !workRef.current) {
      pushHistory(current)
      workRef.current = current
      setWork(current)
      setMode("sandbox")
    }
    return workRef.current
  }, [scene, canEdit, mode, pushHistory])

  const chooseTool = useCallback(
    (id: Tool) => {
      if (!canEdit) return
      play("soft")
      if (id === "erase") {
        armBoard()
        setDrawings([])
        setDraft(null)
        setTool("select")
        return
      }
      if (id === "rub") {
        setTool("rub")
        return
      }
      if (id !== "select") armBoard()
      setTool(id)
    },
    [canEdit, play, armBoard],
  )

  const movePiece = useCallback(
    (kind: "player" | "ball", id: string | null, point: Vec) => {
      const current = workRef.current
      if (!current) return
      const next =
        kind === "ball"
          ? { ...current, ball: point }
          : { ...current, players: { ...current.players, [id!]: point } }
      workRef.current = next
      setWork(next)
    },
    [],
  )

  const onTokenDown = (e: React.PointerEvent, id: string) => {
    if (replaying || !canEdit || drawingTool(tool)) return
    if (tool !== "select") return
    e.preventDefault()
    e.stopPropagation()
    setSelectedId(id)
    const fresh = mode !== "sandbox" || !workRef.current
    if (!armBoard()) return
    if (!fresh) pushHistory(workRef.current!)
    dragRef.current = { kind: "player", id }
    setDragging(true)
  }
  const onBallDown = (e: React.PointerEvent) => {
    if (replaying || !canEdit || drawingTool(tool)) return
    if (tool !== "select" && tool !== "ball") return
    e.preventDefault()
    e.stopPropagation()
    const fresh = mode !== "sandbox" || !workRef.current
    if (!armBoard()) return
    if (!fresh) pushHistory(workRef.current!)
    dragRef.current = { kind: "ball" }
    setDragging(true)
  }

  /* -------- pointer handlers on the pitch (drawing) -------- */
  const onPitchDown = (e: React.PointerEvent) => {
    if (replaying || !canEdit || !pitchRef.current) return
    if (tool === "rub") {
      const point = relCoords(e, pitchRef.current)
      let closest: { id: string; distance: number } | null = null
      for (const drawing of drawings) {
        const distance = drawingDistance(drawing, point)
        if (distance <= 6 && (!closest || distance < closest.distance)) closest = { id: drawing.id, distance }
      }
      if (!closest) return
      const removeId = closest.id
      setDrawings((items) => items.filter((item) => item.id !== removeId))
      play("soft")
      return
    }
    if (!drawingTool(tool)) return
    armBoard()
    const p = relCoords(e, pitchRef.current)
    const id = `d-${Date.now()}`
    if (tool === "freehand") setDraft({ id, type: "path", points: [p] })
    else if (tool === "zone") setDraft({ id, type: "zone", at: p, rx: 0.4, ry: 0.4 })
    else if (tool === "arrow" || tool === "dashed" || tool === "line") setDraft({ id, type: tool, from: p, to: p })
  }
  const onPitchMove = (e: React.PointerEvent) => {
    if (!pitchRef.current || !draft) return
    const p = relCoords(e, pitchRef.current)
    if (draft.type === "path") setDraft({ ...draft, points: [...draft.points, p] })
    else if (draft.type === "zone") {
      setDraft({ ...draft, rx: Math.max(0.4, Math.abs(p.x - draft.at.x)), ry: Math.max(0.4, Math.abs(p.y - draft.at.y)) })
    } else setDraft({ ...draft, to: p })
  }
  const onPitchUp = () => {
    if (!draft) return
    setDrawings((d) => [...d, draft])
    setDraft(null)
    play("soft")
  }

  useEffect(() => {
    function onMove(event: PointerEvent) {
      const drag = dragRef.current
      if (!drag || !pitchRef.current) return
      movePiece(drag.kind, drag.kind === "player" ? drag.id : null, clampPiece(relCoords(event, pitchRef.current)))
    }
    function onUp() {
      if (!dragRef.current) return
      dragRef.current = null
      setDragging(false)
      play("soft")
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    return () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
    }
  }, [movePiece, play])

  const stepPlayer = useCallback(
    (direction: number) => {
      if (!scene) return
      const ids = scene.players.map((player) => player.playerId)
      if (ids.length === 0) return
      const at = selectedId ? ids.indexOf(selectedId) : -1
      const next = ids[(at + direction + ids.length) % ids.length]
      setSelectedId(next)
    },
    [scene, selectedId],
  )

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!selectedId || !canEdit || replaying || !pitchRef.current) return
      const target = event.target
      if (target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return
      if (!(target instanceof Node) || !pitchRef.current.contains(target)) return
      const step = event.shiftKey ? 4 : 1.5
      let dx = 0
      let dy = 0
      if (event.key === "ArrowLeft") dx = -step
      else if (event.key === "ArrowRight") dx = step
      else if (event.key === "ArrowUp") dy = -step
      else if (event.key === "ArrowDown") dy = step
      else return
      event.preventDefault()
      const current = armBoard()
      if (!current) return
      const at = current.players[selectedId]
      if (!at) return
      pushHistory(current)
      movePiece("player", selectedId, clampPiece({ x: at.x + dx, y: at.y + dy }))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [selectedId, canEdit, replaying, armBoard, movePiece, pushHistory])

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
    if (view === "3d" && can3d) setMounted3D(true)
    if (!can3d && view === "3d") setView("2d")
  }, [view, can3d])

  useEffect(() => {
    if (!canRecord && recorderOpen) setRecorderOpen(false)
  }, [canRecord, recorderOpen])

  /* -------- scenario playback: interpolate through keyframes -------- */
  useEffect(() => {
    if (!playing || keyframes.length < 2) return
    let raf = 0
    const start = performance.now()
    const tick = (t: number) => {
      const step = playbackSegment(t - start, keyframes.length)
      const a = step ? keyframes[step.seg] : undefined
      const b = step ? keyframes[step.seg + 1] : undefined
      if (step && a?.players && a.ball && b?.players && b.ball) {
        const f = step.f
        const lerp = (u: Vec, v: Vec): Vec => ({ x: u.x + (v.x - u.x) * f, y: u.y + (v.y - u.y) * f })
        const players: Record<string, Vec> = {}
        for (const id of Object.keys(a.players)) {
          const from = a.players[id]
          if (!from) continue
          players[id] = lerp(from, b.players[id] ?? from)
        }
        setWork({ players, ball: lerp(a.ball, b.ball) })
      }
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
  const selectedPlayer = scene.players.find((player) => player.playerId === selectedId) ?? null
  const lockedTools = [
    !canEdit ? "board editing" : null,
    !can3d ? "the 3D stadium" : null,
    !canRecord ? "the pitch recorder" : null,
  ].filter((item): item is string => item !== null)

  return (
    <Glass strong className="p-4">
      {lockedTools.length > 0 && (
        <UpgradeGate feature={lockedFeature(lockedTools)} className="mb-3" />
      )}
      {/* Header: mode + provenance */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Crosshair className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold tracking-tight">Tactical Board</h3>
        <label className="flex min-w-0 flex-1 items-center gap-2 text-[11px] text-muted-foreground">
          Match
          <select
            aria-label="Match"
            value={fixtureId ?? ""}
            onChange={(event) => {
              const next = event.target.value
              if (!next || next === fixtureId) return
              play("toggle")
              onFixture?.(next)
            }}
            className="min-w-0 flex-1 truncate rounded-lg border border-border bg-background px-2 py-1 text-foreground"
          >
            {fixtureId && !(fixturesEnv?.data ?? []).some((item) => item.fixtureId === fixtureId) ? (
              <option value={fixtureId}>
                {fixture?.home.name ?? "Home"} v {fixture?.away.name ?? "Away"}
              </option>
            ) : null}
            {(fixturesEnv?.data ?? []).map((item) => (
              <option key={item.fixtureId} value={item.fixtureId}>
                {item.home.name} v {item.away.name}
              </option>
            ))}
          </select>
        </label>
        <div className="ml-1 flex items-center gap-1 rounded-lg bg-input/50 p-0.5">
          <ModeChip active={mode === "tracking"} onClick={() => { play("toggle"); setMode("tracking") }}>
            Board
          </ModeChip>
          <ModeChip active={mode === "sandbox"} onClick={editable ? () => { play("toggle"); setMode("sandbox") } : enterSandbox}>
            Sandbox
          </ModeChip>
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-input/50 p-0.5">
          <ModeChip active={view === "2d"} onClick={() => { play("toggle"); setView("2d") }}>
            <Square className="mr-1 inline h-3 w-3" />2D
          </ModeChip>
          <ModeChip
            active={view === "3d"}
            disabled={!can3d}
            onClick={() => {
              if (!can3d) return
              play("toggle")
              setView("3d")
            }}
          >
            <Box className="mr-1 inline h-3 w-3" />3D Stadium
          </ModeChip>
        </div>
        <span className="ml-auto flex items-center gap-2">
          <button
            type="button"
            disabled={!canRecord}
            aria-disabled={!canRecord}
            onClick={() => {
              if (!canRecord) return
              play("toggle")
              setRecorderOpen((o) => !o)
            }}
            title={canRecord ? "Record and replay this board" : "The pitch recorder stays with the Professional tier"}
            className={cn(
              "flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors",
              !canRecord && "cursor-not-allowed opacity-50",
              canRecord && recorderOpen
                ? "border-primary/50 bg-primary/10 text-primary"
                : "border-border bg-input/40 text-muted-foreground",
              canRecord && !recorderOpen && "hover:text-foreground",
            )}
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
        {scene.source === "published-lineup-on-formation" ? (
          <>
            {scene.players.some((player) => portraitSrc(player.imageRef))
              ? "Portraits and names are the published lineup."
              : "Names are the published lineup. That lineup did not include a portrait."}{" "}
            Each spot is a formation slot. Drag a piece anywhere on the pitch. The feed did not send a tracking
            coordinate.
          </>
        ) : scene.source === "published-squad-on-formation" ? (
          <>
            {scene.players.some((player) => portraitSrc(player.imageRef))
              ? "Portraits and names are the published squad list, in squad-number order."
              : "Names are the published squad list, in squad-number order. The players on these spots have no published portrait."}{" "}
            This fixture has not named the starters.{" "}
            {scene.players.some((player) => player.team === "home") &&
            scene.players.some((player) => player.team === "away")
              ? "Each spot is a formation hypothesis."
              : "One club's list did not place a player, so that half is empty."}{" "}
            Drag a piece anywhere on the pitch.
          </>
        ) : mode === "sandbox" ? (
          <>Analyst scenario — positions are a hypothesis, not observed tracking. Drag reaches the whole pitch.</>
        ) : (
          <>
            {tsMeta.label}: {tsMeta.note}. Drag a piece to move it. These spots are a formation, not tracked positions.
            The lineup did not publish a portrait.
          </>
        )}
      </div>

      {mounted3D && (
        <div className={cn(view !== "3d" && "hidden")}>
          <Tactical3DView
            fixtureId={scene.fixtureId}
            players={scene.players.map((p) => {
              const pos = display.players[p.playerId] ?? { x: p.x, y: p.y }
              return {
                playerId: p.playerId,
                x: pos.x,
                y: pos.y,
                team: p.team,
                number: p.shirtNumber,
                name: p.displayName,
                photo: portraitSrc(p.imageRef),
              }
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
      <div className={cn("grid grid-cols-1 gap-3 lg:grid-cols-[1fr_200px]", view === "3d" && "hidden")}>
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap gap-1" role="toolbar" aria-label="Pitch tools">
            {TOOLS.map((item) => {
              const Icon = item.icon
              const on = tool === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  aria-pressed={on}
                  disabled={!canEdit && item.id !== "select"}
                  onClick={() => chooseTool(item.id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium disabled:opacity-30",
                    on ? "border-primary/60 bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {item.label}
                </button>
              )
            })}
            <button
              type="button"
              aria-label="Undo"
              disabled={histTick < 0 || histRef.current.length === 0}
              onClick={undo}
              className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground disabled:opacity-30"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              Undo
            </button>
            <button
              type="button"
              aria-label="Redo"
              disabled={histTick < 0 || redoRef.current.length === 0}
              onClick={redo}
              className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground disabled:opacity-30"
            >
              <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
              Redo
            </button>
          </div>
        <div
          ref={pitchRef}
          onPointerDown={onPitchDown}
          onPointerMove={onPitchMove}
          onPointerUp={onPitchUp}
          className="relative aspect-[3/2] w-full touch-none select-none overflow-hidden rounded-xl border border-border"
          style={{
            background:
              "radial-gradient(circle at 50% 50%, oklch(0.28 0.05 155 / 0.5), oklch(0.16 0.02 250 / 0.6)), oklch(0.14 0.02 250)",
            cursor: drawingTool(tool) || tool === "rub" ? "crosshair" : "default",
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
            {[...drawings, ...(draft ? [draft] : [])].map((d) =>
              d.type === "path" ? (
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
              ) : d.type === "zone" ? (
                <ellipse
                  key={d.id}
                  cx={d.at.x}
                  cy={d.at.y}
                  rx={d.rx}
                  ry={d.ry}
                  fill="oklch(0.85 0.19 155 / 0.16)"
                  stroke="var(--neon)"
                  strokeWidth={0.4}
                  vectorEffect="non-scaling-stroke"
                />
              ) : (
                <line
                  key={d.id}
                  x1={d.from.x}
                  y1={d.from.y}
                  x2={d.to.x}
                  y2={d.to.y}
                  stroke="var(--neon)"
                  strokeWidth={0.5}
                  strokeDasharray={d.type === "dashed" ? "1.4 1" : undefined}
                  markerEnd={d.type === "line" ? undefined : "url(#ah)"}
                  vectorEffect="non-scaling-stroke"
                />
              ),
            )}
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
            type="button"
            aria-label="Ball"
            onPointerDown={onBallDown}
            className="absolute z-30 -translate-x-1/2 -translate-y-1/2"
            style={{
              left: `${display.ball.x}%`,
              top: `${display.ball.y}%`,
              cursor: editable && !drawingTool(tool) ? "grab" : "default",
              pointerEvents: drawingTool(tool) ? "none" : "auto",
            }}
          >
            <span className="block h-3.5 w-3.5 rounded-full bg-foreground ring-2 ring-background" style={{ boxShadow: "0 0 8px var(--foreground)" }} />
          </button>

          {/* player tokens */}
          {scene.players.map((p) => {
            const pos = display.players[p.playerId] ?? { x: p.x, y: p.y }
            const selected = selectedId === p.playerId
            return (
              <button
                type="button"
                key={p.playerId}
                aria-label={`${p.displayName}${p.numberPublished === false ? "" : `, ${p.shirtNumber}`}`}
                onPointerDown={(e) => onTokenDown(e, p.playerId)}
                className="absolute z-20 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
                style={{
                  left: `${pos.x}%`,
                  top: `${pos.y}%`,
                  cursor: tool === "select" && editable ? "grab" : "default",
                  pointerEvents: drawingTool(tool) ? "none" : "auto",
                  opacity: presenting && !selected ? 0.35 : 1,
                  transition: dragging || playing ? "none" : "left 180ms linear, top 180ms linear",
                }}
              >
                <PitchPiece player={p} selected={selected} />
              </button>
            )
          })}

          {selectedPlayer && (
            <div
              role="toolbar"
              aria-label="Selected player"
              className="absolute bottom-2 left-1/2 z-40 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-background px-2 py-1 text-[11px]"
            >
              <button
                type="button"
                onClick={() => setPresenting((value) => !value)}
                className={cn("rounded-full px-2 py-1 font-medium", presenting ? "text-primary" : "text-muted-foreground")}
              >
                {presenting ? "Presenting" : "Present"}
              </button>
              <button type="button" className="rounded-full px-2 py-1" onClick={() => stepPlayer(-1)} aria-label="Previous player">
                Prev
              </button>
              <span className="max-w-28 truncate px-1 font-medium">{selectedPlayer.displayName}</span>
              <button type="button" className="rounded-full px-2 py-1" onClick={() => stepPlayer(1)} aria-label="Next player">
                Next
              </button>
              <button
                type="button"
                className="rounded-full px-2 py-1 text-muted-foreground"
                onClick={() => {
                  setPresenting(false)
                  setSelectedId(null)
                }}
                aria-label="Exit presentation"
              >
                Exit
              </button>
            </div>
          )}
        </div>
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
            <Label>Marks</Label>
            <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
              Move, arrow, dash, line, zone, and draw. Erase removes one mark. Clear removes every mark. Arrow keys nudge the selected piece.
            </p>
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

function PitchPiece({
  player,
  selected,
}: {
  player: TacticalScene["players"][number]
  selected: boolean
}) {
  const [failed, setFailed] = useState(false)
  const photo = !failed ? portraitSrc(player.imageRef) : null
  const home = player.team === "home"
  const initials = player.displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase()
  const showNumber = player.numberPublished !== false
  return (
    <>
      <span
        className="mb-0.5 max-w-24 truncate rounded px-1 py-px text-[10px] font-medium leading-none text-foreground"
        style={{ backgroundColor: "var(--background)" }}
      >
        {player.displayName}
      </span>
      <span
        className={cn(
          "relative flex items-center justify-center overflow-hidden rounded-full ring-2",
          selected ? "ring-primary" : home ? "ring-primary/60" : "ring-foreground/40",
          home ? "bg-primary text-primary-foreground" : "bg-card text-foreground",
        )}
        style={{ width: selected ? 56 : 48, height: selected ? 56 : 48 }}
      >
        {photo ? (
          <img
            src={photo}
            alt=""
            className="absolute inset-0 h-full w-full object-cover object-top"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
          />
        ) : (
          <span className="text-[11px] font-semibold">{showNumber ? player.shirtNumber : initials}</span>
        )}
        {photo && showNumber ? (
          <span className="absolute bottom-0 right-0 min-w-4 rounded-full bg-background px-0.5 text-center text-[8px] font-semibold leading-4 text-foreground">
            {player.shirtNumber}
          </span>
        ) : null}
      </span>
    </>
  )
}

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

function lockedFeature(parts: string[]): string {
  if (parts.length === 0) return ""
  const [first, ...rest] = parts
  const labelled = [first.charAt(0).toUpperCase() + first.slice(1), ...rest]
  if (labelled.length === 1) return labelled[0]
  if (labelled.length === 2) return `${labelled[0]} and ${labelled[1]}`
  return `${labelled.slice(0, -1).join(", ")}, and ${labelled[labelled.length - 1]}`
}

function ModeChip({
  active,
  onClick,
  disabled,
  children,
}: {
  active: boolean
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        if (disabled) return
        onClick()
      }}
      className={cn(
        "rounded-md px-2 py-1 text-[10px] font-semibold uppercase tracking-wider transition-colors",
        disabled && "cursor-not-allowed opacity-50",
        active ? "bg-primary text-primary-foreground neon-halo" : "text-muted-foreground",
        !disabled && !active && "hover:text-foreground",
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

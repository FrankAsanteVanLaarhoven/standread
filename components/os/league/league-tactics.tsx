"use client"

import { useId, useRef, useState } from "react"
import { board, openingSpot, seekWindow, shapeLinks, useBoard, zoneRect, type BoardTool, type Mark, type Side } from "@/lib/league/board"
import { actionLabel, clockLabel } from "@/lib/league/replay"
import { formatLens, lensNumber, type Lens } from "@/lib/league/read"
import { SLOT_XZ, marketPlayers, playerById, shortName, type Player } from "@/lib/league/squad"
import { useStore } from "@/lib/league/store"
import { Glass, Label, NeonButton } from "../ui"
import { LeagueFace } from "./league-face"
import { PITCH_VIEW, PitchMarkings } from "./pitch-marks"
import { useFeed } from "./use-feed"

type ViewMode = "edit" | "numbers" | "shape" | "seek"

const TOOLS: { id: BoardTool; label: string; help: string }[] = [
  { id: "move", label: "Move", help: "Drag a piece. Click a pass or a run to lift it." },
  { id: "pass", label: "Pass", help: "Click the passer, then the receiver. The arrow is a mark you placed." },
  { id: "run", label: "Run", help: "Click the runner, then the player they run toward. The dashed arrow is that mark." },
  { id: "press", label: "Press", help: "Click a player to mark a press. Click again to clear it." },
  { id: "ball", label: "Ball", help: "Click the pitch or a player to place the ball. This mark is not a path from the feed." },
]

const VIEW_HELP: Record<ViewMode, string> = {
  edit: "Portraits sit on the marks you placed.",
  numbers: "Shirt numbers use the players you placed.",
  shape: "Circles and joining lines are the shape you placed. They are not a tracked passing network.",
  seek: "The window follows the selected player. It is not a tracked camera.",
}

function known(id: string): Player | null {
  try {
    return playerById(id)
  } catch {
    return null
  }
}

function clientToPitch(svg: SVGSVGElement, clientX: number, clientY: number): { x: number; z: number } | null {
  const ctm = svg.getScreenCTM()
  if (!ctm) return null
  const point = svg.createSVGPoint()
  point.x = clientX
  point.y = clientY
  const local = point.matrixTransform(ctm.inverse())
  return { x: local.x, z: local.y }
}

export function LeagueTactics() {
  const snap = useStore()
  const sheet = useBoard()
  const feed = useFeed()
  const svgRef = useRef<SVGSVGElement | null>(null)
  const markerBase = useId().replace(/[^a-zA-Z0-9]/g, "")
  const passMarker = `sr-pass-${markerBase}`
  const runMarker = `sr-run-${markerBase}`
  const [view, setView] = useState<ViewMode>("edit")
  const [showShape, setShowShape] = useState(true)
  const [showZone, setShowZone] = useState(false)
  const [showSeek, setShowSeek] = useState(false)
  const [lens, setLens] = useState<Lens>("gap")
  const [precise, setPrecise] = useState(false)
  const [step, setStep] = useState(0)
  const [side, setSide] = useState<Side>("home")
  const [query, setQuery] = useState("")
  const [addError, setAddError] = useState<string | null>(null)
  const fixture = feed?.fixtures.find((row) => row.started) ?? feed?.fixtures[0] ?? null
  const actions = fixture?.actions ?? []
  const action = actions[Math.min(step, Math.max(0, actions.length - 1))] ?? null
  const selectedMark = sheet.marks.find((mark) => mark.id === sheet.selected) ?? null
  const focus = selectedMark ?? sheet.marks[0] ?? null
  const windowBox = focus && (view === "seek" || showSeek) ? seekWindow(focus, precise) : null
  const viewBox = windowBox ? `${windowBox.x} ${windowBox.y} ${windowBox.w} ${windowBox.h}` : PITCH_VIEW
  const links = shapeLinks(sheet.marks)
  const homeZone = zoneRect("home")
  const awayZone = zoneRect("away")
  const needle = query.trim().toLowerCase()
  const available = marketPlayers().filter((player) => !sheet.marks.some((mark) => mark.playerId === player.id))
  const pool = available.filter((player) => (needle ? player.name.toLowerCase().includes(needle) : true)).slice(0, 40)
  const tool = TOOLS.find((item) => item.id === sheet.tool) ?? TOOLS[0]
  const selectedPlayer = selectedMark ? known(selectedMark.playerId) : null
  const instruction =
    (sheet.tool === "pass" || sheet.tool === "run") && selectedPlayer
      ? sheet.tool === "pass"
        ? `${selectedPlayer.name} has the pass. Click the receiver.`
        : `${selectedPlayer.name} starts the run. Click the player they run toward.`
      : tool.help

  function onMark(mark: Mark) {
    const current = sheet
    if (current.tool === "press") {
      board.press(mark.id)
      return
    }
    if ((current.tool === "pass" || current.tool === "run") && current.selected && current.selected !== mark.id) {
      const from = current.marks.find((item) => item.id === current.selected)
      if (from) {
        board.arrow({
          id: `a-${from.id}-${mark.id}-${current.arrows.length}`,
          kind: current.tool,
          x1: from.x,
          z1: from.z,
          x2: mark.x,
          z2: mark.z,
          fromId: from.id,
          toId: mark.id,
        })
        return
      }
    }
    if (current.tool === "ball") {
      board.select(mark.id)
      board.setBall(mark.x, mark.z)
      return
    }
    board.select(mark.id)
  }

  function drag(event: React.PointerEvent<SVGGElement>, id: string) {
    if (sheet.tool !== "move") return
    const svg = svgRef.current
    if (!svg) return
    event.preventDefault()
    board.select(id)
    const move = (ev: PointerEvent) => {
      const point = clientToPitch(svg, ev.clientX, ev.clientY)
      if (point) board.move(id, point.x, point.z)
    }
    const up = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  function placeEleven() {
    setAddError(null)
    board.clear()
    snap.xiIds.forEach((id, index) => {
      const slot = SLOT_XZ[snap.formation][index]
      if (!slot) return
      const error = board.add(id, "home", { x: slot[0], z: slot[1] }, `m-${id}`)
      if (error) setAddError(error)
    })
  }

  function addFromPool(player: Player) {
    const at = openingSpot(player.pos, side, sheet.marks, (id) => known(id)?.pos ?? null)
    const error = board.add(player.id, side, at, `m-${player.id}`)
    setAddError(error)
  }

  const empty = sheet.marks.length === 0 && sheet.arrows.length === 0 && !sheet.ball

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
      <Glass className="relative order-2 p-3 lg:order-1">
        <svg
          ref={svgRef}
          viewBox={viewBox}
          className="mx-auto h-[70vh] w-auto max-w-full touch-none"
          role="img"
          aria-label="Tactics board"
          onClick={(event) => {
            if (sheet.tool !== "ball" || !svgRef.current) return
            if (event.target !== event.currentTarget && (event.target as Element).tagName !== "rect") return
            const point = clientToPitch(svgRef.current, event.clientX, event.clientY)
            if (point) board.setBall(point.x, point.z)
          }}
        >
          <defs>
            <marker id={passMarker} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto" markerUnits="userSpaceOnUse">
              <path d="M0,0 L7,3.5 L0,7 Z" fill="var(--foreground)" />
            </marker>
            <marker id={runMarker} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto" markerUnits="userSpaceOnUse">
              <path d="M0,1 L7,3.5 L0,6" fill="none" stroke="var(--foreground)" strokeWidth="1" />
            </marker>
          </defs>
          <rect x={-40} y={-60} width={80} height={120} className="fill-background/40" />
          <PitchMarkings />
          {showZone ? (
            <>
              <rect x={homeZone.x} y={homeZone.y} width={homeZone.w} height={homeZone.h} className="fill-primary/10 stroke-primary" strokeWidth="0.2" />
              <rect x={awayZone.x} y={awayZone.y} width={awayZone.w} height={awayZone.h} fill="none" className="stroke-foreground/50" strokeWidth="0.2" strokeDasharray="1.2 0.8" />
            </>
          ) : null}
          {(showShape || view === "shape") &&
            links.map((link, index) => (
              <line key={index} x1={link.x1} y1={link.z1} x2={link.x2} y2={link.z2} className="stroke-primary/70" strokeWidth="0.25" />
            ))}
          {sheet.arrows.map((arrow) => (
            <g
              key={arrow.id}
              className="cursor-pointer"
              onClick={(event) => {
                event.stopPropagation()
                if (sheet.tool === "move") board.lift(arrow.id)
              }}
            >
              <title>{arrow.kind === "pass" ? "Placed pass. Click with Move to lift it." : "Placed run. Click with Move to lift it."}</title>
              <line x1={arrow.x1} y1={arrow.z1} x2={arrow.x2} y2={arrow.z2} stroke="transparent" strokeWidth="1.6" />
              <line
                x1={arrow.x1}
                y1={arrow.z1}
                x2={arrow.x2}
                y2={arrow.z2}
                className="stroke-foreground"
                strokeWidth={arrow.kind === "run" ? 0.22 : 0.32}
                strokeDasharray={arrow.kind === "run" ? "1.3 0.7" : undefined}
                markerEnd={`url(#${arrow.kind === "run" ? runMarker : passMarker})`}
              />
            </g>
          ))}
          {sheet.ball ? (
            <g>
              <title>Placed ball</title>
              <circle cx={sheet.ball.x} cy={sheet.ball.z} r="1.25" className="fill-foreground" />
              <circle cx={sheet.ball.x} cy={sheet.ball.z} r="0.45" className="fill-background" />
            </g>
          ) : null}
          {sheet.marks.map((mark) => {
            const player = known(mark.playerId)
            const value = player && lens !== "off" ? lensNumber(player, lens) : null
            const pressed = sheet.pressed.includes(mark.id)
            const chosen = sheet.selected === mark.id
            const name = shortName(player?.name ?? "Player")
            return (
              <g key={mark.id} transform={`translate(${mark.x} ${mark.z})`} className={sheet.tool === "move" ? "cursor-grab" : "cursor-pointer"} onPointerDown={(event) => drag(event, mark.id)} onClick={() => onMark(mark)}>
                <title>{player?.name ?? "Player"}</title>
                {pressed ? <circle r="3.4" fill="none" className="stroke-primary" strokeWidth="0.25" /> : null}
                {view === "shape" ? <circle r="2.5" fill="none" className="stroke-primary" strokeWidth="0.35" /> : null}
                {view === "numbers" ? (
                  <text y="0.5" textAnchor="middle" fontSize="2" className="fill-foreground">
                    {player?.shirt ?? shortName(player?.name ?? mark.playerId).slice(0, 2)}
                  </text>
                ) : view === "edit" && player ? (
                  <foreignObject x="-2.15" y="-2.15" width="4.3" height="4.3" className="pointer-events-none">
                    <div className="pointer-events-none h-full w-full">
                      <LeagueFace name={player.name} photo={player.photo} primary={player.primary} fill />
                    </div>
                  </foreignObject>
                ) : (
                  <circle r="2.2" fill={player?.primary ?? "var(--primary)"} />
                )}
                {chosen ? <circle r="2.9" fill="none" className="stroke-primary" strokeWidth="0.4" /> : null}
                <rect x="-7" y="2.55" width="14" height={value != null ? 3.15 : 1.7} rx="0.4" fill="var(--background)" />
                <text y="3.7" textAnchor="middle" fontSize="1.15" className="fill-foreground">
                  {name}
                </text>
                {value != null ? (
                  <text y="5.05" textAnchor="middle" fontSize="1.05" className="fill-primary">
                    {formatLens(value, lens)}
                  </text>
                ) : null}
              </g>
            )
          })}
        </svg>
        {sheet.marks.length === 0 ? (
          <p
            className="pointer-events-none absolute left-4 top-4 max-w-xs rounded-xl border border-border px-3 py-2 text-sm"
            style={{ backgroundColor: "var(--background)" }}
            role="status"
          >
            The pitch is empty. Place the eleven, or add a player.
          </p>
        ) : null}
        {view === "seek" && focus ? (
          <svg viewBox={PITCH_VIEW} className="pointer-events-none absolute bottom-4 right-4 h-24 w-16 rounded-lg border border-border" style={{ backgroundColor: "var(--background)" }} aria-hidden="true">
            <PitchMarkings />
            <rect x={seekWindow(focus, precise).x} y={seekWindow(focus, precise).y} width={seekWindow(focus, precise).w} height={seekWindow(focus, precise).h} fill="none" className="stroke-primary" strokeWidth="0.6" />
          </svg>
        ) : null}
      </Glass>
      <Glass className="order-1 flex max-h-[78vh] flex-col gap-3 overflow-auto p-4 lg:order-2">
        <div>
          <Label>Tactics</Label>
          <p className="mt-2 text-xs text-muted-foreground">
            Numbers, shape and seek use the players you placed. The feed does not send a shot map or a path of the ball. Play, training, and recovery are on Night League.
          </p>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Board view">
          {(["edit", "numbers", "shape", "seek"] as const).map((id) => (
            <NeonButton key={id} type="button" variant={view === id ? "solid" : "outline"} aria-pressed={view === id} onClick={() => setView(id)}>
              {id === "edit" ? "Edit" : id === "numbers" ? "Numbers" : id === "shape" ? "Shape" : "Seek"}
            </NeonButton>
          ))}
        </div>
        <div className="flex flex-wrap gap-2" role="toolbar" aria-label="Board tools">
          {TOOLS.map((item) => (
            <NeonButton key={item.id} type="button" variant={sheet.tool === item.id ? "solid" : "outline"} aria-pressed={sheet.tool === item.id} onClick={() => board.setTool(item.id)}>
              {item.label}
            </NeonButton>
          ))}
        </div>
        <p className="text-sm" role="status">
          {VIEW_HELP[view]} {instruction}
        </p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Board layers">
          <NeonButton type="button" variant={showShape ? "solid" : "outline"} aria-pressed={showShape} onClick={() => setShowShape((on) => !on)}>
            Lines
          </NeonButton>
          <NeonButton type="button" variant={showZone ? "solid" : "outline"} aria-pressed={showZone} onClick={() => setShowZone((on) => !on)}>
            Zone
          </NeonButton>
          <NeonButton type="button" variant={showSeek ? "solid" : "outline"} aria-pressed={showSeek} onClick={() => setShowSeek((on) => !on)}>
            Follow
          </NeonButton>
          <NeonButton type="button" variant={precise ? "solid" : "outline"} aria-pressed={precise} onClick={() => setPrecise((on) => !on)}>
            Closer
          </NeonButton>
        </div>
        <p className="text-xs text-muted-foreground">Lines join the players you placed. Zone outlines the penalty areas. Follow and Closer frame the selected player.</p>
        <div className="rounded-xl border border-border p-2" style={{ backgroundColor: "var(--background)" }}>
          {selectedMark && selectedPlayer ? (
            <div className="flex items-center gap-2">
              <LeagueFace name={selectedPlayer.name} photo={selectedPlayer.photo} primary={selectedPlayer.primary} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{selectedPlayer.name}</p>
                <p className="text-xs text-muted-foreground">
                  {selectedMark.side === "home" ? "Home" : "Away"} · {selectedPlayer.pos}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Select a player to take them off.</p>
          )}
          <div className="mt-2">
            <NeonButton type="button" variant="outline" onClick={() => selectedMark && board.remove(selectedMark.id)} disabled={!selectedMark}>
              Take off
            </NeonButton>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <NeonButton type="button" onClick={placeEleven}>
            Place the eleven
          </NeonButton>
          <NeonButton type="button" variant="outline" onClick={() => { board.clear(); setAddError(null) }} disabled={empty}>
            Clear marks
          </NeonButton>
        </div>
        {addError ? (
          <p className="text-sm" role="alert">
            {addError}
          </p>
        ) : null}
        <label className="flex flex-col gap-1 text-xs">
          <Label>Season lens</Label>
          <select value={lens} aria-label="Season lens" onChange={(event) => setLens(event.target.value as Lens)} className="rounded-xl border border-border bg-input/40 px-3 py-2 text-sm">
            <option value="off">Off</option>
            <option value="gap">Gap</option>
            <option value="threat">Threat</option>
            <option value="creativity">Creativity</option>
            <option value="influence">Influence</option>
            <option value="form">Form</option>
          </select>
        </label>
        <div>
          <h2 className="text-sm font-semibold">Add a player</h2>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Side to add">
            <NeonButton type="button" variant={side === "home" ? "solid" : "outline"} aria-pressed={side === "home"} onClick={() => setSide("home")}>
              Home
            </NeonButton>
            <NeonButton type="button" variant={side === "away" ? "solid" : "outline"} aria-pressed={side === "away"} onClick={() => setSide("away")}>
              Away
            </NeonButton>
          </div>
          <label className="mt-2 flex flex-col gap-1 text-xs">
            <span className="sr-only">Find a player</span>
            <input
              aria-label="Find a player"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find a player"
              className="rounded-xl border border-border bg-input/40 px-3 py-2 text-sm"
            />
          </label>
          <ul className="mt-2 flex max-h-48 flex-col gap-1 overflow-auto">
            {pool.map((player) => (
              <li key={player.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded-xl border border-border px-2 py-1.5 text-left text-sm hover:border-primary/70"
                  onClick={() => addFromPool(player)}
                >
                  <LeagueFace name={player.name} photo={player.photo} primary={player.primary} />
                  <span className="min-w-0 truncate">{player.name}</span>
                  <span className="ml-auto text-[10px] text-muted-foreground">{player.pos}</span>
                </button>
              </li>
            ))}
          </ul>
          {pool.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">No player matches that name, or they are already on the pitch.</p>
          ) : !needle && available.length > pool.length ? (
            <p className="mt-2 text-xs text-muted-foreground">Showing 40. Type a name to find another.</p>
          ) : null}
        </div>
        <div>
          <h2 className="text-sm font-semibold">Match reel</h2>
          {fixture ? (
            <>
              <p className="mt-1 text-sm" role="status">
                {fixture.home} {fixture.homeScore ?? "v"}–{fixture.awayScore ?? "v"} {fixture.away}. {clockLabel(fixture.minutes, fixture.started, fixture.finished)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {action
                  ? `${actionLabel(action)} · ${action.side === "home" ? fixture.home : fixture.away}`
                  : "This fixture has no published actions yet."}
              </p>
              <div className="mt-2 flex gap-2">
                <NeonButton type="button" variant="outline" onClick={() => setStep((value) => Math.max(0, value - 1))} disabled={step <= 0}>
                  Back
                </NeonButton>
                <NeonButton type="button" variant="outline" onClick={() => setStep((value) => Math.min(actions.length - 1, value + 1))} disabled={step >= actions.length - 1}>
                  Next
                </NeonButton>
              </div>
            </>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">The reel appears when the public fixture list answers.</p>
          )}
        </div>
      </Glass>
    </div>
  )
}

"use client"

import { useRef, useState } from "react"
import { board, openingSpot, seekWindow, shapeLinks, useBoard, zoneRect, type BoardTool, type Mark } from "@/lib/league/board"
import { actionLabel, clockLabel } from "@/lib/league/replay"
import { formatLens, lensNumber, type Lens } from "@/lib/league/read"
import { SLOT_XZ, marketPlayers, playerById, shortName, type Player } from "@/lib/league/squad"
import { useStore } from "@/lib/league/store"
import { Glass, Label, NeonButton } from "../ui"
import { LeagueFace } from "./league-face"
import { PITCH_VIEW, PitchMarkings } from "./pitch-marks"
import { useFeed } from "./use-feed"

type ViewMode = "edit" | "numbers" | "shape" | "seek"

const TOOLS: { id: BoardTool; label: string }[] = [
  { id: "move", label: "Move" },
  { id: "pass", label: "Pass" },
  { id: "run", label: "Run" },
  { id: "press", label: "Press" },
  { id: "ball", label: "Ball" },
]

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
  const [view, setView] = useState<ViewMode>("edit")
  const [showShape, setShowShape] = useState(true)
  const [showZone, setShowZone] = useState(false)
  const [showSeek, setShowSeek] = useState(false)
  const [lens, setLens] = useState<Lens>("gap")
  const [precise, setPrecise] = useState(false)
  const [step, setStep] = useState(0)
  const fixture = feed?.fixtures.find((row) => row.started) ?? feed?.fixtures[0] ?? null
  const actions = fixture?.actions ?? []
  const action = actions[Math.min(step, Math.max(0, actions.length - 1))] ?? null
  const focus = sheet.marks.find((mark) => mark.id === sheet.selected) ?? sheet.marks[0] ?? null
  const windowBox = focus && (view === "seek" || showSeek) ? seekWindow(focus, precise) : null
  const viewBox = windowBox ? `${windowBox.x} ${windowBox.y} ${windowBox.w} ${windowBox.h}` : PITCH_VIEW
  const links = shapeLinks(sheet.marks)
  const homeZone = zoneRect("home")
  const pool = marketPlayers().filter((player) => !sheet.marks.some((mark) => mark.playerId === player.id)).slice(0, 40)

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
    board.clear()
    snap.xiIds.forEach((id, index) => {
      const slot = SLOT_XZ[snap.formation][index]
      if (!slot) return
      board.add(id, "home", { x: slot[0], z: slot[1] }, `m-${id}`)
    })
  }

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
      <Glass className="relative order-2 p-3 lg:order-1">
        <svg
          ref={svgRef}
          viewBox={viewBox}
          className="mx-auto h-[70vh] w-auto max-w-full"
          role="img"
          aria-label="Tactics board"
          onClick={(event) => {
            if (sheet.tool !== "ball" || !svgRef.current) return
            if (event.target !== event.currentTarget && (event.target as Element).tagName !== "rect") return
            const point = clientToPitch(svgRef.current, event.clientX, event.clientY)
            if (point) board.setBall(point.x, point.z)
          }}
        >
          <rect x={-40} y={-60} width={80} height={120} className="fill-background/40" />
          <PitchMarkings />
          {showZone ? <rect x={homeZone.x} y={homeZone.y} width={homeZone.w} height={homeZone.h} className="fill-primary/10 stroke-primary" strokeWidth="0.2" /> : null}
          {(showShape || view === "shape") &&
            links.map((link, index) => (
              <line key={index} x1={link.x1} y1={link.z1} x2={link.x2} y2={link.z2} className="stroke-primary/70" strokeWidth="0.25" />
            ))}
          {sheet.arrows.map((arrow) => (
            <line key={arrow.id} x1={arrow.x1} y1={arrow.z1} x2={arrow.x2} y2={arrow.z2} className="stroke-foreground/80" strokeWidth="0.2" markerEnd="" />
          ))}
          {sheet.ball ? <circle cx={sheet.ball.x} cy={sheet.ball.z} r="1.1" className="fill-foreground" /> : null}
          {sheet.marks.map((mark) => {
            const player = known(mark.playerId)
            const value = player && lens !== "off" ? lensNumber(player, lens) : null
            const pressed = sheet.pressed.includes(mark.id)
            const chosen = sheet.selected === mark.id
            return (
              <g key={mark.id} transform={`translate(${mark.x} ${mark.z})`} className="cursor-pointer" onPointerDown={(event) => drag(event, mark.id)} onClick={() => onMark(mark)}>
                {pressed ? <circle r="3.4" fill="none" className="stroke-primary" strokeWidth="0.2" /> : null}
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
                {chosen ? <circle r="2.8" fill="none" className="stroke-primary" strokeWidth="0.35" /> : null}
                <text y="3.5" textAnchor="middle" fontSize="1.2" className="fill-foreground">
                  {shortName(player?.name ?? "Player")}
                </text>
                {value != null ? (
                  <text y="5" textAnchor="middle" fontSize="1.15" className="fill-primary">
                    {formatLens(value, lens)}
                  </text>
                ) : null}
              </g>
            )
          })}
        </svg>
        {view === "seek" && focus ? (
          <svg viewBox={PITCH_VIEW} className="pointer-events-none absolute bottom-4 right-4 h-24 w-16 rounded-lg border border-border bg-background/80" aria-hidden="true">
            <PitchMarkings />
            <rect x={seekWindow(focus, precise).x} y={seekWindow(focus, precise).y} width={seekWindow(focus, precise).w} height={seekWindow(focus, precise).h} fill="none" className="stroke-primary" strokeWidth="0.6" />
          </svg>
        ) : null}
      </Glass>
      <Glass className="order-1 flex max-h-[78vh] flex-col gap-3 overflow-auto p-4 lg:order-2">
        <div>
          <Label>Tactics</Label>
          <p className="mt-2 text-xs text-muted-foreground">
            Numbers, shape and seek use the players you placed. The feed does not send a shot map or a path of the ball.
          </p>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Board view">
          {(["edit", "numbers", "shape", "seek"] as const).map((id) => (
            <NeonButton key={id} type="button" variant={view === id ? "solid" : "outline"} aria-pressed={view === id} onClick={() => setView(id)}>
              {id === "edit" ? "Edit" : id === "numbers" ? "Numbers" : id === "shape" ? "Shape" : "Seek"}
            </NeonButton>
          ))}
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Board tools">
          {TOOLS.map((tool) => (
            <NeonButton key={tool.id} type="button" variant={sheet.tool === tool.id ? "solid" : "ghost"} aria-pressed={sheet.tool === tool.id} onClick={() => board.setTool(tool.id)}>
              {tool.label}
            </NeonButton>
          ))}
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Board layers">
          <NeonButton type="button" variant={showShape ? "solid" : "outline"} aria-pressed={showShape} onClick={() => setShowShape((on) => !on)}>
            Shape
          </NeonButton>
          <NeonButton type="button" variant={showZone ? "solid" : "outline"} aria-pressed={showZone} onClick={() => setShowZone((on) => !on)}>
            Zone
          </NeonButton>
          <NeonButton type="button" variant={showSeek ? "solid" : "outline"} aria-pressed={showSeek} onClick={() => setShowSeek((on) => !on)}>
            Seek
          </NeonButton>
          <NeonButton type="button" variant={precise ? "solid" : "ghost"} aria-pressed={precise} onClick={() => setPrecise((on) => !on)}>
            Closer
          </NeonButton>
        </div>
        <div className="flex flex-wrap gap-2">
          <NeonButton type="button" onClick={placeEleven}>
            Place the eleven
          </NeonButton>
          <NeonButton type="button" variant="outline" onClick={() => sheet.selected && board.remove(sheet.selected)} disabled={!sheet.selected}>
            Take off
          </NeonButton>
        </div>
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
          <ul className="mt-2 flex max-h-40 flex-col gap-1 overflow-auto">
            {pool.map((player) => (
              <li key={player.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded-xl border border-border px-2 py-1.5 text-left text-sm"
                  onClick={() => {
                    const at = openingSpot(player.pos, "home", sheet.marks, (id) => known(id)?.pos ?? null)
                    const error = board.add(player.id, "home", at, `m-${player.id}`)
                    if (error) return
                  }}
                >
                  <LeagueFace name={player.name} photo={player.photo} primary={player.primary} />
                  <span className="truncate">{player.name}</span>
                </button>
              </li>
            ))}
          </ul>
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

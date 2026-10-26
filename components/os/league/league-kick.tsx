"use client"

import { useEffect, useMemo, useState } from "react"
import { simulate, type Aim } from "@/lib/league/flight"
import { BALL, SET_PIECES, type SetPiece } from "@/lib/league/laws"
import { defaultTaker } from "@/lib/league/squad"
import { store, useStore } from "@/lib/league/store"
import { clamp } from "@/lib/league/vec"
import { Glass, Label, NeonButton } from "../ui"
import { PITCH_VIEW, PitchMarkings } from "./pitch-marks"

const PRESETS: { id: string; label: string; aim: Aim; spot: string }[] = [
  { id: "far", label: "Far post", aim: { power: 0.86, place: 0.72, curl: 0.05 }, spot: "central" },
  { id: "wall", label: "Into the wall", aim: { power: 0.7, place: 0, curl: 0 }, spot: "central" },
  { id: "float", label: "Floated", aim: { power: 0.18, place: 0.15, curl: 0.35 }, spot: "central" },
]

function nudgeAim(aim: Aim, key: string): Aim | null {
  const step = 0.06
  if (key === "ArrowLeft") return { ...aim, place: clamp(aim.place - step, -1, 1) }
  if (key === "ArrowRight") return { ...aim, place: clamp(aim.place + step, -1, 1) }
  if (key === "ArrowUp") return { ...aim, power: clamp(aim.power + step, 0, 1) }
  if (key === "ArrowDown") return { ...aim, power: clamp(aim.power - step, 0, 1) }
  if (key === "KeyA") return { ...aim, curl: clamp(aim.curl - step, -1, 1) }
  if (key === "KeyD") return { ...aim, curl: clamp(aim.curl + step, -1, 1) }
  return null
}

export function LeagueKick({ active }: { active: boolean }) {
  const snap = useStore()
  const [spot, setSpot] = useState<SetPiece>(SET_PIECES[0])
  const [aim, setAim] = useState<Aim>({ power: 0.86, place: 0.72, curl: 0.05 })
  const [line, setLine] = useState<string | null>(null)
  const origin = useMemo(() => ({ x: spot.x, y: BALL.radius, z: spot.z }), [spot])
  const preview = useMemo(() => simulate(origin, aim), [origin, aim])
  const points = preview.samples
    .filter((_, index) => index % 2 === 0)
    .map((sample) => `${sample.p.x.toFixed(2)},${sample.p.z.toFixed(2)}`)
    .join(" ")

  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const tag = (event.target as HTMLElement | null)?.tagName
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return
      if (event.code.startsWith("Arrow") || event.code === "KeyA" || event.code === "KeyD" || event.code === "Space") {
        event.preventDefault()
      }
      if (event.code === "Space") {
        strike(aim)
        return
      }
      const next = nudgeAim(aim, event.code)
      if (next) setAim(next)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [active, aim, spot, snap.xiIds, snap.captainId, snap.settled])

  function strike(next: Aim) {
    const trace = simulate({ x: spot.x, y: BALL.radius, z: spot.z }, next)
    const taker = defaultTaker(snap.xiIds, snap.captainId)
    const scored = store.applyMatch(trace.result, taker)
    setLine(scored)
  }

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
      <Glass className="order-2 p-3 lg:order-1">
        <svg viewBox={PITCH_VIEW} className="mx-auto h-[70vh] w-auto max-w-full" role="img" aria-label="Flight model on the pitch">
          <rect x={-40} y={-60} width={80} height={120} className="fill-background/40" />
          <PitchMarkings />
          <polyline points={points} fill="none" className="stroke-primary" strokeWidth="0.35" />
          <circle cx={spot.x} cy={spot.z} r="1.2" className="fill-foreground" />
        </svg>
      </Glass>
      <Glass className="order-1 flex flex-col gap-3 p-4 lg:order-2">
        <div>
          <Label>Kick</Label>
          <h2 className="mt-1 text-lg font-semibold">The flight model</h2>
          <p className="mt-2 text-xs text-muted-foreground">
            Drag is 0.01, Magnus is 0.008, and gravity is −9.81. The line is that model. It is not a tracked ball path. The first kick of a gameweek scores. Later kicks are friendlies.
          </p>
        </div>
        <p className="text-sm" role="status">
          The flight model reads {preview.result}.
          {line ? ` ${line}` : ""}
        </p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Named spots">
          {SET_PIECES.map((piece) => (
            <NeonButton key={piece.id} type="button" variant={spot.id === piece.id ? "solid" : "outline"} aria-pressed={spot.id === piece.id} onClick={() => setSpot(piece)}>
              {piece.label}
            </NeonButton>
          ))}
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Named kicks">
          {PRESETS.map((preset) => (
            <NeonButton
              key={preset.id}
              type="button"
              variant="ghost"
              onClick={() => {
                const named = SET_PIECES.find((piece) => piece.id === preset.spot) ?? SET_PIECES[0]
                setSpot(named)
                setAim(preset.aim)
              }}
            >
              {preset.label}
            </NeonButton>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-xs">
          Power {aim.power.toFixed(2)}
          <input type="range" min={0} max={1} step={0.01} value={aim.power} aria-label="Power" onChange={(event) => setAim({ ...aim, power: Number(event.target.value) })} />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          Place {aim.place.toFixed(2)}
          <input type="range" min={-1} max={1} step={0.01} value={aim.place} aria-label="Place" onChange={(event) => setAim({ ...aim, place: Number(event.target.value) })} />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          Curl {aim.curl.toFixed(2)}
          <input type="range" min={-1} max={1} step={0.01} value={aim.curl} aria-label="Curl" onChange={(event) => setAim({ ...aim, curl: Number(event.target.value) })} />
        </label>
        <p className="text-xs text-muted-foreground">Arrows set power and placement. A and D curl. Space strikes. A controller’s face buttons stay free.</p>
        <NeonButton type="button" onClick={() => strike(aim)}>
          Strike
        </NeonButton>
      </Glass>
    </div>
  )
}

"use client"

import { useEffect, useMemo, useState } from "react"
import { simulate, type Aim } from "@/lib/league/flight"
import { practiceLine, type KickSession } from "@/lib/league/kick-session"
import { BALL, SET_PIECES, type SetPiece } from "@/lib/league/laws"
import { defaultTaker, playerById } from "@/lib/league/squad"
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
  const [session, setSession] = useState<KickSession>("match")
  const [spot, setSpot] = useState<SetPiece>(SET_PIECES[0])
  const [aim, setAim] = useState<Aim>({ power: 0.86, place: 0.72, curl: 0.05 })
  const [takerId, setTakerId] = useState<string | null>(null)
  const [line, setLine] = useState<string | null>(null)
  const [log, setLog] = useState<string[]>([])
  const taker = snap.xiIds.includes(takerId ?? "") ? (takerId as string) : defaultTaker(snap.xiIds, snap.captainId)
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
  }, [active, aim, spot, session, taker, snap.xiIds, snap.captainId, snap.settled])

  function strike(next: Aim) {
    const trace = simulate({ x: spot.x, y: BALL.radius, z: spot.z }, next)
    if (session !== "match") {
      const name = playerById(taker).name
      const sentence = practiceLine(session, spot.label, name, trace.result)
      setLine(sentence)
      setLog((prev) => [sentence, ...prev].slice(0, 6))
      return
    }
    const scored = store.applyMatch(trace.result, defaultTaker(snap.xiIds, snap.captainId))
    setLine(scored)
  }

  function nextAngle() {
    const index = SET_PIECES.findIndex((piece) => piece.id === spot.id)
    setSpot(SET_PIECES[(index + 1) % SET_PIECES.length] ?? SET_PIECES[0])
  }

  return (
    <div className="grid items-start justify-start gap-3 lg:grid-cols-[auto_320px]">
      <Glass className="order-2 bg-background/85 p-3 lg:order-1">
        <svg viewBox={PITCH_VIEW} className="mx-auto block h-[min(78vh,920px)] w-auto max-w-full" role="img" aria-label="Flight model on the pitch">
          <rect x={-40} y={-60} width={80} height={120} className="fill-background/40" />
          <PitchMarkings />
          <polyline points={points} fill="none" className="stroke-primary" strokeWidth="0.55" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={spot.x} cy={spot.z} r="1.2" className="fill-foreground" />
        </svg>
      </Glass>
      <Glass className="order-1 flex max-h-[78vh] flex-col gap-3 overflow-hidden bg-background/85 p-4 lg:order-2">
        <div>
          <Label>Kick</Label>
          <h2 className="mt-1 text-lg font-semibold">The flight model</h2>
          <p className="mt-2 text-xs text-muted-foreground">
            Drag is 0.01, Magnus is 0.008, and gravity is −9.81. The line is that model. It is not a tracked ball path. The first kick of a gameweek scores. Later kicks are friendlies. Training and recovery use the same model and do not score.
          </p>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Session">
          {(["match", "training", "recovery"] as const).map((id) => (
            <NeonButton key={id} type="button" variant={session === id ? "solid" : "outline"} aria-pressed={session === id} onClick={() => setSession(id)}>
              {id === "match" ? "Match" : id === "training" ? "Training" : "Recovery"}
            </NeonButton>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {session === "match"
            ? "Match. The first strike of a gameweek scores. Another strike in this gameweek is a friendly."
            : session === "training"
              ? "Training. Strike from the angle you chose. The gameweek score stays."
              : "Recovery. A practice kick between scores. It does not change the score and it is not a fitness number."}
        </p>
        <p className="text-sm" role="status">
          The flight model reads {preview.result}.
          {line ? ` ${line}` : ""}
        </p>
        <p className="shrink-0 text-xs text-muted-foreground">Arrows set power and placement. A and D curl. Space strikes. A controller’s face buttons stay free.</p>
        <NeonButton type="button" className="shrink-0" onClick={() => strike(aim)}>
          Strike
        </NeonButton>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto">
        <div>
          <Label>Angle</Label>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Kick angle">
          {SET_PIECES.map((piece) => (
            <NeonButton key={piece.id} type="button" variant={spot.id === piece.id ? "solid" : "outline"} aria-pressed={spot.id === piece.id} onClick={() => setSpot(piece)}>
              {piece.label}
            </NeonButton>
          ))}
          </div>
          <div className="mt-2">
            <NeonButton type="button" variant="outline" onClick={nextAngle}>
              Next angle
            </NeonButton>
          </div>
        </div>
        {session !== "match" ? (
          <label className="flex flex-col gap-1 text-xs">
            <Label>Player</Label>
            <select
              aria-label="Player practising"
              value={taker}
              onChange={(event) => setTakerId(event.target.value)}
              className="rounded-xl border border-border bg-input/40 px-3 py-2 text-sm"
            >
              {snap.xiIds.map((id) => (
                <option key={id} value={id}>
                  {playerById(id).name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {session !== "match" && log.length > 0 ? (
          <div>
            <h3 className="text-sm font-semibold">Practice</h3>
            <ul className="mt-1 flex max-h-28 flex-col gap-1 overflow-auto text-xs text-muted-foreground" aria-label="Practice">
              {log.map((item, index) => (
                <li key={`${index}-${item}`}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2" role="group" aria-label="Named kicks">
          {PRESETS.map((preset) => {
            const selected =
              spot.id === preset.spot &&
              aim.power === preset.aim.power &&
              aim.place === preset.aim.place &&
              aim.curl === preset.aim.curl
            return (
              <NeonButton
                key={preset.id}
                type="button"
                variant={selected ? "solid" : "outline"}
                aria-pressed={selected}
                onClick={() => {
                  const named = SET_PIECES.find((piece) => piece.id === preset.spot) ?? SET_PIECES[0]
                  setSpot(named)
                  setAim(preset.aim)
                }}
              >
                {preset.label}
              </NeonButton>
            )
          })}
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
        </div>
      </Glass>
    </div>
  )
}

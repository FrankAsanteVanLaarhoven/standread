"use client"

import { useEffect, useRef, useState } from "react"
import type { LiveAct } from "@/lib/league/act"
import { advanceSquad, queueMove } from "@/lib/league/drive"
import { BALL } from "@/lib/league/laws"
import { bodyForward, type Body } from "@/lib/league/motor"
import { formatLens, lensNumber, type Lens } from "@/lib/league/read"
import { FORMATIONS, SLOT_XZ, marketPlayers, playerById, shortName, type FormationId } from "@/lib/league/squad"
import { store, useStore } from "@/lib/league/store"
import { touchFlight } from "@/lib/league/touch"
import { aiOnBall, aiWish, oppositionSpots, oppositionXI, takeBall, type BallHolder } from "@/lib/league/versus"
import { Glass, Label, NeonButton } from "../ui"
import { LeagueFace } from "./league-face"
import { PITCH_VIEW, PitchMarkings } from "./pitch-marks"

type SideMode = "solo" | "ai" | "two"
type Actor = { id: string; name: string; side: "home" | "away"; primary: string; photo?: string | null }

const LENSES: { id: Lens; label: string }[] = [
  { id: "off", label: "Off" },
  { id: "gap", label: "Gap" },
  { id: "threat", label: "Threat" },
  { id: "creativity", label: "Creativity" },
  { id: "influence", label: "Influence" },
  { id: "form", label: "Form" },
]

export function LeaguePitch({ active = true }: { active?: boolean }) {
  const snap = useStore()
  const [mode, setMode] = useState<SideMode>("solo")
  const [playing, setPlaying] = useState(false)
  const [lens, setLens] = useState<Lens>("gap")
  const [selected, setSelected] = useState<string | null>(null)
  const [holder, setHolder] = useState<BallHolder | null>(null)
  const [ball, setBall] = useState<{ x: number; y: number; z: number }>({ x: 0, y: BALL.radius, z: 0 })
  const [status, setStatus] = useState("You have the ball.")
  const [cardNote, setCardNote] = useState<string | null>(null)
  const [, setFrame] = useState(0)
  const activeRef = useRef(active)
  activeRef.current = active

  const keys = useRef(new Set<string>())
  const bodies = useRef<Record<string, Body>>({})
  const holderRef = useRef<BallHolder | null>(null)
  const ballRef = useRef(ball)
  const lock = useRef(0)
  const flight = useRef<{ started: number; duration: number; at: (t: number) => { x: number; y: number; z: number }; next: BallHolder | null } | null>(null)
  const act = useRef<LiveAct>({ move: "idle", age: 0 })
  const movedId = useRef<string | null>(null)
  const playingRef = useRef(false)
  const modeRef = useRef<SideMode>("solo")
  const actorsRef = useRef<Actor[]>([])

  playingRef.current = playing
  modeRef.current = mode
  holderRef.current = holder
  ballRef.current = ball

  const home: Actor[] = snap.xiIds.map((id) => {
    const player = playerById(id)
    return { id, name: player.name, side: "home" as const, primary: player.primary, photo: player.photo }
  })
  const awayPlayers = mode === "solo" ? [] : oppositionXI(marketPlayers(), snap.squadIds)
  const awaySpots = oppositionSpots(snap.formation)
  const away: Actor[] = awayPlayers.slice(0, 11).map((player, index) => ({
    id: `away-${player.id}`,
    name: player.name,
    side: "away" as const,
    primary: player.primary,
    photo: player.photo,
    x: awaySpots[index]?.x ?? 0,
    z: awaySpots[index]?.z ?? 0,
  }))
  const actors = [...home, ...away]
  actorsRef.current = actors

  useEffect(() => {
    const next: Record<string, Body> = {}
    snap.xiIds.forEach((id, index) => {
      const slot = SLOT_XZ[snap.formation][index]
      const kept = bodies.current[id]
      next[id] = kept ?? { x: slot[0], z: slot[1], vx: 0, vz: 0, yaw: 0 }
    })
    away.forEach((actor) => {
      const spot = actor as Actor & { x?: number; z?: number }
      const kept = bodies.current[actor.id]
      next[actor.id] = kept ?? { x: spot.x ?? 0, z: spot.z ?? 0, vx: 0, vz: 0, yaw: Math.PI }
    })
    bodies.current = next
    if (!holderRef.current) {
      const first = snap.xiIds[10] ?? snap.xiIds[0]
      if (first) {
        const body = next[first]
        setHolder({ side: "home", id: first })
        if (body) setBall({ x: body.x, y: BALL.radius, z: body.z })
      }
    }
    // Seed once per formation and side. Playing keeps the bodies already stored.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.formation, snap.xiIds.join("|"), mode])

  useEffect(() => {
    if (!active) {
      keys.current.clear()
      return
    }
    const down = (event: KeyboardEvent) => {
      if (!activeRef.current) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const tag = (event.target as HTMLElement | null)?.tagName
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return
      keys.current.add(event.code)
      if (event.code === "Space" || event.code === "KeyG" || event.code === "KeyU") event.preventDefault()
      if (playingRef.current && event.code.startsWith("Arrow")) event.preventDefault()
    }
    const up = (event: KeyboardEvent) => keys.current.delete(event.code)
    window.addEventListener("keydown", down)
    window.addEventListener("keyup", up)
    return () => {
      keys.current.clear()
      window.removeEventListener("keydown", down)
      window.removeEventListener("keyup", up)
    }
  }, [active])

  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      if (playingRef.current && activeRef.current) {
        const pressed = keys.current
        const wish = {
          x: (pressed.has("ArrowRight") || pressed.has("KeyD") ? 1 : 0) - (pressed.has("ArrowLeft") || pressed.has("KeyA") ? 1 : 0),
          z: (pressed.has("ArrowDown") || pressed.has("KeyS") ? 1 : 0) - (pressed.has("ArrowUp") || pressed.has("KeyW") ? 1 : 0),
          sprint: pressed.has("ShiftLeft") || pressed.has("ShiftRight"),
        }
        const currentHolder = holderRef.current
        const homeId = currentHolder?.side === "home" ? currentHolder.id : null
        let liveAct = act.current
        if ((pressed.has("Space") || pressed.has("KeyG")) && currentHolder?.side === "home") {
          liveAct = queueMove(liveAct, "shoot") ?? liveAct
        }
        const anchors = actorsRef.current.map((actor) => {
          const body = bodies.current[actor.id]
          return { id: actor.id, x: body?.x ?? 0, z: body?.z ?? 0 }
        })
        const awayActors = actorsRef.current.filter((actor) => actor.side === "away")
        const extras: { id: string; x: number; z: number; sprint: boolean }[] = []
        const ballNow = ballRef.current
        if (modeRef.current === "two") {
          const second = awayActors[0]
          if (second) {
            extras.push({
              id: second.id,
              x: (pressed.has("KeyL") ? 1 : 0) - (pressed.has("KeyJ") ? 1 : 0),
              z: (pressed.has("KeyK") ? 1 : 0) - (pressed.has("KeyI") ? 1 : 0),
              sprint: pressed.has("KeyO"),
            })
          }
        } else if (modeRef.current === "ai" && awayActors.length) {
          const carrier = currentHolder?.side === "away" ? awayActors.find((actor) => actor.id === currentHolder.id) : undefined
          const nearest = awayActors.reduce((best, actor) => {
            const body = bodies.current[actor.id]
            const dist = Math.hypot((body?.x ?? 0) - ballNow.x, (body?.z ?? 0) - ballNow.z)
            return !best || dist < best.dist ? { actor, dist } : best
          }, null as { actor: Actor; dist: number } | null)
          const driven = carrier ?? nearest?.actor
          if (driven) {
            const at = bodies.current[driven.id] ?? { x: 0, z: 0, vx: 0, vz: 0, yaw: 0 }
            if (carrier) {
              const run = aiOnBall(at, 1)
              extras.push({ id: driven.id, x: run.x, z: run.z, sprint: run.sprint })
              if (run.touch === "shoot" && !flight.current) {
                const shot = touchFlight({ x: at.x, y: BALL.radius, z: at.z }, { x: run.x, z: run.z }, "shoot")
                flight.current = { started: now, duration: shot.duration * 1000, at: shot.at, next: null }
                holderRef.current = null
                setHolder(null)
              }
            } else {
              const chase = aiWish(at, ballNow, 1)
              extras.push({ id: driven.id, x: chase.x, z: chase.z, sprint: chase.sprint })
            }
          }
        }
        const stepped = advanceSquad(
          anchors,
          bodies.current,
          { ...wish, id: homeId },
          liveAct,
          dt,
          movedId.current,
          extras,
        )
        act.current = stepped.act
        movedId.current = stepped.movedId
        if (stepped.commit && !stepped.commit.id.startsWith("away-")) {
          store.setPlacement(stepped.commit.id, stepped.commit.x, stepped.commit.z)
        }
        const after = holderRef.current
        if ((pressed.has("Space") || pressed.has("KeyG")) && after?.side === "home" && !flight.current) {
          const body = bodies.current[after.id]
          if (body) {
            const shot = touchFlight({ x: body.x, y: BALL.radius, z: body.z }, bodyForward(body.yaw), "shoot")
            flight.current = { started: now, duration: shot.duration * 1000, at: shot.at, next: null }
            holderRef.current = null
            setHolder(null)
          }
        }
        if (pressed.has("KeyU") && holderRef.current?.side === "away" && modeRef.current === "two" && !flight.current) {
          const body = bodies.current[holderRef.current.id]
          if (body) {
            const shot = touchFlight({ x: body.x, y: BALL.radius, z: body.z }, { x: 0, z: 1 }, "shoot")
            flight.current = { started: now, duration: shot.duration * 1000, at: shot.at, next: null }
            holderRef.current = null
            setHolder(null)
          }
        }
        if (flight.current) {
          const age = now - flight.current.started
          const point = flight.current.at(age / 1000)
          ballRef.current = point
          setBall(point)
          if (age >= flight.current.duration) {
            holderRef.current = flight.current.next
            setHolder(flight.current.next)
            flight.current = null
            lock.current = 0.4
          }
        } else if (holderRef.current) {
          const body = bodies.current[holderRef.current.id]
          if (body) {
            const carried = { x: body.x, y: BALL.radius, z: body.z }
            ballRef.current = carried
            setBall(carried)
          }
        }
        if (!flight.current) {
          lock.current = Math.max(0, lock.current - dt)
          const homeBodies = actorsRef.current
            .filter((actor) => actor.side === "home")
            .map((actor) => ({ id: actor.id, x: bodies.current[actor.id]?.x ?? 0, z: bodies.current[actor.id]?.z ?? 0 }))
          const awayBodies = actorsRef.current
            .filter((actor) => actor.side === "away")
            .map((actor) => ({ id: actor.id, x: bodies.current[actor.id]?.x ?? 0, z: bodies.current[actor.id]?.z ?? 0 }))
          const claim = takeBall(ballRef.current, holderRef.current, homeBodies, awayBodies, lock.current)
          if (claim.changed) {
            holderRef.current = claim.holder
            setHolder(claim.holder)
            lock.current = claim.lock
          } else {
            lock.current = claim.lock
          }
        }
        const who = holderRef.current
        const line =
          !who
            ? "The ball is loose."
            : who.side === "home"
              ? "You have the ball."
              : modeRef.current === "two"
                ? "The other side has the ball. Player two uses I, J, K and L."
                : "The other side has the ball. They can run and shoot."
        setStatus(line)
        setFrame((value) => value + 1)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  function passTo(id: string) {
    const current = holderRef.current
    if (!playingRef.current || current?.side !== "home" || current.id === id || flight.current) {
      setSelected(id)
      return
    }
    const from = bodies.current[current.id]
    const to = bodies.current[id]
    if (!from || !to) return
    const dx = to.x - from.x
    const dz = to.z - from.z
    const duration = Math.max(280, Math.hypot(dx, dz) * 40)
    const started = performance.now()
    flight.current = {
      started,
      duration,
      next: { side: "home", id },
      at: (t) => {
        const u = Math.min(1, Math.max(0, t))
        return { x: from.x + dx * u, y: BALL.radius + Math.sin(Math.PI * u) * 0.8, z: from.z + dz * u }
      },
    }
    holderRef.current = null
    setHolder(null)
    setSelected(id)
  }

  const placed = actors.map((actor) => {
    const body = bodies.current[actor.id]
    const homeIndex = actor.side === "home" ? snap.xiIds.indexOf(actor.id) : -1
    const slot = homeIndex >= 0 ? SLOT_XZ[snap.formation][homeIndex] : null
    const awayActor = actor as Actor & { x?: number; z?: number }
    return {
      ...actor,
      x: body?.x ?? slot?.[0] ?? awayActor.x ?? 0,
      z: body?.z ?? slot?.[1] ?? awayActor.z ?? 0,
    }
  })

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
      <Glass className="relative order-2 overflow-hidden p-3 lg:order-1">
        <svg viewBox={PITCH_VIEW} className="mx-auto h-[70vh] w-auto max-w-full" role="img" aria-label="Night League pitch">
          <rect x={-40} y={-60} width={80} height={120} className="fill-background/40" />
          <PitchMarkings />
          <circle cx={ball.x} cy={ball.z} r="1.25" className="fill-foreground" />
          <circle cx={ball.x} cy={ball.z} r="0.45" className="fill-background" />
          {placed.map((actor) => {
            const player = actor.side === "home" ? playerById(actor.id) : null
            const value = player && lens !== "off" ? lensNumber(player, lens) : null
            const onBall = holder?.id === actor.id
            return (
              <g key={actor.id} transform={`translate(${actor.x} ${actor.z})`} onClick={() => (actor.side === "home" ? passTo(actor.id) : setSelected(actor.id))} className="cursor-pointer">
                <title>{actor.name}</title>
                <circle r="2.35" fill="none" stroke={onBall || selected === actor.id ? "var(--primary)" : "var(--foreground)"} strokeWidth={onBall || selected === actor.id ? 0.45 : 0.18} />
                <foreignObject x="-1.9" y="-1.9" width="3.8" height="3.8" className="pointer-events-none">
                  <div className="pointer-events-none h-full w-full">
                    <LeagueFace name={actor.name} photo={actor.photo} primary={actor.primary} fill />
                  </div>
                </foreignObject>
                <rect x="-7" y="2.7" width="14" height={value != null ? 3.1 : 1.65} rx="0.4" fill="var(--background)" />
                <text y="3.85" textAnchor="middle" fontSize="1.15" className="fill-foreground" style={{ fontFamily: "var(--font-geist-sans), sans-serif" }}>
                  {shortName(actor.name)}
                </text>
                {value != null ? (
                  <text y="5.1" textAnchor="middle" fontSize="1.25" className="fill-primary">
                    {formatLens(value, lens)}
                  </text>
                ) : null}
              </g>
            )
          })}
        </svg>
      </Glass>
      <Glass className="order-1 flex flex-col gap-3 p-4 lg:order-2">
        <div>
          <Label>Night League</Label>
          <p className="mt-1 text-sm" role="status">
            {status}
          </p>
          {cardNote ? <p className="mt-1 text-xs text-muted-foreground">{cardNote}</p> : null}
          <p className="mt-2 text-xs text-muted-foreground">
            Press Play, then arrows or WASD run the player on the ball. Space or G shoots. Up attacks the far goal. Click a teammate to pass. Versus the analyst, the other side takes the ball and shoots. Two players uses I J K L, and U shoots. Training and recovery kicks are on Kick, from six angles, on the same flight model.
          </p>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Side">
          {(["solo", "ai", "two"] as const).map((id) => (
            <NeonButton key={id} type="button" variant={mode === id ? "solid" : "outline"} aria-pressed={mode === id} onClick={() => setMode(id)}>
              {id === "solo" ? "Solo" : id === "ai" ? "Versus AI" : "Two players"}
            </NeonButton>
          ))}
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Formation">
          {(Object.keys(FORMATIONS) as FormationId[]).map((formation) => (
            <NeonButton key={formation} type="button" variant={snap.formation === formation ? "solid" : "outline"} aria-pressed={snap.formation === formation} onClick={() => store.setFormation(formation)}>
              {formation}
            </NeonButton>
          ))}
        </div>
        <NeonButton type="button" variant={playing ? "solid" : "outline"} aria-pressed={playing} onClick={() => setPlaying((on) => !on)}>
          {playing ? "Playing" : "Play"}
        </NeonButton>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Season lens">
          {LENSES.map((item) => (
            <NeonButton key={item.id} type="button" variant={lens === item.id ? "solid" : "outline"} aria-pressed={lens === item.id} onClick={() => setLens(item.id)}>
              {item.label}
            </NeonButton>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          The gap and the other lenses are season counts from the public list. They are not where a player stood in this match.
        </p>
        <ul className="flex max-h-48 flex-col gap-2 overflow-auto">
          {home.map((actor) => (
            <li key={actor.id}>
              <div className="flex items-center gap-1">
                <button type="button" className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-border px-2 py-1.5 text-left text-sm" onClick={() => passTo(actor.id)}>
                  <LeagueFace name={actor.name} photo={actor.photo} primary={actor.primary} />
                  <span className="truncate">{actor.name}</span>
                </button>
                <button
                  type="button"
                  className="rounded-lg border border-border px-2 py-1 text-xs"
                  aria-label={`Yellow card for ${actor.name}`}
                  onClick={() => setCardNote(store.showCard(actor.id, "yellow"))}
                >
                  Y
                </button>
                <button
                  type="button"
                  className="rounded-lg border border-border px-2 py-1 text-xs"
                  aria-label={`Red card for ${actor.name}`}
                  onClick={() => setCardNote(store.showCard(actor.id, "red"))}
                >
                  R
                </button>
              </div>
            </li>
          ))}
        </ul>
      </Glass>
    </div>
  )
}

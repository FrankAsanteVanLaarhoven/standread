"use client"
import { useFrame } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { Vector3 } from 'three'
import type { SimulationReader } from '@/lib/league/play-session'
import { BALL } from '@/lib/league/laws'
import { RIG } from '@/lib/league/player-pose'

/** Opt-in local measurement, read-only. No profile entry can step or alter gameplay. */
export function FrameProfile({ session }: { session: SimulationReader }) {
  const enabled = useRef(false), point = useRef(new Vector3()), lastContact = useRef(-1), entries = useRef(0)
  useEffect(() => { enabled.current = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).get('profile') === '1' }, [])
  useFrame(({ scene, gl }) => {
    if (!enabled.current) return
    const state = session.state, body = state.bodies[state.controlledId], interaction = state.interaction
    const contact = interaction?.lastContact
    if (!contact) lastContact.current = -1
    let alignment: { tick: number; visible: boolean; errorM: number | null } | null = null
    if (contact && contact.tick !== lastContact.current) {
      lastContact.current = contact.tick
      const boot = scene.getObjectByName(`boot-${contact.playerId}-1`), ball = scene.getObjectByName('training-ball')
      if (boot && ball) {
        scene.updateMatrixWorld(true)
        boot.localToWorld(point.current.set(0, RIG.toeY, -RIG.toeForward))
        alignment = { tick: contact.tick, visible: state.tick === contact.tick,
          errorM: state.tick === contact.tick ? Math.abs(point.current.distanceTo(ball.position) - BALL.radius) : null }
      }
    }
    // Bounded mark buffer. Capture browser input -> first drawn state separately
    // from the simulated wind-up -> contact interval.
    if (++entries.current > 8192) { performance.clearMarks('standread:frame'); entries.current = 1 }
    performance.mark('standread:frame', { detail: { tick: state.tick, running: session.running,
      speed: Math.hypot(body.vx, body.vz), x: body.x, z: body.z,
      animation: interaction?.motions[state.controlledId]?.state,
      kickStart: interaction?.kick?.start ?? null, alignment, drawCalls: gl.info.render.calls } })
  })
  return null
}

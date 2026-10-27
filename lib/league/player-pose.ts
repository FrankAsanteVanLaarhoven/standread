import type { SimulationState } from './simulation.ts'
import { toStadiumWorld } from './simulation-space.ts'

/** Presentation only. Absolute simulation time makes paused/replayed poses stable. */
export function playerPose(state: Readonly<SimulationState>, id: string, cue?: { tick: number; kind: string }) {
  const body = state.bodies[id]
  const position = toStadiumWorld(body)
  const speed = Math.hypot(body.vx, body.vz)
  const stride = Math.sin(state.playTicks / 60 * 12) * Math.min(0.7, speed / 9)
  const age = cue ? (state.tick - cue.tick) / 60 : 10
  const kick = cue && age >= 0 && age < 0.45 ? Math.sin(age / 0.45 * Math.PI) * (cue.kind === 'shoot' ? 1.1 : 0.65) : 0
  return { ...position, yaw: body.yaw - Math.PI / 2, stride, kick }
}

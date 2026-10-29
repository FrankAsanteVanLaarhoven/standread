import type { SimulationState } from './simulation.ts'
import { toStadiumWorld } from './simulation-space.ts'
import { ANIMATION_STATES, CONTACT, RIG, footGoals } from './football-interaction.ts'

export { RIG } from './football-interaction.ts'
export function legIK(y: number, z: number, hipY: number = RIG.hipY) {
  const down = hipY - y, d = Math.min(RIG.upper + RIG.lower - 0.0001, Math.max(0.001, Math.hypot(down, z)))
  const bend = Math.acos(Math.max(-1, Math.min(1, (RIG.upper ** 2 + d * d - RIG.lower ** 2) / (2 * RIG.upper * d))))
  const hip = Math.atan2(-z, down) + bend
  const knee = -(Math.PI - Math.acos(Math.max(-1, Math.min(1, (RIG.upper ** 2 + RIG.lower ** 2 - d * d) / (2 * RIG.upper * RIG.lower)))))
  return { hip, knee, ankle: -hip - knee }
}
/** Forward kinematics of the actual hierarchy; not a copy of the ball target. */
export function rigToe(leg: ReturnType<typeof legIK>, hipY: number = RIG.hipY) {
  return { y: hipY - RIG.upper * Math.cos(leg.hip) - RIG.lower * Math.cos(leg.hip + leg.knee) + RIG.toeY,
    z: -RIG.upper * Math.sin(leg.hip) - RIG.lower * Math.sin(leg.hip + leg.knee) - RIG.toeForward }
}

/** Pure presentation from canonical tick/locomotion/contact states; no render delta. */
export function playerPose(state: Readonly<SimulationState>, id: string, cue?: { tick: number; kind: string }) {
  const body = state.bodies[id], position = toStadiumWorld(body)
  const speed = Math.hypot(body.vx, body.vz)
  const motion = state.interaction?.motions[id]
  const stride = Math.sin(motion?.phase ?? state.playTicks / 60 * 12) * Math.min(0.7, speed / 9)
  const age = cue ? (state.tick - cue.tick) / 60 : 10
  const kick = !motion && cue && age >= 0 && age < 0.45 ? Math.sin(age / 0.45 * Math.PI) * (cue.kind === 'shoot' ? 1.1 : 0.65) : 0
  const weights = motion?.weights ?? [1,0,0,0,0,0,0,0]
  const active = state.interaction?.kick?.playerId === id ? state.interaction.kick : state.interaction?.recoveries[id] ?? null
  const { leftY,leftZ,rightY,rightZ,bob,contactBlend } = footGoals(motion ?? { state: 'idle', weights, speed, phase:state.playTicks/60*8, turn:0 }, active, state.playTicks)
  const left = legIK(leftY, leftZ, RIG.hipY + bob), right = legIK(rightY, rightZ, RIG.hipY + bob)
  const toe = rigToe(right, RIG.hipY + bob)
  return { ...position, yaw: body.yaw - Math.PI / 2, stride, kick,
    animation: motion?.state ?? 'idle', weights, states: ANIMATION_STATES,
    left, right, bob, lean: Math.min(0.18, speed * 0.024) + contactBlend * 0.08,
    twist: Math.max(-0.15, Math.min(0.15, (motion?.turn ?? 0) * 0.025)),
    leftArm: -stride * 0.8 - contactBlend * 0.35, rightArm: stride * 0.8 + contactBlend * 0.4,
    toe: { x: CONTACT.lateral, ...toe },
  }
}

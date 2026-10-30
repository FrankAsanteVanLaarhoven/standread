import { HALF_LENGTH, HALF_WIDTH } from '../../lib/league/laws.ts'

/** One player on the pitch. Velocity is metres per second. Yaw 0 faces the goal, which is −z. */
export type Body = { x: number; z: number; vx: number; vz: number; yaw: number }

const WALK = 4.8
const SPRINT = 7.6
// Experimental body-radius inset: reachable ball targets use these same limits.
const EDGE = 0.32

const live = new Map<string, Body>()

export function rememberBody(id: string, body: Body) {
  live.set(id, body)
}

export function recallBody(id: string): Body | undefined {
  return live.get(id)
}

/** Local forward is −z. Running toward +x faces yaw −π/2. */
export function facingYaw(vx: number, vz: number): number {
  return Math.atan2(-vx, -vz)
}

/**
 * World forward of that same yaw. This is the only place the heading becomes
 * a direction: local −z at rotation.y = yaw is (−sin yaw, −cos yaw).
 */
export function bodyForward(yaw: number): { x: number; z: number } {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) }
}

function approach(current: number, target: number, rate: number, dt: number): number {
  const gain = 1 - Math.exp(-rate * dt)
  return current + (target - current) * gain
}

export function turnTo(current: number, target: number, speed: number, dt: number): number {
  let delta = target - current
  while (delta > Math.PI) delta -= Math.PI * 2
  while (delta < -Math.PI) delta += Math.PI * 2
  const step = Math.min(Math.abs(delta), speed * dt)
  return current + Math.sign(delta) * step
}

/**
 * Integrate one player. Wish is on the pitch axes: +x is right, −z attacks.
 * The camera does not change that. Time is the step, so the same wish held
 * longer travels further.
 */
export function stepBody(body: Body, wishX: number, wishZ: number, sprint: boolean, dt: number, realistic = false): Body {
  const step = Math.min(0.05, Math.max(0, dt))
  const wish = Math.hypot(wishX, wishZ)
  const top = sprint ? SPRINT : WALK
  const pushing = wish > 0.15
  const nx = pushing ? wishX / wish : 0
  const nz = pushing ? wishZ / wish : 0
  const mag = pushing ? Math.min(1, wish) : 0
  if (realistic) {
    const speed = Math.hypot(body.vx, body.vz)
    const yaw = pushing ? turnTo(body.yaw, facingYaw(nx, nz), speed > 5 ? 3.4 : 7.5, step) : body.yaw
    const forward = bodyForward(yaw)
    const alignment = pushing ? Math.max(0, nx * forward.x + nz * forward.z) : 0
    const targetX = forward.x * top * mag * alignment, targetZ = forward.z * top * mag * alignment
    const dx = targetX - body.vx, dz = targetZ - body.vz, distance = Math.hypot(dx, dz)
    const acceleration = pushing && alignment > 0.7 ? (sprint ? 9 : 7) : 18
    const gain = distance ? Math.min(1, acceleration * step / distance) : 0
    let vx = body.vx + dx * gain, vz = body.vz + dz * gain
    if (!pushing && Math.hypot(vx, vz) < 0.04) { vx = 0; vz = 0 }
    const limitX = HALF_WIDTH - EDGE, limitZ = HALF_LENGTH - EDGE
    const x = Math.max(-limitX, Math.min(limitX, body.x + vx * step))
    const z = Math.max(-limitZ, Math.min(limitZ, body.z + vz * step))
    if (Math.abs(x) === limitX && Math.sign(vx) === Math.sign(x)) vx = 0
    if (Math.abs(z) === limitZ && Math.sign(vz) === Math.sign(z)) vz = 0
    return { x, z, vx, vz, yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)) }
  }
  const rate = pushing ? 10 : 14
  let vx = approach(body.vx, nx * top * mag, rate, step)
  let vz = approach(body.vz, nz * top * mag, rate, step)
  if (!pushing && Math.hypot(vx, vz) < 0.08) {
    vx = 0
    vz = 0
  }
  const x = Math.min(HALF_WIDTH - EDGE, Math.max(-HALF_WIDTH + EDGE, body.x + vx * step))
  const z = Math.min(HALF_LENGTH - EDGE, Math.max(-HALF_LENGTH + EDGE, body.z + vz * step))
  const moving = Math.hypot(vx, vz) > 0.4
  const yaw = moving ? turnTo(body.yaw, facingYaw(vx, vz), 8, step) : body.yaw
  return { x, z, vx, vz, yaw }
}

import { BALL, GOAL_Z, PITCH, goalFrame } from './laws.ts'
import { shotFrame } from './frame.ts'
import { clamp, dot, scale, type Vec3 } from './vec.ts'

export const GRAVITY = -9.81
export const DRAG = 0.01
export const MAGNUS = 0.008
export const KEEPER_SPEED = 3.05
export const KEEPER_REACH = 0.52
export const KEEPER_MAX_Y = 2.02

export const WALL = {
  halfWidth: 1.45,
  height: 1.78,
  depth: 0.35,
}

export type Aim = { power: number; curl: number; place: number }

export type ShotResult = 'goal' | 'saved' | 'woodwork' | 'wall' | 'wide' | 'short'

export type Sample = {
  t: number
  p: Vec3
  keeperX: number
  yaw: number
}

export type Trace = {
  samples: Sample[]
  result: ShotResult
  flight: number
}

/** Positive curl is spin that accelerates along the shot's right.
 *  For a ball traveling −z, that spin is negative about +y:
 *  cross((0, wy, 0), (0, 0, −1)) points −x when wy > 0, so wy must be negative.
 */
export function magnusAccel(v: Vec3, w: Vec3, coeff = MAGNUS): Vec3 {
  const c = {
    x: w.y * v.z - w.z * v.y,
    y: w.z * v.x - w.x * v.z,
    z: w.x * v.y - w.y * v.x,
  }
  return scale(c, coeff)
}

export function kick(origin: Vec3, aim: Aim): { p: Vec3; v: Vec3; w: Vec3 } {
  const power = clamp(aim.power, 0, 1)
  const place = clamp(aim.place, -1, 1)
  const curl = clamp(aim.curl, -1, 1)
  const frame = shotFrame(origin)
  const speed = 6 + power * 26
  const lateral = place * 7.2
  const forwardSpeed = Math.sqrt(Math.max(4, speed * speed - lateral * lateral))
  const vy = 2.2 + power * 5.4
  return {
    p: { x: origin.x, y: BALL.radius, z: origin.z },
    v: {
      x: frame.fwd.x * forwardSpeed + frame.right.x * lateral,
      y: vy,
      z: frame.fwd.z * forwardSpeed + frame.right.z * lateral,
    },
    w: { x: -power * 10, y: -curl * 46, z: 0 },
  }
}

function distancePointSegment(p: Vec3, a: Vec3, b: Vec3): number {
  const abx = b.x - a.x
  const aby = b.y - a.y
  const abz = b.z - a.z
  const apx = p.x - a.x
  const apy = p.y - a.y
  const apz = p.z - a.z
  const ab2 = abx * abx + aby * aby + abz * abz
  const t = ab2 === 0 ? 0 : clamp((apx * abx + apy * aby + apz * abz) / ab2, 0, 1)
  return Math.hypot(apx - abx * t, apy - aby * t, apz - abz * t)
}

export function wallCenter(origin: Vec3): Vec3 {
  const frame = shotFrame(origin)
  return {
    x: origin.x + frame.fwd.x * PITCH.wallDistance,
    y: 0,
    z: origin.z + frame.fwd.z * PITCH.wallDistance,
  }
}

function signedAlong(p: Vec3, center: Vec3, fwd: Vec3): number {
  return (p.x - center.x) * fwd.x + (p.z - center.z) * fwd.z
}

export function simulate(origin: Vec3, aim: Aim): Trace {
  const body = kick(origin, aim)
  let p = body.p
  let v = body.v
  let w = body.w
  const frame = shotFrame(origin)
  const center = wallCenter(origin)
  const commit = Math.sign(clamp(aim.place, -1, 1)) || Math.sign(v.x) || 0
  const maxKeeper = PITCH.goalWidth / 2 - 0.45
  let keeperX = 0
  let yaw = 0
  let result: ShotResult | null = null
  const samples: Sample[] = [{ t: 0, p: { ...p }, keeperX, yaw }]
  const dt = 1 / 120
  let t = 0
  const posts = goalFrame()
  const line = GOAL_Z - BALL.radius

  for (let step = 0; step < 720 && !result; step += 1) {
    const prev = { ...p }
    const speed = Math.hypot(v.x, v.y, v.z)
    const drag = DRAG * speed
    const mag = magnusAccel(v, w)
    v = {
      x: v.x + (mag.x - drag * v.x) * dt,
      y: v.y + (GRAVITY + mag.y - drag * v.y) * dt,
      z: v.z + (mag.z - drag * v.z) * dt,
    }
    const decay = 1 - 0.35 * dt
    w = { x: w.x * decay, y: w.y * decay, z: w.z * decay }
    p = { x: p.x + v.x * dt, y: p.y + v.y * dt, z: p.z + v.z * dt }
    if (p.y < BALL.radius) {
      p.y = BALL.radius
      if (v.y < 0) v.y *= -0.5
      v.x *= 0.84
      v.z *= 0.84
    }
    yaw += w.y * dt
    t += dt
    keeperX = clamp(keeperX + commit * KEEPER_SPEED * dt, -maxKeeper, maxKeeper)

    const prevSd = signedAlong(prev, center, frame.fwd)
    const nextSd = signedAlong(p, center, frame.fwd)
    const face = -BALL.radius
    if (prevSd < face && nextSd >= face) {
      const span = nextSd - prevSd || 1
      const u = (face - prevSd) / span
      const ix = prev.x + (p.x - prev.x) * u
      const iy = prev.y + (p.y - prev.y) * u
      const iz = prev.z + (p.z - prev.z) * u
      const lateral = (ix - center.x) * frame.right.x + (iz - center.z) * frame.right.z
      if (Math.abs(lateral) <= WALL.halfWidth + BALL.radius && iy >= 0 && iy <= WALL.height) {
        result = 'wall'
        p = { x: ix, y: iy, z: iz }
      }
    }

    if (!result) {
      for (const seg of posts) {
        if (distancePointSegment(p, seg.a, seg.b) < seg.radius + BALL.radius) {
          result = 'woodwork'
          break
        }
      }
    }

    if (!result && prev.z > line && p.z <= line) {
      const span = p.z - prev.z || 1
      const u = (line - prev.z) / span
      const ix = prev.x + (p.x - prev.x) * u
      const iy = prev.y + (p.y - prev.y) * u
      const inside =
        Math.abs(ix) < PITCH.goalWidth / 2 - BALL.radius * 0.35 &&
        iy < PITCH.goalHeight - BALL.radius * 0.25 &&
        iy > BALL.radius * 0.45
      if (!inside) result = 'wide'
      else if (Math.abs(ix - keeperX) < KEEPER_REACH && iy < KEEPER_MAX_Y) result = 'saved'
      else result = 'goal'
      p = { x: ix, y: Math.max(iy, BALL.radius), z: line }
    }

    if (!result && (Math.abs(p.x) > HALF_SAFE_X || p.z > PITCH.length / 2)) result = 'wide'
    if (!result && p.y <= BALL.radius + 0.001 && Math.hypot(v.x, v.z) < 0.4 && Math.abs(v.y) < 0.35) {
      result = 'short'
    }

    samples.push({ t, p: { ...p }, keeperX, yaw })
  }

  return { samples, result: result ?? 'short', flight: t }
}

const HALF_SAFE_X = PITCH.width / 2 + 1.5

export function lateralOf(accel: Vec3, right: Vec3): number {
  return dot(accel, right)
}

export function sampleAt(trace: Trace, time: number): Sample {
  const samples = trace.samples
  const last = samples[samples.length - 1]
  if (time <= 0 || samples.length === 1) return samples[0]
  if (time >= last.t) return last
  let index = 1
  while (index < samples.length - 1 && samples[index].t < time) index += 1
  const b = samples[index]
  const a = samples[index - 1]
  const u = (time - a.t) / (b.t - a.t || 1)
  return {
    t: time,
    p: { x: a.p.x + (b.p.x - a.p.x) * u, y: a.p.y + (b.p.y - a.p.y) * u, z: a.p.z + (b.p.z - a.p.z) * u },
    keeperX: a.keeperX + (b.keeperX - a.keeperX) * u,
    yaw: a.yaw + (b.yaw - a.yaw) * u,
  }
}

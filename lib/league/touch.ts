import { BALL, HALF_LENGTH, HALF_WIDTH } from './laws.ts'
import type { Move } from './act.ts'

export type TouchPoint = { x: number; y: number; z: number }

const REACH: Partial<Record<Move, number>> = {
  shoot: 26,
  volley: 22,
  head: 12,
  tackle: 9,
  slide: 6,
}

const ARC: Partial<Record<Move, number>> = {
  shoot: 0.9,
  volley: 2.6,
  head: 3.5,
  tackle: 0.4,
  slide: 0.2,
}

const PACE: Partial<Record<Move, number>> = {
  shoot: 22,
  volley: 18,
  head: 11,
  tackle: 14,
  slide: 12,
}

function onPitch(x: number, z: number): { x: number; z: number } {
  return {
    x: Math.min(HALF_WIDTH - 1, Math.max(-HALF_WIDTH + 1, x)),
    z: Math.min(HALF_LENGTH - 1, Math.max(-HALF_LENGTH + 1, z)),
  }
}

/**
 * Ball flight for a touch. `forward` is the player's facing from bodyForward,
 * so a player aimed at the goal sends the ball toward −z.
 */
export function touchFlight(
  from: TouchPoint,
  forward: { x: number; z: number },
  kind: Move,
): { duration: number; at: (t: number) => TouchPoint } {
  const reach = REACH[kind] ?? 8
  const arc = ARC[kind] ?? 0.4
  const pace = PACE[kind] ?? 12
  const dx = forward.x * reach
  const dz = forward.z * reach
  const duration = Math.max(0.28, Math.hypot(dx, dz) / pace)
  const ground = BALL.radius
  return {
    duration,
    at(t: number) {
      const u = Math.min(1, Math.max(0, t / duration))
      const point = onPitch(from.x + dx * u, from.z + dz * u)
      return {
        x: point.x,
        y: Math.max(ground, from.y + Math.sin(Math.PI * u) * arc),
        z: point.z,
      }
    },
  }
}

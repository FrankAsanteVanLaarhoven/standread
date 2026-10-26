import { BALL } from './laws.ts'

export type PassPoint = { x: number; y: number; z: number }

/**
 * Ground or lofted pass on the pitch. t = 0 is `from`. t = duration is `to`.
 * A loft above 0 lifts the middle of the pass. The free kick still uses flight.ts.
 */
export function passFlight(
  from: { x: number; z: number },
  to: { x: number; z: number },
  loft: number,
): { duration: number; at: (t: number) => PassPoint } {
  const dx = to.x - from.x
  const dz = to.z - from.z
  const distance = Math.hypot(dx, dz)
  const height = Math.max(0, loft)
  const duration = Math.max(0.35, distance / (height > 0.2 ? 16 : 14))
  return {
    duration,
    at(t: number) {
      const u = Math.min(1, Math.max(0, t / duration))
      return {
        x: from.x + dx * u,
        y: BALL.radius + Math.sin(Math.PI * u) * height,
        z: from.z + dz * u,
      }
    },
  }
}

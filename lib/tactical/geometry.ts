/**
 * Shared pitch geometry + coordinate mapping between the tactical data model
 * (token x/y in 0..100, x = length/attacking axis, y = width) and the 3D world.
 *
 * The pitch lies on the XZ plane centred at the origin:
 *   worldX = (x/100 - 0.5) * LENGTH   (goal-to-goal)
 *   worldZ = (y/100 - 0.5) * WIDTH    (touchline-to-touchline)
 * y is up (0 = grass).
 */

export const PITCH_LENGTH = 105
export const PITCH_WIDTH = 68
export const PITCH_MARGIN = 8 // grass surround beyond the touchlines

export function toWorld(x: number, y: number): [number, number] {
  return [(x / 100 - 0.5) * PITCH_LENGTH, (y / 100 - 0.5) * PITCH_WIDTH]
}

export function toTokenCoords(worldX: number, worldZ: number): { x: number; y: number } {
  return {
    x: Math.max(0, Math.min(100, (worldX / PITCH_LENGTH + 0.5) * 100)),
    y: Math.max(0, Math.min(100, (worldZ / PITCH_WIDTH + 0.5) * 100)),
  }
}

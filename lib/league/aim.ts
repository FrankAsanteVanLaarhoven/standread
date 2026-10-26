import { clamp } from './vec.ts'

export type Aim = { power: number; curl: number; place: number }

/** Screen +x increases place. Screen drag upward (negative dy) increases power.
 *  The shot frame maps place +1 onto camera-right. Curl +1 bends to that same side.
 */
export function aimFromPointer(dx: number, dy: number, width: number, height: number): Pick<Aim, 'power' | 'curl'> {
  const w = Math.max(width, 1)
  const h = Math.max(height, 1)
  return {
    power: clamp(-dy / (h * 0.42), 0, 1),
    curl: clamp(dx / (w * 0.28), -1, 1),
  }
}

export function placeFromClientX(clientX: number, left: number, width: number): number {
  const w = Math.max(width, 1)
  return clamp(((clientX - left) / w - 0.5) * 2, -1, 1)
}

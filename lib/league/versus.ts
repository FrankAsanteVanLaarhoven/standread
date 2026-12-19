import { HALF_LENGTH } from './laws.ts'
import { SLOT_XZ, type FormationId, type Player, type Pos } from './squad.ts'

export { takeBall, type BallHolder } from './possession.ts'

export type SideMode = 'solo' | 'ai' | 'two'

const SHAPE: readonly Pos[] = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'FWD', 'FWD', 'FWD']

/** Eleven players who are not already in your side, in a 4-3-3 order. */
export function oppositionXI(players: readonly Player[], taken: readonly string[]): Player[] {
  const free = players.filter((player) => !taken.includes(player.id))
  const picked: Player[] = []
  for (const pos of SHAPE) {
    const found = free.find((player) => player.pos === pos && !picked.includes(player))
    if (found) picked.push(found)
  }
  for (const player of free) {
    if (picked.length >= 11) break
    if (!picked.some((item) => item.id === player.id)) picked.push(player)
  }
  return picked.slice(0, 11)
}

/** The other side faces the opposite goal. Home slots stay on −z. */
export function oppositionSpots(formation: FormationId): { x: number; z: number }[] {
  return SLOT_XZ[formation].map(([x, z]) => ({ x, z: -z }))
}

/**
 * One opposition player. Far from the ball, they run to it.
 * Close to it, they turn toward the goal they attack.
 * attackZ is +1 for the side defending the −z goal.
 */
export function aiWish(
  at: { x: number; z: number },
  ball: { x: number; z: number },
  attackZ: -1 | 1,
): { x: number; z: number; sprint: boolean } {
  const dx = ball.x - at.x
  const dz = ball.z - at.z
  const dist = Math.hypot(dx, dz) || 1
  // Stay on the ball until inside the tackle reach, then turn toward goal.
  if (dist > 1.1) return { x: dx / dist, z: dz / dist, sprint: dist > 8 }
  return { x: 0, z: attackZ, sprint: true }
}

const SHOOT_REACH = 22
const SHOOT_WIDE = 16

/**
 * The opponent who has the ball runs at the goal they attack.
 * Inside the shooting window they shoot. attackZ +1 attacks +z.
 */
export function aiOnBall(
  at: { x: number; z: number },
  attackZ: -1 | 1,
): { x: number; z: number; sprint: boolean; touch: 'shoot' | null } {
  const goalZ = attackZ * HALF_LENGTH
  const dx = -at.x
  const dz = goalZ - at.z
  const dist = Math.hypot(dx, dz) || 1
  const remaining = Math.abs(goalZ - at.z)
  const touch = remaining < SHOOT_REACH && Math.abs(at.x) < SHOOT_WIDE ? 'shoot' : null
  return { x: dx / dist, z: dz / dist, sprint: touch == null && remaining > 12, touch }
}

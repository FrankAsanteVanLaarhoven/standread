import { HALF_LENGTH } from './laws.ts'
import { SLOT_XZ, type FormationId, type Player, type Pos } from './squad.ts'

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

const REACH = 1.35
const SHOOT_REACH = 22
const SHOOT_WIDE = 16

export type BallHolder = { side: 'home' | 'away'; id: string }

/**
 * The player who reaches the ball takes it, then keeps it until a rival is close.
 * `lock` is the seconds left before another player can take it.
 */
export function takeBall(
  ball: { x: number; z: number },
  holder: BallHolder | null,
  home: readonly { id: string; x: number; z: number }[],
  away: readonly { id: string; x: number; z: number }[],
  lock: number,
): { holder: BallHolder | null; lock: number; changed: boolean } {
  if (lock > 0) return { holder, lock, changed: false }
  if (!holder) {
    const next = nearestClaim(ball, home, away)
    if (!next) return { holder: null, lock: 0, changed: false }
    return { holder: next, lock: 1.2, changed: true }
  }
  const rivals = holder.side === 'home' ? away : home
  let best: { id: string; dist: number } | null = null
  for (const player of rivals) {
    const dist = Math.hypot(player.x - ball.x, player.z - ball.z)
    if (dist > REACH) continue
    if (!best || dist < best.dist) best = { id: player.id, dist }
  }
  if (!best) return { holder, lock: 0, changed: false }
  return { holder: { side: holder.side === 'home' ? 'away' : 'home', id: best.id }, lock: 1.2, changed: true }
}

function nearestClaim(
  ball: { x: number; z: number },
  home: readonly { id: string; x: number; z: number }[],
  away: readonly { id: string; x: number; z: number }[],
): BallHolder | null {
  let best: BallHolder & { dist: number } | null = null
  for (const side of ['home', 'away'] as const) {
    for (const player of side === 'home' ? home : away) {
      const dist = Math.hypot(player.x - ball.x, player.z - ball.z)
      if (dist > REACH) continue
      if (!best || dist < best.dist) best = { side, id: player.id, dist }
    }
  }
  return best ? { side: best.side, id: best.id } : null
}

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

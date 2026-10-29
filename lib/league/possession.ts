const REACH = 1.35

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
  reach = REACH,
): { holder: BallHolder | null; lock: number; changed: boolean } {
  if (lock > 0) return { holder, lock, changed: false }
  if (!holder) {
    const next = nearestClaim(ball, home, away, reach)
    if (!next) return { holder: null, lock: 0, changed: false }
    return { holder: next, lock: 1.2, changed: true }
  }
  const rivals = holder.side === 'home' ? away : home
  let best: { id: string; dist: number } | null = null
  for (const player of rivals) {
    const dist = Math.hypot(player.x - ball.x, player.z - ball.z)
    if (dist > reach) continue
    if (!best || dist < best.dist) best = { id: player.id, dist }
  }
  if (!best) return { holder, lock: 0, changed: false }
  return { holder: { side: holder.side === 'home' ? 'away' : 'home', id: best.id }, lock: 1.2, changed: true }
}

function nearestClaim(
  ball: { x: number; z: number },
  home: readonly { id: string; x: number; z: number }[],
  away: readonly { id: string; x: number; z: number }[],
  reach: number,
): BallHolder | null {
  let best: BallHolder & { dist: number } | null = null
  for (const side of ['home', 'away'] as const) {
    for (const player of side === 'home' ? home : away) {
      const dist = Math.hypot(player.x - ball.x, player.z - ball.z)
      if (dist > reach) continue
      if (!best || dist < best.dist) best = { side, id: player.id, dist }
    }
  }
  return best ? { side: best.side, id: best.id } : null
}

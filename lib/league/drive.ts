import { beginMove, stepMove, type LiveAct, type Move } from './act.ts'
import { bodyForward, rememberBody, stepBody, type Body } from './motor.ts'

export type Wish = { x: number; z: number; sprint: boolean; id: string | null }

type Anchor = { id: string; x: number; z: number }

/**
 * One squad step. Wish +x is right and −z attacks, on every camera.
 * A slide or a tackle lunges along the facing from bodyForward.
 */
export type ExtraWish = { id: string; x: number; z: number; sprint: boolean }

export function advanceSquad(
  anchors: readonly Anchor[],
  bodies: Record<string, Body>,
  wish: Wish,
  act: LiveAct,
  dt: number,
  movedId: string | null,
  extras: readonly ExtraWish[] = [],
): { act: LiveAct; movedId: string | null; commit: { id: string; x: number; z: number } | null } {
  const result = stepSquad(anchors, bodies, wish, act, dt, movedId, extras)
  for (const [id, body] of Object.entries(result.bodies)) {
    bodies[id] = body
  }
  for (const anchor of anchors) rememberBody(anchor.id, result.bodies[anchor.id])
  return { act: result.act, movedId: result.movedId, commit: result.commit }
}

/** Pure transition shared by deterministic gameplay and the legacy board adapter. */
export function stepSquad(
  anchors: readonly Anchor[],
  previousBodies: Readonly<Record<string, Body>>,
  wish: Wish,
  act: LiveAct,
  dt: number,
  movedId: string | null,
  extras: readonly ExtraWish[] = [],
  realistic = false,
): { bodies: Record<string, Body>; act: LiveAct; movedId: string | null; commit: { id: string; x: number; z: number } | null } {
  const bodies = { ...previousBodies }
  let moved = movedId
  let commit: { id: string; x: number; z: number } | null = null
  if (moved && moved !== wish.id) {
    const parked = bodies[moved]
    if (parked) {
      commit = { id: moved, x: parked.x, z: parked.z }
      if (!realistic) bodies[moved] = { x: parked.x, z: parked.z, vx: 0, vz: 0, yaw: parked.yaw }
    }
    moved = null
  }
  const lunging = (act.move === 'slide' || act.move === 'tackle') && act.age < 0.48
  for (const anchor of anchors) {
    const previous = bodies[anchor.id] ?? { x: anchor.x, z: anchor.z, vx: 0, vz: 0, yaw: 0 }
    const extra = extras.find((item) => item.id === anchor.id)
    const driving = wish.id === anchor.id
    let body = previous
    if (!driving && extra) {
      body = stepBody(previous, extra.x, extra.z, extra.sprint, dt, realistic)
    } else if (driving) {
      let wishX = wish.x
      let wishZ = wish.z
      let sprint = wish.sprint
      if (lunging) {
        const fwd = bodyForward(previous.yaw)
        wishX = fwd.x
        wishZ = fwd.z
        sprint = act.move === 'tackle'
      }
      body = stepBody(previous, wishX, wishZ, sprint, dt, realistic)
      if (Math.hypot(body.vx, body.vz) > 0.2) moved = anchor.id
      else if (moved === anchor.id) {
        commit = { id: anchor.id, x: body.x, z: body.z }
        moved = null
      }
    } else if (Math.hypot(previous.vx, previous.vz) > 0.08) {
      body = stepBody(previous, 0, 0, false, dt, realistic)
    } else {
      body = { x: anchor.x, z: anchor.z, vx: 0, vz: 0, yaw: previous.yaw }
    }
    bodies[anchor.id] = body
  }
  const driven = wish.id ? bodies[wish.id] : undefined
  const speed = driven ? Math.hypot(driven.vx, driven.vz) : 0
  return { bodies, act: stepMove(act, speed, wish.sprint, dt), movedId: moved, commit }
}

export function queueMove(current: LiveAct, move: Move): LiveAct | null {
  const next = beginMove(current, move)
  if (next.move !== move) return null
  return next
}

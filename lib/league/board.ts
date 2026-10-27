import { useSyncExternalStore } from 'react'
import { HALF_LENGTH, HALF_WIDTH, PITCH } from './laws.ts'
import type { Pos } from './squad.ts'

export type Side = 'home' | 'away'
export type BoardTool = 'move' | 'pass' | 'run' | 'press' | 'ball'

export type Mark = {
  id: string
  playerId: string
  side: Side
  x: number
  z: number
}

export type BoardArrow = {
  id: string
  kind: 'pass' | 'run'
  x1: number
  z1: number
  x2: number
  z2: number
  /** The mark the line starts on. Older saved lines may omit this. */
  fromId?: string
  /** The mark the line finishes on. Older saved lines may omit this. */
  toId?: string
}

export const SIDE_CAP = 16

const LIM_X = HALF_WIDTH - 1
const LIM_Z = HALF_LENGTH - 1
const KEY = 'northstand.tactics.v1'
const LANES = [0, -9, 9, -18, 18, -24, 24, -4, 4]
const DEPTH: Record<Pos, number> = { GK: 46, DEF: 30, MID: 6, FWD: -24 }

/** A window around a placed player. Precise is the closer seek. This is not a tracked camera. */
export function seekWindow(focus: { x: number; z: number }, precise: boolean): { x: number; y: number; w: number; h: number } {
  const w = precise ? 26 : 46
  const h = precise ? 32 : 56
  return { x: focus.x - w / 2, y: focus.z - h / 2, w, h }
}

export function onBoard(x: number, z: number): { x: number; z: number } {
  return {
    x: Math.min(LIM_X, Math.max(-LIM_X, x)),
    z: Math.min(LIM_Z, Math.max(-LIM_Z, z)),
  }
}

export function openingSpot(pos: Pos, side: Side, marks: readonly Mark[], posOf: (id: string) => Pos | null): { x: number; z: number } {
  const used = marks.filter((mark) => mark.side === side && posOf(mark.playerId) === pos).length
  const depth = DEPTH[pos] * (side === 'home' ? 1 : -1)
  return onBoard(LANES[used % LANES.length] ?? 0, depth)
}

export function addPlayer(
  marks: readonly Mark[],
  playerId: string,
  side: Side,
  at: { x: number; z: number },
  id: string,
): { marks: Mark[]; error: string | null } {
  if (marks.some((mark) => mark.playerId === playerId)) {
    return { marks: [...marks], error: 'That player is already on the pitch.' }
  }
  if (marks.filter((mark) => mark.side === side).length >= SIDE_CAP) {
    return { marks: [...marks], error: 'That side already has 16 players. Remove one first.' }
  }
  const point = onBoard(at.x, at.z)
  return { marks: [...marks, { id, playerId, side, x: point.x, z: point.z }], error: null }
}

export function removePlayer(marks: readonly Mark[], id: string): Mark[] {
  return marks.filter((mark) => mark.id !== id)
}

export function movePlayer(marks: readonly Mark[], id: string, x: number, z: number): Mark[] {
  const point = onBoard(x, z)
  return marks.map((mark) => (mark.id === id ? { ...mark, x: point.x, z: point.z } : mark))
}

export function addArrow(arrows: readonly BoardArrow[], arrow: BoardArrow): BoardArrow[] {
  const from = onBoard(arrow.x1, arrow.z1)
  const to = onBoard(arrow.x2, arrow.z2)
  return [...arrows, { ...arrow, x1: from.x, z1: from.z, x2: to.x, z2: to.z }]
}

/** A placed pass or run stays attached to the player who owns that end. */
export function arrowsAfterMove(
  arrows: readonly BoardArrow[],
  id: string,
  before: { x: number; z: number },
  after: { x: number; z: number },
): BoardArrow[] {
  const dx = after.x - before.x
  const dz = after.z - before.z
  if (dx === 0 && dz === 0) return arrows.map((arrow) => ({ ...arrow }))
  return arrows.map((arrow) => {
    const starts = arrow.fromId === id
    const ends = arrow.toId === id
    if (!starts && !ends) return arrow
    const next = { ...arrow }
    if (starts) {
      const point = onBoard(arrow.x1 + dx, arrow.z1 + dz)
      next.x1 = point.x
      next.z1 = point.z
    }
    if (ends) {
      const point = onBoard(arrow.x2 + dx, arrow.z2 + dz)
      next.x2 = point.x
      next.z2 = point.z
    }
    return next
  })
}

const END_REACH = 0.75

/** Taking a player off lifts the passes and runs that name them. */
export function arrowsAfterRemove(arrows: readonly BoardArrow[], mark: Mark): BoardArrow[] {
  return arrows.filter((arrow) => {
    if (arrow.fromId === mark.id || arrow.toId === mark.id) return false
    if (arrow.fromId || arrow.toId) return true
    const near = (x: number, z: number) => Math.hypot(x - mark.x, z - mark.z) < END_REACH
    return !(near(arrow.x1, arrow.z1) || near(arrow.x2, arrow.z2))
  })
}

export function removeArrow(arrows: readonly BoardArrow[], id: string): BoardArrow[] {
  return arrows.filter((arrow) => arrow.id !== id)
}

export function togglePress(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
}

/** The penalty area the side attacks. Home attacks −z, which is the top of the board. */
export function zoneRect(side: Side): { x: number; y: number; w: number; h: number } {
  const w = PITCH.penaltyWidth
  const h = PITCH.penaltyDepth
  const y = side === 'home' ? -HALF_LENGTH : HALF_LENGTH - h
  return { x: -w / 2, y, w, h }
}

/**
 * A line between each side's players, the shortest set that joins them.
 * It is the board you placed, not a tracked passing network.
 */
export function shapeLinks(marks: readonly Mark[]): { side: Side; x1: number; z1: number; x2: number; z2: number }[] {
  const links: { side: Side; x1: number; z1: number; x2: number; z2: number }[] = []
  for (const side of ['home', 'away'] as const) {
    const group = marks.filter((mark) => mark.side === side)
    if (group.length < 2) continue
    const edges: { i: number; j: number; d: number }[] = []
    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        edges.push({ i, j, d: Math.hypot(group[i].x - group[j].x, group[i].z - group[j].z) })
      }
    }
    edges.sort((a, b) => a.d - b.d)
    const parent = group.map((_, index) => index)
    const find = (index: number): number => (parent[index] === index ? index : (parent[index] = find(parent[index])))
    let used = 0
    for (const edge of edges) {
      const a = find(edge.i)
      const b = find(edge.j)
      if (a === b) continue
      parent[a] = b
      const from = group[edge.i]
      const to = group[edge.j]
      links.push({ side, x1: from.x, z1: from.z, x2: to.x, z2: to.z })
      used += 1
      if (used === group.length - 1) break
    }
  }
  return links
}

type BoardState = {
  marks: Mark[]
  arrows: BoardArrow[]
  pressed: string[]
  ball: { x: number; z: number } | null
  selected: string | null
  tool: BoardTool
}

const EMPTY: BoardState = { marks: [], arrows: [], pressed: [], ball: null, selected: null, tool: 'move' }
let state: BoardState | null = null
const listeners = new Set<() => void>()

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function sanitizeMarks(raw: unknown): Mark[] {
  if (!Array.isArray(raw)) return []
  const marks: Mark[] = []
  const seen = new Set<string>()
  for (const row of raw) {
    if (!row || typeof row !== 'object') continue
    const mark = row as Partial<Mark>
    if (typeof mark.id !== 'string' || typeof mark.playerId !== 'string') continue
    if (mark.side !== 'home' && mark.side !== 'away') continue
    if (!finite(mark.x) || !finite(mark.z)) continue
    if (seen.has(mark.playerId)) continue
    if (marks.filter((item) => item.side === mark.side).length >= SIDE_CAP) continue
    seen.add(mark.playerId)
    const point = onBoard(mark.x, mark.z)
    marks.push({ id: mark.id, playerId: mark.playerId, side: mark.side, x: point.x, z: point.z })
  }
  return marks
}

function sanitizeArrows(raw: unknown): BoardArrow[] {
  if (!Array.isArray(raw)) return []
  const arrows: BoardArrow[] = []
  for (const row of raw) {
    if (!row || typeof row !== 'object') continue
    const arrow = row as Partial<BoardArrow>
    if (typeof arrow.id !== 'string') continue
    if (arrow.kind !== 'pass' && arrow.kind !== 'run') continue
    if (!finite(arrow.x1) || !finite(arrow.z1) || !finite(arrow.x2) || !finite(arrow.z2)) continue
    const from = onBoard(arrow.x1, arrow.z1)
    const to = onBoard(arrow.x2, arrow.z2)
    const fromId = typeof arrow.fromId === 'string' && arrow.fromId.length > 0 ? arrow.fromId : undefined
    const toId = typeof arrow.toId === 'string' && arrow.toId.length > 0 ? arrow.toId : undefined
    arrows.push({ id: arrow.id, kind: arrow.kind, x1: from.x, z1: from.z, x2: to.x, z2: to.z, fromId, toId })
    if (arrows.length >= 40) break
  }
  return arrows
}

function sanitizePressed(raw: unknown, marks: readonly Mark[]): string[] {
  if (!Array.isArray(raw)) return []
  const ids = new Set(marks.map((mark) => mark.id))
  const pressed: string[] = []
  for (const id of raw) {
    if (typeof id !== 'string' || !ids.has(id) || pressed.includes(id)) continue
    pressed.push(id)
    if (pressed.length >= SIDE_CAP * 2) break
  }
  return pressed
}

function sanitizeBall(raw: unknown): { x: number; z: number } | null {
  if (!raw || typeof raw !== 'object') return null
  const ball = raw as { x?: unknown; z?: unknown }
  if (!finite(ball.x) || !finite(ball.z)) return null
  return onBoard(ball.x, ball.z)
}

function load(): Pick<BoardState, 'marks' | 'arrows' | 'pressed' | 'ball'> {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { marks: [], arrows: [], pressed: [], ball: null }
    const parsed = JSON.parse(raw) as { marks?: unknown; arrows?: unknown; pressed?: unknown; ball?: unknown }
    const marks = sanitizeMarks(parsed.marks)
    return {
      marks,
      arrows: sanitizeArrows(parsed.arrows),
      pressed: sanitizePressed(parsed.pressed, marks),
      ball: sanitizeBall(parsed.ball),
    }
  } catch {
    return { marks: [], arrows: [], pressed: [], ball: null }
  }
}

function persist(next: BoardState) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ marks: next.marks, arrows: next.arrows, pressed: next.pressed, ball: next.ball }))
  } catch {
    /* The board still works for this visit. */
  }
}

function read(): BoardState {
  if (!state) state = { ...EMPTY, ...load() }
  return state
}

function commit(next: BoardState) {
  state = next
  persist(next)
  for (const listener of listeners) listener()
}

export function getBoard(): BoardState {
  return read()
}

export function subscribeBoard(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useBoard(): BoardState {
  return useSyncExternalStore(subscribeBoard, getBoard, () => EMPTY)
}

export const board = {
  setTool(tool: BoardTool) {
    commit({ ...read(), tool })
  },
  select(id: string | null) {
    commit({ ...read(), selected: id })
  },
  add(playerId: string, side: Side, at: { x: number; z: number }, id: string): string | null {
    const current = read()
    const next = addPlayer(current.marks, playerId, side, at, id)
    if (next.error) return next.error
    commit({ ...current, marks: next.marks, selected: id })
    return null
  },
  move(id: string, x: number, z: number) {
    const current = read()
    const mark = current.marks.find((item) => item.id === id)
    if (!mark) return
    const point = onBoard(x, z)
    commit({
      ...current,
      marks: movePlayer(current.marks, id, point.x, point.z),
      arrows: arrowsAfterMove(current.arrows, id, mark, point),
    })
  },
  remove(id: string) {
    const current = read()
    const mark = current.marks.find((item) => item.id === id)
    commit({
      ...current,
      marks: removePlayer(current.marks, id),
      arrows: mark ? arrowsAfterRemove(current.arrows, mark) : current.arrows,
      pressed: current.pressed.filter((item) => item !== id),
      selected: current.selected === id ? null : current.selected,
    })
  },
  lift(id: string) {
    const current = read()
    commit({
      ...current,
      arrows: removeArrow(current.arrows, id),
      selected: current.selected === id ? null : current.selected,
    })
  },
  arrow(arrow: BoardArrow) {
    const current = read()
    commit({ ...current, arrows: addArrow(current.arrows, arrow), selected: arrow.id })
  },
  press(id: string) {
    const current = read()
    if (!current.marks.some((mark) => mark.id === id)) return
    commit({ ...current, pressed: togglePress(current.pressed, id), selected: id })
  },
  setBall(x: number, z: number) {
    const current = read()
    commit({ ...current, ball: onBoard(x, z) })
  },
  clear() {
    commit({ ...read(), marks: [], arrows: [], pressed: [], ball: null, selected: null })
  },
}

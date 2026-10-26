import { useSyncExternalStore } from 'react'
import { PRESETS, sanitizeConfig, type BallConfig } from './ball.ts'
import { HALF_LENGTH, HALF_WIDTH } from './laws.ts'
import { DEFAULT_CLUB, DEFAULT_LEAGUE, MANAGERS, REFEREES } from './match.ts'
import {
  DEFAULT_RIVALS,
  DEFAULT_SQUAD,
  FORMATIONS,
  fillXI,
  loanError,
  marketPlayers,
  matchAwards,
  playerById,
  squadError,
  transferError,
  loanFee,
  type FormationId,
  type Rival,
  type ShotResult,
} from './squad.ts'

export type PitchView = 'board' | 'orbit'
export type Pace = 'walk' | 'sprint'
export type CrowdBed = 'off' | 'home' | 'away' | 'crowd'
export type CardMark = 'yellow' | 'red'

type State = {
  formation: FormationId
  squadIds: string[]
  xiIds: string[]
  captainId: string
  points: Record<string, number>
  muted: boolean
  ball: BallConfig
  lastMatch: string | null
  settled: boolean
  placements: Record<string, { x: number; z: number }>
  clubName: string
  leagueName: string
  rivals: Rival[]
  view: PitchView
  play: boolean
  pace: Pace
  loft: boolean
  possessorId: string | null
  managerId: string
  managerName: string
  holds: string[]
  loans: Record<string, number>
  cards: Record<string, CardMark>
  refereeId: string
  crowd: CrowdBed
}

const KEY = 'northstand.fantasy.v1'

function fresh(): State {
  const squadIds = [...DEFAULT_SQUAD]
  const formation: FormationId = '4-3-3'
  const xiIds = fillXI(squadIds, formation)
  const points: Record<string, number> = {}
  for (const id of squadIds) points[id] = playerById(id).gw
  return {
    formation,
    squadIds,
    xiIds,
    captainId: 'quinn',
    points,
    muted: false,
    ball: { ...PRESETS[0] },
    lastMatch: null,
    settled: false,
    placements: {},
    clubName: DEFAULT_CLUB,
    leagueName: DEFAULT_LEAGUE,
    rivals: DEFAULT_RIVALS.map((row) => ({ ...row })),
    view: 'board',
    play: false,
    pace: 'walk',
    loft: false,
    possessorId: null,
    managerId: MANAGERS[0].id,
    managerName: MANAGERS[0].name,
    holds: [],
    loans: {},
    cards: {},
    refereeId: REFEREES[0].id,
    crowd: 'off',
  }
}

function clipName(value: unknown, max = 32): string | null {
  if (typeof value !== 'string') return null
  const name = value.replace(/\s+/g, ' ').trim().slice(0, max)
  return name.length >= 2 ? name : null
}

function onPitch(x: number, z: number): { x: number; z: number } {
  return {
    x: Math.min(HALF_WIDTH - 1.2, Math.max(-HALF_WIDTH + 1.2, x)),
    z: Math.min(HALF_LENGTH - 1.2, Math.max(-HALF_LENGTH + 1.2, z)),
  }
}

function readRivals(value: unknown): Rival[] {
  if (!Array.isArray(value)) return DEFAULT_RIVALS.map((row) => ({ ...row }))
  const rows: Rival[] = []
  for (const row of value) {
    if (!row || typeof row !== 'object') continue
    const id = clipName((row as { id?: unknown }).id, 24)
    const name = clipName((row as { name?: unknown }).name)
    const points = (row as { points?: unknown }).points
    if (!id || !name || typeof points !== 'number' || !Number.isFinite(points)) continue
    rows.push({ id, name, points: Math.max(0, Math.min(999, Math.round(points))) })
  }
  return rows.length ? rows.slice(0, 8) : DEFAULT_RIVALS.map((row) => ({ ...row }))
}

function readLoans(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object') return {}
  const loans: Record<string, number> = {}
  for (const [id, fee] of Object.entries(value)) {
    if (typeof fee === 'number' && Number.isFinite(fee) && fee >= 0 && fee <= 1000) loans[id] = Math.round(fee)
  }
  return loans
}

function readCards(value: unknown): Record<string, CardMark> {
  if (!value || typeof value !== 'object') return {}
  const cards: Record<string, CardMark> = {}
  for (const [id, colour] of Object.entries(value)) {
    if (colour === 'yellow' || colour === 'red') cards[id] = colour
  }
  return cards
}

function readPlacements(value: unknown): Record<string, { x: number; z: number }> {
  if (!value || typeof value !== 'object') return {}
  const placements: Record<string, { x: number; z: number }> = {}
  for (const [id, point] of Object.entries(value)) {
    if (!point || typeof point !== 'object') continue
    const x = (point as { x?: unknown }).x
    const z = (point as { z?: unknown }).z
    if (typeof x === 'number' && typeof z === 'number' && Number.isFinite(x) && Number.isFinite(z)) {
      placements[id] = onPitch(x, z)
    }
  }
  return placements
}

let state: State = load()
const listeners = new Set<() => void>()

function load(): State {
  const base = fresh()
  try {
    if (typeof localStorage === 'undefined') return base
    const raw = localStorage.getItem(KEY)
    if (!raw) return base
    const parsed = JSON.parse(raw) as Partial<State>
    const formation: FormationId =
      parsed.formation === '4-4-2' || parsed.formation === '3-5-2' || parsed.formation === '4-3-3'
        ? parsed.formation
        : '4-3-3'
    const squadIds = Array.isArray(parsed.squadIds) ? parsed.squadIds.filter((id) => typeof id === 'string') : base.squadIds
    const xiIds = fillXI(squadIds, formation, Array.isArray(parsed.xiIds) ? parsed.xiIds : [])
    if (xiIds.length !== 11) return base
    const captainId = xiIds.includes(parsed.captainId ?? '') ? (parsed.captainId as string) : xiIds[10]
    const points = { ...base.points }
    if (parsed.points && typeof parsed.points === 'object') {
      for (const id of Object.keys(parsed.points)) {
        const value = parsed.points[id]
        if (typeof value === 'number' && Number.isFinite(value)) points[id] = Math.max(0, Math.round(value))
      }
    }
    const loans = readLoans(parsed.loans)
    if (squadError(squadIds, loans)) return base
    const cards = readCards(parsed.cards)
    const possessorId =
      typeof parsed.possessorId === 'string' && xiIds.includes(parsed.possessorId) && cards[parsed.possessorId] !== 'red'
        ? parsed.possessorId
        : null
    const managerId = MANAGERS.some((row) => row.id === parsed.managerId) ? (parsed.managerId as string) : base.managerId
    const refereeId = REFEREES.some((row) => row.id === parsed.refereeId) ? (parsed.refereeId as string) : base.refereeId
    return {
      formation,
      squadIds,
      xiIds,
      captainId,
      points,
      muted: Boolean(parsed.muted),
      ball: sanitizeConfig(parsed.ball),
      lastMatch: typeof parsed.lastMatch === 'string' ? parsed.lastMatch.slice(0, 180) : null,
      settled: Boolean(parsed.settled),
      placements: readPlacements(parsed.placements),
      clubName: clipName(parsed.clubName) ?? base.clubName,
      leagueName: clipName(parsed.leagueName) ?? base.leagueName,
      rivals: readRivals(parsed.rivals),
      view: parsed.view === 'orbit' ? 'orbit' : 'board',
      play: Boolean(parsed.play),
      pace: parsed.pace === 'sprint' ? 'sprint' : 'walk',
      loft: Boolean(parsed.loft),
      possessorId,
      managerId,
      managerName: clipName(parsed.managerName, 40) ?? MANAGERS.find((row) => row.id === managerId)?.name ?? base.managerName,
      holds: Array.isArray(parsed.holds) ? parsed.holds.filter((id): id is string => typeof id === 'string' && squadIds.includes(id)).slice(0, 15) : [],
      loans,
      cards,
      refereeId,
      crowd: parsed.crowd === 'home' || parsed.crowd === 'away' || parsed.crowd === 'crowd' ? parsed.crowd : 'off',
    }
  } catch {
    return base
  }
}

function emit() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    /* The side still works for this visit if storage is blocked. */
  }
  for (const listener of listeners) listener()
}

function replacePlayer(outId: string, inId: string, loans: Record<string, number>): State {
  const squadIds = state.squadIds.map((id) => (id === outId ? inId : id))
  const xiIds = state.xiIds.map((id) => (id === outId ? inId : id))
  const filled = xiIds.every((id, index) => playerById(id).pos === FORMATIONS[state.formation][index])
    ? xiIds
    : fillXI(squadIds, state.formation, xiIds.map((id) => (id === inId ? '' : id)))
  const captainId = filled.includes(state.captainId) ? state.captainId : filled.find((id) => playerById(id).pos === 'FWD') ?? filled[0]
  const points = { ...state.points }
  if (points[inId] === undefined) points[inId] = playerById(inId).gw
  const cards = { ...state.cards }
  delete cards[outId]
  return {
    ...state,
    squadIds,
    xiIds: filled,
    captainId,
    points,
    loans,
    cards,
    holds: state.holds.filter((id) => id !== outId),
    possessorId: state.possessorId === outId ? null : state.possessorId,
  }
}

function commit(next: State, save = true) {
  state = next
  if (save) emit()
  else for (const listener of listeners) listener()
}

export const store = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  setFormation(formation: FormationId) {
    const xiIds = fillXI(state.squadIds, formation, state.xiIds)
    if (xiIds.length !== FORMATIONS[formation].length) return
    const captainId = xiIds.includes(state.captainId) ? state.captainId : xiIds.find((id) => playerById(id).pos === 'FWD') ?? xiIds[0]
    commit({ ...state, formation, xiIds, captainId, placements: {} })
  },
  setPlacement(id: string, x: number, z: number, save = true) {
    if (!state.xiIds.includes(id)) return
    commit({ ...state, placements: { ...state.placements, [id]: onPitch(x, z) } }, save)
  },
  resetPlacements() {
    commit({ ...state, placements: {} })
  },
  /** Swap the Night League side for a legal live squad. Keeps a side that is already on the feed. */
  adoptLiveSquad(squadIds: string[]) {
    const known = new Set(marketPlayers().map((player) => player.id))
    const already =
      state.squadIds.length === 15 &&
      state.squadIds.every((id) => known.has(id)) &&
      state.squadIds.some((id) => id.startsWith('fpl-') || id.startsWith('sdb-')) &&
      !squadError(state.squadIds)
    if (already) return
    if (squadError(squadIds)) return
    const xiIds = fillXI(squadIds, state.formation)
    if (xiIds.length !== 11) return
    const points: Record<string, number> = {}
    for (const id of squadIds) points[id] = playerById(id).gw
    const captainId = xiIds.find((id) => playerById(id).pos === 'FWD') ?? xiIds[0]
    commit({
      ...state,
      squadIds,
      xiIds,
      captainId,
      points,
      placements: {},
      settled: false,
      lastMatch: null,
      cards: {},
      holds: [],
      loans: {},
      possessorId: null,
    })
  },
  setCaptain(id: string) {
    if (!state.xiIds.includes(id)) return
    commit({ ...state, captainId: id })
  },
  /** Swap a starter with a squad player who fits that slot. Returns an error, or null. */
  swap(outId: string, inId: string): string | null {
    const index = state.xiIds.indexOf(outId)
    if (index < 0) return 'Choose a starter to take off.'
    if (!state.squadIds.includes(inId) || state.xiIds.includes(inId)) return 'Pick a player from your bench.'
    if (playerById(inId).pos !== FORMATIONS[state.formation][index]) {
      return `${playerById(inId).name} does not play ${FORMATIONS[state.formation][index]}.`
    }
    const xiIds = state.xiIds.slice()
    xiIds[index] = inId
    const captainId = xiIds.includes(state.captainId) ? state.captainId : inId
    commit({ ...state, xiIds, captainId })
    return null
  },
  transfer(outId: string, inId: string): string | null {
    if (state.holds.includes(outId)) return `${playerById(outId).name} is on hold.`
    const error = transferError(state.squadIds, outId, inId, state.loans)
    if (error) return error
    const loans = { ...state.loans }
    delete loans[outId]
    commit(replacePlayer(outId, inId, loans))
    return null
  },
  /** Bring a player in for the loan fee. The squad stays at 15. */
  loan(outId: string, inId: string): string | null {
    if (state.holds.includes(outId)) return `${playerById(outId).name} is on hold.`
    const error = loanError(state.squadIds, outId, inId, state.loans)
    if (error) return error
    const loans = { ...state.loans }
    delete loans[outId]
    loans[inId] = loanFee(playerById(inId).price)
    commit(replacePlayer(outId, inId, loans))
    return null
  },
  hold(id: string) {
    if (!state.squadIds.includes(id)) return
    const holds = state.holds.includes(id) ? state.holds.filter((item) => item !== id) : [...state.holds, id]
    commit({ ...state, holds })
  },
  setClubName(name: string): boolean {
    const next = clipName(name)
    if (!next) return false
    commit({ ...state, clubName: next })
    return true
  },
  setLeagueName(name: string): boolean {
    const next = clipName(name)
    if (!next) return false
    commit({ ...state, leagueName: next })
    return true
  },
  setRival(id: string, patch: { name?: string; points?: number }): boolean {
    const rows = state.rivals.map((row) => {
      if (row.id !== id) return row
      const name = patch.name === undefined ? row.name : clipName(patch.name)
      if (!name) return row
      const points =
        patch.points === undefined || !Number.isFinite(patch.points) ? row.points : Math.max(0, Math.min(999, Math.round(patch.points)))
      return { ...row, name, points }
    })
    if (rows.every((row, index) => row.name === state.rivals[index].name && row.points === state.rivals[index].points)) {
      return patch.name === undefined
    }
    commit({ ...state, rivals: rows })
    return rows.some((row) => row.id === id && (patch.name === undefined || row.name === clipName(patch.name)))
  },
  addRival() {
    if (state.rivals.length >= 8) return
    const id = `side-${Math.random().toString(36).slice(2, 8)}`
    commit({ ...state, rivals: [...state.rivals, { id, name: 'New side', points: 300 }] })
  },
  removeRival(id: string) {
    if (state.rivals.length <= 1) return
    commit({ ...state, rivals: state.rivals.filter((row) => row.id !== id) })
  },
  setView(view: PitchView) {
    commit({ ...state, view })
  },
  setPlay(play: boolean) {
    let possessorId = state.possessorId
    if (play && (!possessorId || !state.xiIds.includes(possessorId) || state.cards[possessorId] === 'red')) {
      possessorId = state.xiIds.find((id) => state.cards[id] !== 'red' && playerById(id).pos !== 'GK') ?? state.xiIds[0]
    }
    commit({ ...state, play, possessorId })
  },
  setPace(pace: Pace) {
    commit({ ...state, pace })
  },
  setLoft(loft: boolean) {
    commit({ ...state, loft })
  },
  setPossessor(id: string | null) {
    if (id && (!state.xiIds.includes(id) || state.cards[id] === 'red')) return
    commit({ ...state, possessorId: id })
  },
  setManager(id: string) {
    const manager = MANAGERS.find((row) => row.id === id)
    if (!manager) return
    commit({ ...state, managerId: manager.id, managerName: manager.name })
  },
  renameManager(name: string): boolean {
    const next = clipName(name, 40)
    if (!next) return false
    commit({ ...state, managerName: next })
    return true
  },
  setReferee(id: string) {
    if (!REFEREES.some((row) => row.id === id)) return
    commit({ ...state, refereeId: id })
  },
  setCrowd(crowd: CrowdBed) {
    commit({ ...state, crowd })
  },
  /** Yellow stays on. Red tries to bring on the same position from the bench. */
  showCard(id: string, colour: CardMark): string {
    if (!state.squadIds.includes(id)) return 'Pick a player in the squad.'
    const name = playerById(id).name
    const cards = { ...state.cards, [id]: colour }
    if (colour === 'yellow') {
      commit({ ...state, cards })
      return `Yellow card. ${name} is cautioned.`
    }
    let xiIds = state.xiIds
    let captainId = state.captainId
    let note = `Red card. ${name} is off.`
    const index = state.xiIds.indexOf(id)
    if (index >= 0) {
      const pos = FORMATIONS[state.formation][index]
      const sub = state.squadIds.find((other) => !state.xiIds.includes(other) && playerById(other).pos === pos && cards[other] !== 'red')
      if (sub) {
        xiIds = state.xiIds.slice()
        xiIds[index] = sub
        captainId = xiIds.includes(state.captainId) ? state.captainId : sub
        note = `Red card. ${name} is off. ${playerById(sub).name} comes on.`
      }
    }
    const possessorId = state.possessorId === id ? null : state.possessorId
    commit({ ...state, cards, xiIds, captainId, possessorId })
    return note
  },
  setBall(ball: BallConfig) {
    commit({ ...state, ball: sanitizeConfig(ball) })
  },
  setMuted(muted: boolean) {
    commit({ ...state, muted })
  },
  applyMatch(result: ShotResult, takerId: string): string {
    if (state.settled) return 'Friendly. This gameweek is already settled, so the score stays.'
    const awards = matchAwards(result, takerId, state.xiIds)
    const points = { ...state.points }
    for (const [id, n] of Object.entries(awards)) points[id] = (points[id] ?? 0) + n
    const taker = playerById(takerId)
    const gained = Object.values(awards).reduce((sum, n) => sum + n, 0)
    const lastMatch = `${labelResult(result)} ${taker.name.split(' ').slice(-1)[0]} and the side add ${gained}. The armband doubles the captain.`
    commit({ ...state, points, lastMatch, settled: true })
    return lastMatch
  },
  resetForTests() {
    commit(fresh())
  },
}

function labelResult(result: ShotResult): string {
  if (result === 'goal') return 'Goal.'
  if (result === 'saved') return 'Saved.'
  if (result === 'woodwork') return 'Woodwork.'
  if (result === 'wall') return 'Blocked.'
  if (result === 'wide') return 'Wide.'
  return 'Short.'
}

export function useStore(): State {
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}

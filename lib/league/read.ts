import type { Player } from './squad.ts'

/** A player needs two full matches before a gap is worth reading. */
export const GAP_MINUTES = 180

export const LENSES = [
  ['off', 'Off'],
  ['gap', 'Gap'],
  ['threat', 'Threat'],
  ['creativity', 'Creativity'],
  ['influence', 'Influence'],
  ['form', 'Form'],
] as const

export type Lens = (typeof LENSES)[number][0]

export const LENS_NOTE: Record<Lens, string> = {
  off: 'Off leaves the players clear. The list is still the season gap.',
  gap: 'The gap is goals and assists minus expected goals and expected assists. A plus is ahead of the chances. A minus is still owed. A player needs 180 minutes. This is a season count, not a place on the pitch.',
  threat: 'Threat is the index on the public Fantasy list. It is a season count, not where the player stood.',
  creativity: 'Creativity is the index on the public Fantasy list. It is a season count, not a pass map.',
  influence: 'Influence is the index on the public Fantasy list. It is a season count, not a touch map.',
  form: 'Form is the number published on the Fantasy list.',
}

/** Goals and assists minus expected goals and expected assists. */
export function attackGap(player: Player): number | null {
  if ((player.minutes ?? 0) < GAP_MINUTES) return null
  if (player.xg == null && player.xa == null) return null
  const returns = (player.goals ?? 0) + (player.assists ?? 0)
  const chances = (player.xg ?? 0) + (player.xa ?? 0)
  return Math.round((returns - chances) * 10) / 10
}

/** Goals conceded minus expected goals conceded. Positive means more went in. */
export function keepGap(player: Player): number | null {
  if (player.pos !== 'GK' && player.pos !== 'DEF') return null
  if ((player.minutes ?? 0) < GAP_MINUTES) return null
  if (player.xgc == null) return null
  return Math.round(((player.goalsConceded ?? 0) - player.xgc) * 10) / 10
}

export function lensNumber(player: Player, lens: Lens): number | null {
  if (lens === 'off') return null
  if (lens === 'gap') return attackGap(player)
  if (lens === 'threat') return player.threat ?? null
  if (lens === 'creativity') return player.creativity ?? null
  if (lens === 'influence') return player.influence ?? null
  const form = Number(player.form)
  if (!Number.isFinite(form) || (player.minutes ?? 0) <= 0) return null
  return form
}

export function formatLens(value: number, lens: Lens): string {
  if (lens === 'gap') {
    const rounded = Math.round(value * 10) / 10
    const body = Math.abs(rounded).toFixed(1)
    if (rounded > 0) return `+${body}`
    if (rounded < 0) return `-${body}`
    return '0.0'
  }
  if (lens === 'form') return value.toFixed(1)
  if (Math.abs(value) >= 100) return String(Math.round(value))
  return value.toFixed(1)
}

export function readSign(lens: Lens, value: number): 'up' | 'down' | 'flat' {
  if (lens !== 'gap') return 'flat'
  if (value > 0.05) return 'up'
  if (value < -0.05) return 'down'
  return 'flat'
}

export function gapSentence(player: Player): string | null {
  const gap = attackGap(player)
  if (gap == null) {
    const minutes = player.minutes ?? 0
    if (minutes > 0 && minutes < GAP_MINUTES) return `${minutes} minutes this season. The gap starts at 180.`
    return null
  }
  const goals = player.goals ?? 0
  const assists = player.assists ?? 0
  const xg = player.xg ?? 0
  const xa = player.xa ?? 0
  const place =
    gap > 0.05
      ? `${formatLens(gap, 'gap')} ahead of the chances`
      : gap < -0.05
        ? `${formatLens(gap, 'gap').slice(1)} still owed by the chances`
        : 'level with the chances'
  return `${place}. ${goals} goals and ${assists} assists from ${xg.toFixed(2)} expected goals and ${xa.toFixed(2)} expected assists.`
}

export function keepSentence(player: Player): string | null {
  const gap = keepGap(player)
  if (gap == null) return null
  if (gap > 0.05) return `Conceded ${gap.toFixed(1)} more than the expected goals against them.`
  if (gap < -0.05) return `Kept out ${Math.abs(gap).toFixed(1)} more than the expected goals against them.`
  return 'Level with the expected goals against them.'
}

export type ReadRow = {
  id: string
  name: string
  pos: Player['pos']
  club: string
  value: number
  label: string
}

export function rankRead(players: readonly Player[], lens: Exclude<Lens, 'off'>): ReadRow[] {
  const rows: ReadRow[] = []
  for (const player of players) {
    const value = lensNumber(player, lens)
    if (value == null) continue
    rows.push({
      id: player.id,
      name: player.name,
      pos: player.pos,
      club: player.club,
      value,
      label: formatLens(value, lens),
    })
  }
  rows.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
  return rows
}

/** The high and low season gap inside one squad. */
export function squadCall(players: readonly Player[]): string | null {
  const rows = rankRead(players, 'gap')
  const high = rows[0]
  const low = rows[rows.length - 1]
  if (!high || !low) return null
  if (high.id === low.id) return `${high.name} is ${high.label} on the season gap.`
  return `${high.name} is the high mark at ${high.label}. ${low.name} is the low mark at ${low.label}.`
}

/** High and low for the lens on screen. Gap keeps the season-gap wording. */
export function lensCall(players: readonly Player[], lens: Exclude<Lens, 'off'>): string | null {
  if (lens === 'gap') return squadCall(players)
  const rows = rankRead(players, lens)
  const high = rows[0]
  const low = rows[rows.length - 1]
  if (!high || !low) return null
  if (high.id === low.id) return `${high.name} is ${high.label} on ${lens}.`
  return `${high.name} is the high mark at ${high.label}. ${low.name} is the low mark at ${low.label}.`
}

import type { MatchAction } from './replay.ts'
import { actionLabel } from './replay.ts'

/** The public Fantasy list publishes a club code. The emblem is that code on the same Premier League host as the portraits. */
export function premierBadge(code: unknown): string | null {
  if (typeof code !== 'number' || !Number.isInteger(code) || code < 1 || code > 9999) return null
  return `https://resources.premierleague.com/premierleague/badges/70/t${code}.png`
}

export function httpsPhoto(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('https://')) return null
  return value
}

export function teamByShort(
  teams: readonly { short: string; name: string; badge?: string | null }[],
  short: string,
): { name: string; short: string; badge: string | null } {
  const team = teams.find((item) => item.short === short)
  return { name: team?.name ?? short, short, badge: httpsPhoto(team?.badge) }
}

export type ReadingAction = {
  key: string
  label: string
  side: 'home' | 'away'
  name: string
  photo: string | null
}

/** A fixture action, named from the squad list. A missing name stays missing. */
export function readingActions(
  actions: readonly MatchAction[],
  lookup: (element: number) => { name: string; photo?: string | null } | null,
): ReadingAction[] {
  return actions.map((action, index) => {
    const player = lookup(action.element)
    return {
      key: `${action.side}-${action.kind}-${action.element}-${index}`,
      label: actionLabel(action),
      side: action.side,
      name: player?.name ?? 'Named on the fixture, missing from the squad list.',
      photo: httpsPhoto(player?.photo),
    }
  })
}

export type ActionKind =
  | 'goal'
  | 'assist'
  | 'own goal'
  | 'penalty save'
  | 'penalty miss'
  | 'yellow card'
  | 'red card'
  | 'save'

export type MatchAction = {
  kind: ActionKind
  side: 'home' | 'away'
  element: number
  /** How many the feed recorded. Saves stay one step. Goals and cards are split one each. */
  count: number
}

const KINDS: Record<string, ActionKind> = {
  goals_scored: 'goal',
  assists: 'assist',
  own_goals: 'own goal',
  penalties_saved: 'penalty save',
  penalties_missed: 'penalty miss',
  yellow_cards: 'yellow card',
  red_cards: 'red card',
  saves: 'save',
}

type StatRow = { element?: number; value?: number }
type StatBlock = { identifier?: string; h?: StatRow[]; a?: StatRow[] }

/** The public fixture list names the action and the player. It does not name the minute. */
export function actionsFromStats(stats: readonly StatBlock[] | null | undefined): MatchAction[] {
  const actions: MatchAction[] = []
  for (const block of stats ?? []) {
    const kind = KINDS[block.identifier ?? '']
    if (!kind) continue
    for (const side of ['home', 'away'] as const) {
      const rows = side === 'home' ? block.h : block.a
      for (const row of rows ?? []) {
        const element = row.element
        const value = row.value
        if (typeof element !== 'number' || !Number.isFinite(element)) continue
        if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue
        const count = Math.max(1, Math.round(value))
        if (kind === 'save') {
          actions.push({ kind, side, element, count })
          continue
        }
        for (let step = 0; step < count; step += 1) actions.push({ kind, side, element, count: 1 })
      }
    }
  }
  return actions
}

export function actionLabel(action: MatchAction): string {
  if (action.kind === 'save' && action.count > 1) return `${action.count} saves`
  return action.kind
}

export function clockLabel(minutes: number, started: boolean, finished: boolean): string {
  if (!started) return 'Not started'
  if (finished) return `Full time · ${minutes} minutes`
  return `Live · ${minutes} minutes`
}

/** The score the fixture list published. A blank score stays “v”. */
export function scoreMark(home: number | null, away: number | null, started: boolean, finished: boolean): string {
  if ((started || finished) && home != null && away != null) return `${home}–${away}`
  return 'v'
}

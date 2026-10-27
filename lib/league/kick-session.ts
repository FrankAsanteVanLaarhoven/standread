import type { ShotResult } from './flight.ts'

/** Match scores the gameweek once. Training and recovery only practise the flight. */
export type KickSession = 'match' | 'training' | 'recovery'

/**
 * A practice sentence. It names the flight-model result and does not award points.
 * Recovery is rest between those kicks. It is not a fitness measurement.
 */
export function practiceLine(session: Exclude<KickSession, 'match'>, spotLabel: string, taker: string, result: ShotResult): string {
  if (session === 'training') {
    return `Training. ${taker} from ${spotLabel}. The flight model reads ${result}. The gameweek stays.`
  }
  return `Recovery. ${taker} practised ${spotLabel}. The flight model reads ${result}. The score stays, and this is not a fitness number.`
}

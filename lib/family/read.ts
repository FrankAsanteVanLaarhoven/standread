import { hypothesisLine, hypothesise, tableFromResults, type SideRecord } from '../league/ledger.ts'
import type { FeedFixture } from '../league/live.ts'
import { clockLabel, scoreMark } from '../league/replay.ts'

export type FixtureKind = 'published' | 'unpublished' | 'hypothesis'

export type FixtureRead = {
  mark: string
  clock: string
  kind: FixtureKind
  line: string
}

/** The match as read. A hypothesis is only offered before kickoff. */
export function fixtureRead(fixture: FeedFixture, table: Map<string, SideRecord>): FixtureRead {
  const clock = clockLabel(fixture.minutes, fixture.started, fixture.finished)
  const mark = scoreMark(fixture.homeScore, fixture.awayScore, fixture.started, fixture.finished)
  if (!fixture.started && !fixture.finished) {
    const call = hypothesise(fixture.home, fixture.away, table)
    return {
      mark,
      clock,
      kind: 'hypothesis',
      line: `Hypothesis from results so far. ${hypothesisLine(call)}. Not a bookmaker price.`,
    }
  }
  if (mark === 'v') {
    return {
      mark,
      clock,
      kind: 'unpublished',
      line: 'The list has not published a score.',
    }
  }
  return { mark, clock, kind: 'published', line: 'Published score.' }
}

/** The short line on a match row. The longer reading stays in the popup. */
export function fixtureStatus(kind: FixtureKind): string {
  if (kind === 'published') return 'Published score.'
  if (kind === 'hypothesis') return 'Hypothesis before kickoff.'
  return 'The list has not published a score.'
}

export function programmeTable(fixtures: readonly FeedFixture[]): Map<string, SideRecord> {
  return tableFromResults(fixtures)
}

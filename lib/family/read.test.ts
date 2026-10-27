import assert from 'node:assert/strict'
import { test } from 'node:test'
import { programmeTable, fixtureRead, fixtureStatus } from './read.ts'
import type { FeedFixture } from '../league/live.ts'

function kick(patch: Partial<FeedFixture>): FeedFixture {
  return {
    id: 1,
    home: 'ARS',
    away: 'EVE',
    homeScore: null,
    awayScore: null,
    kickoff: '2026-10-26T15:00:00Z',
    started: false,
    finished: false,
    minutes: 0,
    actions: [],
    ...patch,
  }
}

test('a started match with no score stays v', () => {
  const read = fixtureRead(kick({ started: true, minutes: 12 }), programmeTable([]))
  assert.equal(read.mark, 'v')
  assert.equal(read.kind, 'unpublished')
  assert.match(read.line, /not published/i)
})

test('a finished score is the published score', () => {
  const read = fixtureRead(
    kick({ started: true, finished: true, minutes: 90, homeScore: 2, awayScore: 0 }),
    programmeTable([]),
  )
  assert.equal(read.mark, '2–0')
  assert.equal(read.kind, 'published')
})

test('the row status stays short', () => {
  assert.equal(fixtureStatus('published'), 'Published score.')
  assert.equal(fixtureStatus('hypothesis'), 'Hypothesis before kickoff.')
  assert.equal(fixtureStatus('unpublished'), 'The list has not published a score.')
})

test('a hypothesis is only offered before kickoff', () => {
  const read = fixtureRead(kick({}), programmeTable([]))
  assert.equal(read.kind, 'hypothesis')
  assert.equal(read.mark, 'v')
  assert.match(read.line, /Hypothesis from results so far/)
  assert.match(read.line, /Not a bookmaker price/)
})

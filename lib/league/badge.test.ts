import assert from 'node:assert/strict'
import { test } from 'node:test'
import { httpsPhoto, premierBadge, readingActions, teamByShort } from './badge.ts'
import { mapFpl } from './live.ts'

test('a club code becomes the public emblem', () => {
  assert.equal(premierBadge(3), 'https://resources.premierleague.com/premierleague/badges/70/t3.png')
  assert.equal(premierBadge(0), null)
  assert.equal(premierBadge(1.5), null)
  assert.equal(premierBadge('3'), null)
  assert.equal(premierBadge(10000), null)
})

test('a portrait is used only from https', () => {
  assert.equal(httpsPhoto('https://resources.premierleague.com/portrait.png'), 'https://resources.premierleague.com/portrait.png')
  assert.equal(httpsPhoto('http://example.com/a.png'), null)
  assert.equal(httpsPhoto(''), null)
  assert.equal(httpsPhoto(null), null)
})

test('mapFpl keeps the emblem beside the club', () => {
  const mapped = mapFpl({
    teams: [
      { id: 1, name: 'Arsenal', short_name: 'ARS', code: 3 },
      { id: 2, name: 'Everton', short_name: 'EVE' },
    ],
    elements: [],
  })
  assert.equal(mapped.teams[0]?.badge, 'https://resources.premierleague.com/premierleague/badges/70/t3.png')
  assert.equal(mapped.teams[1]?.badge, null)
  assert.deepEqual(teamByShort(mapped.teams, 'ARS'), {
    name: 'Arsenal',
    short: 'ARS',
    badge: 'https://resources.premierleague.com/premierleague/badges/70/t3.png',
  })
  assert.equal(teamByShort(mapped.teams, 'EVE').badge, null)
  assert.equal(teamByShort(mapped.teams, 'XXX').name, 'XXX')
})

test('a fixture action uses the squad name and drops a non-https portrait', () => {
  const rows = readingActions(
    [{ kind: 'goal', side: 'home', element: 12, count: 1 }],
    (element) => (element === 12 ? { name: 'Bukayo Saka', photo: 'http://example.com/saka.png' } : null),
  )
  assert.equal(rows[0]?.name, 'Bukayo Saka')
  assert.equal(rows[0]?.label, 'goal')
  assert.equal(rows[0]?.photo, null)
  const missing = readingActions([{ kind: 'yellow card', side: 'away', element: 99, count: 1 }], () => null)
  assert.match(missing[0]?.name ?? '', /missing from the squad list/)
})

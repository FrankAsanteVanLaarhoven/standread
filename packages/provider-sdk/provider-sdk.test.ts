import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assertNotSyntheticForProduction,
  computeIdempotenceKey,
  createProviderRegistry,
} from './index.ts'

test('provider registry registers all 9 providers and commercial adapters fail closed without keys', async () => {
  const providers = createProviderRegistry()
  assert.equal(providers.length, 9)
  const ids = providers.map((p) => p.id)
  for (const expected of ['thesportsdb', 'sportmonks', 'statsbomb', 'skillcorner', 'opta', 'football-data', 'api-football', 'wyscout', 'soccernet']) {
    assert.ok(ids.includes(expected), `missing ${expected}`)
  }
  const wyscout = providers.find((p) => p.id === 'wyscout')!
  const wyscoutHealth = await wyscout.healthCheck()
  assert.equal(wyscoutHealth.ok, false)
  assert.match(wyscoutHealth.message, /Fail-closed/)
  const opta = providers.find((p) => p.id === 'opta')!
  const optaHealth = await opta.healthCheck()
  assert.equal(optaHealth.ok, false)
  assert.match(optaHealth.message, /Fail-closed/)
})

test('idempotence key is deterministic and synthetic records are rejected from production intelligence', () => {
  const k1 = computeIdempotenceKey('sportmonks', 'fx-100', 1, { score: [1, 0] })
  const k2 = computeIdempotenceKey('sportmonks', 'fx-100', 1, { score: [1, 0] })
  const k3 = computeIdempotenceKey('sportmonks', 'fx-100', 2, { score: [2, 0] })
  assert.equal(k1, k2)
  assert.notEqual(k1, k3)

  assert.throws(() => assertNotSyntheticForProduction({
    canonicalId: 'sr-fix-synth-1',
    externalId: 'synth-1',
    eventSeq: 1,
    payloadHash: 'abc',
    provenance: {
      providerId: 'sim',
      dataClass: 'SYNTHETIC',
      licenseScope: 'internal-synthetic',
      observedAt: '2026-12-19T00:00:00Z',
      ingestedAt: '2026-12-19T00:00:00Z',
      ttlSeconds: 60,
      sourceRef: 'unit-test',
    },
    payload: {},
  }), /Synthetic fixture rejected/)
})


import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeIdempotenceKey,
  createProviderRegistry,
  validateCorrectionEvent,
  validateProviderRecordContract,
  type ProviderRecord,
} from './index.ts'
import {
  LAWFUL_STREAM_CATALOG,
  evaluatePlaybackRights,
  type StreamRightsRecord,
} from '../../services/media/rights-gate.ts'

const ALL_9_PROVIDERS = [
  'thesportsdb',
  'sportmonks',
  'statsbomb',
  'skillcorner',
  'opta',
  'football-data',
  'api-football',
  'wyscout',
  'soccernet',
] as const

const COMMERCIAL_ENV_KEYS: Array<[string, string]> = [
  ['sportmonks', 'SPORTMONKS_API_TOKEN'],
  ['statsbomb', 'STATSBOMB_API_KEY'],
  ['skillcorner', 'SKILLCORNER_API_TOKEN'],
  ['opta', 'STATS_PERFORM_OPTA_KEY'],
  ['football-data', 'FOOTBALL_DATA_API_KEY'],
  ['api-football', 'API_FOOTBALL_KEY'],
  ['wyscout', 'HUDL_WYSCOUT_API_KEY'],
  ['soccernet', 'SOCCERNET_RESEARCH_TOKEN'],
]

function makeValidRecord(overrides: Partial<ProviderRecord<{ score: [number, number] }>> = {}): ProviderRecord<{ score: [number, number] }> {
  const payload = { score: [2, 1] as [number, number] }
  return {
    canonicalId: 'sr-fx-1001',
    externalId: 'ext-1001',
    eventSeq: 1,
    payloadHash: computeIdempotenceKey('sportmonks', 'ext-1001', 1, payload),
    provenance: {
      providerId: 'sportmonks',
      dataClass: 'OBSERVED',
      licenseScope: 'commercial-display',
      observedAt: '2026-12-19T17:00:00Z',
      ingestedAt: '2026-12-19T17:00:05Z',
      ttlSeconds: 300,
      sourceRef: 'sportmonks/v3/fixtures/ext-1001',
    },
    payload,
    ...overrides,
  }
}

test('all 9 data provider adapters fail closed without keys and imply zero video/trailer/redistribution rights', async () => {
  const savedEnv = new Map<string, string | undefined>()
  for (const [, key] of COMMERCIAL_ENV_KEYS) {
    savedEnv.set(key, process.env[key])
    delete process.env[key]
  }
  try {
    const registry = createProviderRegistry()
    assert.equal(registry.length, 9)
    assert.deepEqual(registry.map((p) => p.id), [...ALL_9_PROVIDERS])

    for (const p of registry) {
      assert.equal(p.capabilities.videoPlaybackRights, false, `${p.id} must not imply video playback rights`)
      assert.equal(p.capabilities.derivativeTrailerRights, false, `${p.id} must not imply trailer rights`)
      assert.equal(p.capabilities.redistributionRights, false, `${p.id} must not imply redistribution rights`)
      const health = await p.healthCheck()
      if (p.id === 'thesportsdb') {
        assert.equal(health.ok, true)
        assert.match(health.message, /zero broadcast rights/)
      } else {
        assert.equal(health.ok, false, `${p.id} must fail closed without API key`)
        assert.equal(health.configured, false)
        assert.match(health.message, /Fail-closed/)
      }
    }

    // Setting a credential marks configured=true while still gating live calls on commercial license check
    process.env.HUDL_WYSCOUT_API_KEY = 'contract-test-placeholder'
    const wyscoutConfigured = createProviderRegistry().find((p) => p.id === 'wyscout')!
    const wyscoutHealth = await wyscoutConfigured.healthCheck()
    assert.equal(wyscoutHealth.configured, true)
    assert.equal(wyscoutHealth.ok, true)
    assert.match(wyscoutHealth.message, /commercial license check/)
    assert.equal(wyscoutConfigured.capabilities.videoPlaybackRights, false)
  } finally {
    for (const [key, val] of savedEnv.entries()) {
      if (val === undefined) delete process.env[key]
      else process.env[key] = val
    }
  }
})

test('provider ingestion contract enforces provenance, license, TTL freshness, and monotonic corrections', () => {
  const nowIso = '2026-12-19T17:02:00Z'
  const base = makeValidRecord()
  validateProviderRecordContract(base, { nowIso, requireCommercialDisplay: true })

  // Deterministic idempotence key sensitivity
  assert.equal(
    computeIdempotenceKey('sportmonks', 'ext-1001', 1, { score: [2, 1] }),
    computeIdempotenceKey('sportmonks', 'ext-1001', 1, { score: [2, 1] }),
  )
  assert.notEqual(
    computeIdempotenceKey('sportmonks', 'ext-1001', 1, { score: [2, 1] }),
    computeIdempotenceKey('sportmonks', 'ext-1001', 1, { score: [3, 1] }),
  )

  // Stale record beyond TTL rejected
  assert.throws(
    () => validateProviderRecordContract(base, { nowIso: '2026-12-19T18:00:00Z' }),
    /STALE_RECORD/,
  )

  // Unlicensed record rejected unconditionally
  assert.throws(
    () => validateProviderRecordContract(makeValidRecord({
      provenance: { ...base.provenance, licenseScope: 'unlicensed' },
    }), { nowIso }),
    /UNLICENSED_RECORD_REJECTED/,
  )

  // Free-intel-only rejected when commercial display is required
  assert.throws(
    () => validateProviderRecordContract(makeValidRecord({
      provenance: { ...base.provenance, licenseScope: 'free-intel-only' },
    }), { nowIso, requireCommercialDisplay: true }),
    /COMMERCIAL_DISPLAY_RIGHTS_REQUIRED/,
  )

  // Synthetic record rejected in production mode, accepted only with explicit allowSynthetic
  const synth = makeValidRecord({
    provenance: { ...base.provenance, dataClass: 'SYNTHETIC', licenseScope: 'internal-synthetic' },
  })
  assert.throws(() => validateProviderRecordContract(synth, { nowIso }), /Synthetic fixture rejected/)
  validateProviderRecordContract(synth, { nowIso, allowSynthetic: true })

  // Valid monotonic correction event passes
  const corrPayload = { score: [2, 2] as [number, number] }
  const validCorrection = makeValidRecord({
    eventSeq: 2,
    payloadHash: computeIdempotenceKey('sportmonks', 'ext-1001', 2, corrPayload),
    payload: corrPayload,
    provenance: { ...base.provenance, observedAt: '2026-12-19T17:01:30Z', ingestedAt: '2026-12-19T17:01:35Z' },
  })
  validateCorrectionEvent(base, { ...validCorrection, correctionReason: 'VAR goal awarded' }, { nowIso })

  // Non-monotonic seq rejected
  assert.throws(
    () => validateCorrectionEvent(base, { ...validCorrection, eventSeq: 1, correctionReason: 'dup seq' }, { nowIso }),
    /NON_MONOTONIC_CORRECTION_SEQ/,
  )

  // Cross-provider identity mismatch rejected
  assert.throws(
    () => validateCorrectionEvent(base, {
      ...validCorrection,
      provenance: { ...validCorrection.provenance, providerId: 'opta' },
      correctionReason: 'wrong provider',
    }, { nowIso }),
    /CORRECTION_IDENTITY_MISMATCH/,
  )

  // A15 regression guards: bogus colon payloadHash, future observedAt, ingestedAt < observedAt
  assert.throws(
    () => validateProviderRecordContract(makeValidRecord({ payloadHash: ':' }), { nowIso }),
    /INVALID_PAYLOAD_HASH/,
  )
  assert.throws(
    () => validateProviderRecordContract(makeValidRecord({ payloadHash: 'bad:value' }), { nowIso }),
    /INVALID_PAYLOAD_HASH/,
  )
  assert.throws(
    () => validateProviderRecordContract(makeValidRecord({
      provenance: { ...base.provenance, observedAt: '2099-01-01T00:00:00Z' },
    }), { nowIso }),
    /FUTURE_TIMESTAMP_REJECTED/,
  )
  assert.throws(
    () => validateProviderRecordContract(makeValidRecord({
      provenance: { ...base.provenance, observedAt: '2026-12-19T17:01:00Z', ingestedAt: '2026-12-19T17:00:00Z' },
    }), { nowIso }),
    /INGESTED_BEFORE_OBSERVED/,
  )
})

test('video and media rights adapter contracts enforce zero fabricated URLs and fail-closed 403 matrix', () => {
  const nowIso = '2026-12-19T17:00:00Z'

  // Catalog must never contain fabricated third-party CDN URLs
  assert.ok(LAWFUL_STREAM_CATALOG.length >= 2)
  for (const stream of LAWFUL_STREAM_CATALOG) {
    assert.equal(stream.playbackUrl, undefined, `${stream.streamId} must not embed fabricated CDN URLs`)
    const res = evaluatePlaybackRights({ stream, viewerTerritory: 'GB', viewerTier: 'enterprise', nowIso })
    assert.equal(res.allowed, false)
    assert.equal(res.status, 403)
    assert.equal(res.reason, 'STREAM_INGEST_UNAVAILABLE')
    assert.equal('playbackUrl' in res, false)
  }

  const authorizedBase: StreamRightsRecord = {
    streamId: 'creator-live-ok',
    title: 'Original Creator Tactical Room',
    sourceType: 'creator-original',
    rightsGranted: true,
    allowedTerritories: ['GB', 'US'],
    requiredTier: 'pro',
    expiresAtIso: '2027-01-01T00:00:00Z',
    playbackUrl: 'https://live.standread.example.test/creator-room.m3u8',
  }

  const ok = evaluatePlaybackRights({ stream: authorizedBase, viewerTerritory: 'GB', viewerTier: 'pro', nowIso })
  assert.equal(ok.allowed, true)
  assert.equal(ok.status, 200)

  const denialCases: Array<[StreamRightsRecord, string, 'free' | 'pro' | 'enterprise', string]> = [
    [{ ...authorizedBase, sourceType: 'unauthorized-broadcast' }, 'GB', 'enterprise', 'UNAUTHORIZED_BROADCAST_PROHIBITED'],
    [{ ...authorizedBase, rightsGranted: false }, 'GB', 'enterprise', 'RIGHTS_NOT_GRANTED'],
    [{ ...authorizedBase, expiresAtIso: '2026-01-01T00:00:00Z' }, 'GB', 'enterprise', 'RIGHTS_EXPIRED'],
    [authorizedBase, 'FR', 'enterprise', 'TERRITORY_RESTRICTED'],
    [authorizedBase, 'GB', 'free', 'ENTITLEMENT_INSUFFICIENT'],
  ]

  for (const [stream, territory, tier, expectedReason] of denialCases) {
    const decision = evaluatePlaybackRights({ stream, viewerTerritory: territory, viewerTier: tier, nowIso })
    assert.equal(decision.allowed, false)
    assert.equal(decision.status, 403)
    assert.equal(decision.reason, expectedReason)
    assert.equal('playbackUrl' in decision, false, `Denied ${expectedReason} must never leak playbackUrl`)
  }
})


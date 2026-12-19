import assert from 'node:assert/strict'
import test from 'node:test'
import { validateProviderRecordContract } from './index.ts'
import { createCommercialAdapters } from './adapters/commercial-adapters.ts'

const NOW_ISO = '2026-12-19T17:30:00Z'

const RAW_FIXTURES: Record<string, Record<string, unknown>> = {
  sportmonks: { id: 'sm-101', starting_at: '2026-12-19T17:28:00Z', home_name: 'Club A', away_name: 'Club B', state: 'FT', home_score: 2, away_score: 1 },
  opta: { matchId: 'op-202', lastUpdated: '2026-12-19T17:28:00Z', homeContestant: 'Club A', awayContestant: 'Club B', matchStatus: 'finished', homeScore: 2, awayScore: 1 },
  statsbomb: { match_id: 'sb-303', last_updated: '2026-12-19T17:28:00Z', home_team_name: 'Club A', away_team_name: 'Club B', match_status: 'complete', home_score: 2, away_score: 1 },
  skillcorner: { match_id: 'sc-404', date_time: '2026-12-19T17:28:00Z', home_team: 'Club A', away_team: 'Club B', status: 'finished', home_team_score: 2, away_team_score: 1 },
  wyscout: { wyId: 'wy-505', dateutc: '2026-12-19T17:28:00Z', homeLabel: 'Club A', awayLabel: 'Club B', status: 'finished', homeScore: 2, awayScore: 1 },
}

const RAW_STATS: Record<string, Record<string, unknown>> = {
  sportmonks: { player_id: 'sm-p1', observed_at: '2026-12-19T17:28:00Z', display_name: 'Player One', team_name: 'Club A', minutes_played: 90, goals: 1, progressive_passes: 7, xg: 0.42 },
  opta: { optaPlayerId: 'op-p1', observedAt: '2026-12-19T17:28:00Z', matchName: 'Player One', clubName: 'Club A', minsPlayed: 90, goals: 1, fwdPass: 7, expectedGoals: 0.42 },
  statsbomb: { player_id: 'sb-p1', observed_at: '2026-12-19T17:28:00Z', player_name: 'Player One', team_name: 'Club A', minutes: 90, goals: 1, obv_pass_prog: 7, np_xg: 0.42 },
  skillcorner: { player_id: 'sc-p1', observed_at: '2026-12-19T17:28:00Z', short_name: 'Player One', team_name: 'Club A', minutes_full_all: 90, goals: 1, count_passing_option_runs: 7, xg: 0.42 },
  wyscout: { wyId: 'wy-p1', observedAt: '2026-12-19T17:28:00Z', shortName: 'Player One', currentTeamName: 'Club A', minutesOnField: 90, goals: 1, progressivePasses: 7, xg: 0.42 },
}

test('commercial adapters fail closed on missing credentials and unsigned licenses', async () => {
  const adapters = createCommercialAdapters()
  assert.equal(adapters.length, 5)
  assert.deepEqual(adapters.map((a) => a.id), ['sportmonks', 'opta', 'statsbomb', 'skillcorner', 'wyscout'])

  for (const a of adapters) {
    assert.equal(a.capabilities.videoPlaybackRights, false)
    assert.equal(a.capabilities.derivativeTrailerRights, false)
    assert.equal(a.capabilities.redistributionRights, false)

    const prevKey = process.env[a.envKey]
    const prevLic = process.env[a.licenseAttestationEnvKey]
    try {
      delete process.env[a.envKey]
      delete process.env[a.licenseAttestationEnvKey]
      assert.throws(() => a.assertAuthorizedForLiveFetch(), /FAIL_CLOSED_MISSING_CREDENTIALS/)
      assert.equal(a.configured, false)
      assert.equal((await a.healthCheck()).ok, false)

      process.env[a.envKey] = 'test-key-present'
      assert.throws(() => a.assertAuthorizedForLiveFetch(), /FAIL_CLOSED_UNSIGNED_LICENSE/)
      assert.equal(a.configured, false)
      assert.equal((await a.healthCheck()).ok, false)

      process.env[a.licenseAttestationEnvKey] = 'true'
      assert.doesNotThrow(() => a.assertAuthorizedForLiveFetch())
      assert.equal(a.configured, true)
      assert.equal((await a.healthCheck()).ok, true)
    } finally {
      if (prevKey === undefined) delete process.env[a.envKey]
      else process.env[a.envKey] = prevKey
      if (prevLic === undefined) delete process.env[a.licenseAttestationEnvKey]
      else process.env[a.licenseAttestationEnvKey] = prevLic
    }
  }
})

test('all 5 commercial adapters normalize fixtures and player stats into contract-valid records', () => {
  const adapters = createCommercialAdapters()
  for (const a of adapters) {
    const fx1 = a.normalizeFixture(RAW_FIXTURES[a.id], { ingestedAt: NOW_ISO, ttlSeconds: 600 })
    const fx2 = a.normalizeFixture(RAW_FIXTURES[a.id], { ingestedAt: NOW_ISO, ttlSeconds: 600 })
    assert.equal(fx1.payloadHash, fx2.payloadHash)
    assert.equal(fx1.payload.status, 'finished')
    assert.equal(fx1.payload.homeGoals, 2)
    assert.equal(fx1.provenance.dataClass, 'OBSERVED')
    validateProviderRecordContract(fx1, { nowIso: NOW_ISO })

    const st = a.normalizePlayerStats(RAW_STATS[a.id], { ingestedAt: NOW_ISO, ttlSeconds: 600 })
    assert.equal(st.payload.minutesPlayed, 90)
    assert.equal(st.payload.goals, 1)
    assert.equal(st.payload.progressivePasses, 7)
    validateProviderRecordContract(st, { nowIso: NOW_ISO })

    // Malformed payloads fail cleanly
    assert.throws(() => a.normalizeFixture(null), /MALFORMED_PROVIDER_PAYLOAD/)
    assert.throws(() => a.normalizeFixture({}), /MISSING_REQUIRED_FIELD/)
    assert.throws(() => a.normalizePlayerStats({}), /MISSING_REQUIRED_FIELD/)
  }

  // A15 regression guards: default ingestedAt enforces TTL; normalizeStatus exact tokens; optNum rejects junk
  const sm = adapters[0]
  assert.throws(
    () => sm.normalizeFixture({ id: 'old-1', starting_at: '2020-01-01T00:00:00Z', home_name: 'A', away_name: 'B' }),
    /STALE_RECORD/,
  )
  assert.equal(sm.normalizeFixture({ ...RAW_FIXTURES.sportmonks, state: 'half_time' }, { ingestedAt: NOW_ISO, ttlSeconds: 600 }).payload.status, 'live')
  assert.equal(sm.normalizeFixture({ ...RAW_FIXTURES.sportmonks, state: 'draft' }, { ingestedAt: NOW_ISO, ttlSeconds: 600 }).payload.status, 'scheduled')
  assert.equal(sm.normalizeFixture({ ...RAW_FIXTURES.sportmonks, state: 'night' }, { ingestedAt: NOW_ISO, ttlSeconds: 600 }).payload.status, 'scheduled')
  for (const badVal of [true, '', [], -3]) {
    assert.throws(
      () => sm.normalizePlayerStats({ ...RAW_STATS.sportmonks, goals: badVal }, { ingestedAt: NOW_ISO, ttlSeconds: 600 }),
      /INVALID_NUMERIC_FIELD/,
    )
  }
})


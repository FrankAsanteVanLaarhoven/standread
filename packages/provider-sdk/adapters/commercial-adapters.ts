import {
  computeIdempotenceKey,
  createUnconfiguredCommercialAdapter,
  validateProviderRecordContract,
  type FootballProvider,
  type ProviderCapabilities,
  type ProviderRecord,
} from '../index.ts'

export interface NormalizedFixture {
  fixtureId: string
  competitionCode: string
  season: string
  kickoffIso: string
  status: 'scheduled' | 'live' | 'finished' | 'postponed'
  homeTeam: string
  awayTeam: string
  homeGoals: number | null
  awayGoals: number | null
}

export interface NormalizedPlayerStat {
  playerId: string
  playerName: string
  teamName: string
  position: string
  minutesPlayed: number
  goals: number
  assists: number
  shots: number
  progressivePasses: number
  tackles: number
  interceptions: number
  expectedGoals: number
}

export interface NormalizeOptions {
  ingestedAt?: string
  ttlSeconds?: number
}

export interface CommercialFootballAdapter extends FootballProvider {
  readonly envKey: string
  readonly licenseAttestationEnvKey: string
  readonly baseUrl: string
  assertAuthorizedForLiveFetch(): void
  normalizeFixture(raw: unknown, opts?: NormalizeOptions): ProviderRecord<NormalizedFixture>
  normalizePlayerStats(raw: unknown, opts?: NormalizeOptions): ProviderRecord<NormalizedPlayerStat>
}

function asObj(raw: unknown, ctx: string): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`MALFORMED_PROVIDER_PAYLOAD: ${ctx} must be a JSON object`)
  }
  return raw as Record<string, unknown>
}

function reqStr(obj: Record<string, unknown>, key: string, ctx: string): string {
  const v = obj[key]
  if (typeof v !== 'string' || !v.trim()) {
    throw new Error(`MISSING_REQUIRED_FIELD: ${ctx}.${key}`)
  }
  return v.trim()
}

function optNum(obj: Record<string, unknown>, key: string, fallback = 0): number {
  const v = obj[key]
  if (v === undefined || v === null) return fallback
  if (typeof v === 'boolean' || Array.isArray(v) || (typeof v === 'string' && !v.trim())) {
    throw new Error(`INVALID_NUMERIC_FIELD: ${key}`)
  }
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`INVALID_NUMERIC_FIELD: ${key}`)
  }
  return n
}

const FINISHED_STATUSES = new Set(['ft', 'finished', 'complete', 'completed', 'full_time', 'fulltime', 'aet', 'pen'])
const LIVE_STATUSES = new Set(['live', 'in_play', 'inplay', 'ht', 'half_time', 'halftime', '1h', '2h', 'et'])
const POSTPONED_STATUSES = new Set(['postponed', 'postponement', 'cancelled', 'canceled', 'suspended', 'abandoned'])

function normalizeStatus(rawStatus: unknown): NormalizedFixture['status'] {
  const token = String(rawStatus ?? 'scheduled').trim().toLowerCase().replace(/[\s-]+/g, '_')
  if (FINISHED_STATUSES.has(token)) return 'finished'
  if (LIVE_STATUSES.has(token)) return 'live'
  if (POSTPONED_STATUSES.has(token)) return 'postponed'
  return 'scheduled'
}

interface AdapterSpec {
  id: string
  envKey: string
  licenseAttestationEnvKey: string
  baseUrl: string
  tier: FootballProvider['tier']
  licenseScope: 'commercial-display' | 'research-open'
  capabilities: Partial<ProviderCapabilities>
  mapFixture(raw: Record<string, unknown>): {
    externalId: string
    eventSeq: number
    observedAt: string
    sourceRef: string
    payload: NormalizedFixture
  }
  mapPlayerStats(raw: Record<string, unknown>): {
    externalId: string
    eventSeq: number
    observedAt: string
    sourceRef: string
    payload: NormalizedPlayerStat
  }
}

function buildAdapter(spec: AdapterSpec): CommercialFootballAdapter {
  const baseProvider = createUnconfiguredCommercialAdapter(spec.id, spec.envKey, spec.tier, spec.capabilities)

  function wrapRecord<T>(
    kind: 'fx' | 'plr',
    mapped: { externalId: string; eventSeq: number; observedAt: string; sourceRef: string; payload: T },
    opts?: NormalizeOptions,
  ): ProviderRecord<T> {
    const ingestedAt = opts?.ingestedAt ?? new Date().toISOString()
    const ttlSeconds = opts?.ttlSeconds ?? 300
    const record: ProviderRecord<T> = {
      canonicalId: `sr-${kind}-${spec.id}-${mapped.externalId}`,
      externalId: mapped.externalId,
      eventSeq: mapped.eventSeq,
      payloadHash: computeIdempotenceKey(spec.id, mapped.externalId, mapped.eventSeq, mapped.payload),
      provenance: {
        providerId: spec.id,
        dataClass: 'OBSERVED',
        licenseScope: spec.licenseScope,
        observedAt: mapped.observedAt,
        ingestedAt,
        ttlSeconds,
        sourceRef: mapped.sourceRef,
      },
      payload: mapped.payload,
    }
    validateProviderRecordContract(record, {
      nowIso: ingestedAt,
      requireCommercialDisplay: spec.licenseScope === 'commercial-display',
    })
    return record
  }

  return {
    id: spec.id,
    tier: spec.tier,
    capabilities: baseProvider.capabilities,
    get configured(): boolean {
      return Boolean(process.env[spec.envKey]?.trim()) && process.env[spec.licenseAttestationEnvKey] === 'true'
    },
    async healthCheck() {
      const hasKey = Boolean(process.env[spec.envKey]?.trim())
      const hasLicense = process.env[spec.licenseAttestationEnvKey] === 'true'
      if (!hasKey) {
        return {
          ok: false,
          configured: false,
          message: `Fail-closed: ${spec.id} requires commercial API key (${spec.envKey}) and signed license verification.`,
        }
      }
      if (!hasLicense) {
        return {
          ok: false,
          configured: false,
          message: `Fail-closed: ${spec.id} credentials present but missing signed license attestation (${spec.licenseAttestationEnvKey}=true).`,
        }
      }
      return {
        ok: true,
        configured: true,
        message: `${spec.id} credentials and signed license attestation present (stats-only, zero broadcast rights).`,
      }
    },
    envKey: spec.envKey,
    licenseAttestationEnvKey: spec.licenseAttestationEnvKey,
    baseUrl: spec.baseUrl,
    assertAuthorizedForLiveFetch(): void {
      if (!process.env[spec.envKey]?.trim()) {
        throw new Error(`FAIL_CLOSED_MISSING_CREDENTIALS: ${spec.id} requires ${spec.envKey}`)
      }
      if (process.env[spec.licenseAttestationEnvKey] !== 'true') {
        throw new Error(`FAIL_CLOSED_UNSIGNED_LICENSE: ${spec.id} requires ${spec.licenseAttestationEnvKey}=true`)
      }
    },
    normalizeFixture(raw: unknown, opts?: NormalizeOptions): ProviderRecord<NormalizedFixture> {
      const obj = asObj(raw, `${spec.id}.fixture`)
      return wrapRecord('fx', spec.mapFixture(obj), opts)
    },
    normalizePlayerStats(raw: unknown, opts?: NormalizeOptions): ProviderRecord<NormalizedPlayerStat> {
      const obj = asObj(raw, `${spec.id}.playerStats`)
      return wrapRecord('plr', spec.mapPlayerStats(obj), opts)
    },
  }
}

export function createCommercialAdapters(): CommercialFootballAdapter[] {
  return [
    buildAdapter({
      id: 'sportmonks',
      envKey: 'SPORTMONKS_API_TOKEN',
      licenseAttestationEnvKey: 'STANDREAD_LICENSE_SIGNED_SPORTMONKS',
      baseUrl: 'https://api.sportmonks.com/v3/football',
      tier: 'commercial',
      licenseScope: 'commercial-display',
      capabilities: { liveEvents: true },
      mapFixture: (o) => {
        const id = reqStr(o, 'id', 'sportmonks.fixture')
        const obs = reqStr(o, 'starting_at', 'sportmonks.fixture')
        return {
          externalId: id,
          eventSeq: Math.max(0, Math.floor(optNum(o, 'seq', 1))),
          observedAt: obs,
          sourceRef: `sportmonks/v3/fixtures/${id}`,
          payload: {
            fixtureId: id,
            competitionCode: String(o.league_code ?? 'UNKNOWN'),
            season: String(o.season_name ?? '2026/27'),
            kickoffIso: obs,
            status: normalizeStatus(o.state),
            homeTeam: reqStr(o, 'home_name', 'sportmonks.fixture'),
            awayTeam: reqStr(o, 'away_name', 'sportmonks.fixture'),
            homeGoals: o.home_score === undefined || o.home_score === null ? null : optNum(o, 'home_score'),
            awayGoals: o.away_score === undefined || o.away_score === null ? null : optNum(o, 'away_score'),
          },
        }
      },
      mapPlayerStats: (o) => {
        const id = reqStr(o, 'player_id', 'sportmonks.playerStats')
        const obs = reqStr(o, 'observed_at', 'sportmonks.playerStats')
        return {
          externalId: id,
          eventSeq: Math.max(0, Math.floor(optNum(o, 'seq', 1))),
          observedAt: obs,
          sourceRef: `sportmonks/v3/players/${id}`,
          payload: {
            playerId: id,
            playerName: reqStr(o, 'display_name', 'sportmonks.playerStats'),
            teamName: reqStr(o, 'team_name', 'sportmonks.playerStats'),
            position: String(o.position ?? 'CM'),
            minutesPlayed: optNum(o, 'minutes_played'),
            goals: optNum(o, 'goals'),
            assists: optNum(o, 'assists'),
            shots: optNum(o, 'shots_total'),
            progressivePasses: optNum(o, 'progressive_passes'),
            tackles: optNum(o, 'tackles'),
            interceptions: optNum(o, 'interceptions'),
            expectedGoals: optNum(o, 'xg'),
          },
        }
      },
    }),
    buildAdapter({
      id: 'opta',
      envKey: 'STATS_PERFORM_OPTA_KEY',
      licenseAttestationEnvKey: 'STANDREAD_LICENSE_SIGNED_OPTA',
      baseUrl: 'https://api.performfeeds.com/soccerdata',
      tier: 'enterprise',
      licenseScope: 'commercial-display',
      capabilities: { liveEvents: true, spatialTracking: true },
      mapFixture: (o) => {
        const id = reqStr(o, 'matchId', 'opta.fixture')
        const obs = reqStr(o, 'lastUpdated', 'opta.fixture')
        return {
          externalId: id,
          eventSeq: Math.max(0, Math.floor(optNum(o, 'seq', 1))),
          observedAt: obs,
          sourceRef: `opta/soccerdata/match/${id}`,
          payload: {
            fixtureId: id,
            competitionCode: String(o.competitionCode ?? 'UNKNOWN'),
            season: String(o.tournamentCalendarName ?? '2026/27'),
            kickoffIso: obs,
            status: normalizeStatus(o.matchStatus),
            homeTeam: reqStr(o, 'homeContestant', 'opta.fixture'),
            awayTeam: reqStr(o, 'awayContestant', 'opta.fixture'),
            homeGoals: o.homeScore === undefined || o.homeScore === null ? null : optNum(o, 'homeScore'),
            awayGoals: o.awayScore === undefined || o.awayScore === null ? null : optNum(o, 'awayScore'),
          },
        }
      },
      mapPlayerStats: (o) => {
        const id = reqStr(o, 'optaPlayerId', 'opta.playerStats')
        const obs = reqStr(o, 'observedAt', 'opta.playerStats')
        return {
          externalId: id,
          eventSeq: Math.max(0, Math.floor(optNum(o, 'seq', 1))),
          observedAt: obs,
          sourceRef: `opta/soccerdata/player/${id}`,
          payload: {
            playerId: id,
            playerName: reqStr(o, 'matchName', 'opta.playerStats'),
            teamName: reqStr(o, 'clubName', 'opta.playerStats'),
            position: String(o.positionSide ?? 'CM'),
            minutesPlayed: optNum(o, 'minsPlayed'),
            goals: optNum(o, 'goals'),
            assists: optNum(o, 'goalAssist'),
            shots: optNum(o, 'totalScoringAtt'),
            progressivePasses: optNum(o, 'fwdPass'),
            tackles: optNum(o, 'totalTackle'),
            interceptions: optNum(o, 'interception'),
            expectedGoals: optNum(o, 'expectedGoals'),
          },
        }
      },
    }),
    buildAdapter({
      id: 'statsbomb',
      envKey: 'STATSBOMB_API_KEY',
      licenseAttestationEnvKey: 'STANDREAD_LICENSE_SIGNED_STATSBOMB',
      baseUrl: 'https://data.statsbombservices.com/api/v6',
      tier: 'research',
      licenseScope: 'research-open',
      capabilities: { liveEvents: true },
      mapFixture: (o) => {
        const id = reqStr(o, 'match_id', 'statsbomb.fixture')
        const obs = reqStr(o, 'last_updated', 'statsbomb.fixture')
        return {
          externalId: id,
          eventSeq: Math.max(0, Math.floor(optNum(o, 'seq', 1))),
          observedAt: obs,
          sourceRef: `statsbomb/v6/matches/${id}`,
          payload: {
            fixtureId: id,
            competitionCode: String(o.competition_id ?? 'SB-OPEN'),
            season: String(o.season_name ?? '2026/27'),
            kickoffIso: String(o.kick_off ?? obs),
            status: normalizeStatus(o.match_status),
            homeTeam: reqStr(o, 'home_team_name', 'statsbomb.fixture'),
            awayTeam: reqStr(o, 'away_team_name', 'statsbomb.fixture'),
            homeGoals: o.home_score === undefined || o.home_score === null ? null : optNum(o, 'home_score'),
            awayGoals: o.away_score === undefined || o.away_score === null ? null : optNum(o, 'away_score'),
          },
        }
      },
      mapPlayerStats: (o) => {
        const id = reqStr(o, 'player_id', 'statsbomb.playerStats')
        const obs = reqStr(o, 'observed_at', 'statsbomb.playerStats')
        return {
          externalId: id,
          eventSeq: Math.max(0, Math.floor(optNum(o, 'seq', 1))),
          observedAt: obs,
          sourceRef: `statsbomb/v6/player-stats/${id}`,
          payload: {
            playerId: id,
            playerName: reqStr(o, 'player_name', 'statsbomb.playerStats'),
            teamName: reqStr(o, 'team_name', 'statsbomb.playerStats'),
            position: String(o.primary_position ?? 'CM'),
            minutesPlayed: optNum(o, 'minutes'),
            goals: optNum(o, 'goals'),
            assists: optNum(o, 'assists'),
            shots: optNum(o, 'shots'),
            progressivePasses: optNum(o, 'obv_pass_prog'),
            tackles: optNum(o, 'tackles'),
            interceptions: optNum(o, 'interceptions'),
            expectedGoals: optNum(o, 'np_xg'),
          },
        }
      },
    }),
    buildAdapter({
      id: 'skillcorner',
      envKey: 'SKILLCORNER_API_TOKEN',
      licenseAttestationEnvKey: 'STANDREAD_LICENSE_SIGNED_SKILLCORNER',
      baseUrl: 'https://skillcorner.com/api',
      tier: 'enterprise',
      licenseScope: 'commercial-display',
      capabilities: { spatialTracking: true },
      mapFixture: (o) => {
        const id = reqStr(o, 'match_id', 'skillcorner.fixture')
        const obs = reqStr(o, 'date_time', 'skillcorner.fixture')
        return {
          externalId: id,
          eventSeq: Math.max(0, Math.floor(optNum(o, 'seq', 1))),
          observedAt: obs,
          sourceRef: `skillcorner/api/matches/${id}`,
          payload: {
            fixtureId: id,
            competitionCode: String(o.competition ?? 'SC-TRK'),
            season: String(o.season ?? '2026/27'),
            kickoffIso: obs,
            status: normalizeStatus(o.status),
            homeTeam: reqStr(o, 'home_team', 'skillcorner.fixture'),
            awayTeam: reqStr(o, 'away_team', 'skillcorner.fixture'),
            homeGoals: o.home_team_score === undefined || o.home_team_score === null ? null : optNum(o, 'home_team_score'),
            awayGoals: o.away_team_score === undefined || o.away_team_score === null ? null : optNum(o, 'away_team_score'),
          },
        }
      },
      mapPlayerStats: (o) => {
        const id = reqStr(o, 'player_id', 'skillcorner.playerStats')
        const obs = reqStr(o, 'observed_at', 'skillcorner.playerStats')
        return {
          externalId: id,
          eventSeq: Math.max(0, Math.floor(optNum(o, 'seq', 1))),
          observedAt: obs,
          sourceRef: `skillcorner/api/physical/${id}`,
          payload: {
            playerId: id,
            playerName: reqStr(o, 'short_name', 'skillcorner.playerStats'),
            teamName: reqStr(o, 'team_name', 'skillcorner.playerStats'),
            position: String(o.player_role ?? 'CM'),
            minutesPlayed: optNum(o, 'minutes_full_all'),
            goals: optNum(o, 'goals'),
            assists: optNum(o, 'assists'),
            shots: optNum(o, 'shots'),
            progressivePasses: optNum(o, 'count_passing_option_runs'),
            tackles: optNum(o, 'tackles'),
            interceptions: optNum(o, 'interceptions'),
            expectedGoals: optNum(o, 'xg'),
          },
        }
      },
    }),
    buildAdapter({
      id: 'wyscout',
      envKey: 'HUDL_WYSCOUT_API_KEY',
      licenseAttestationEnvKey: 'STANDREAD_LICENSE_SIGNED_WYSCOUT',
      baseUrl: 'https://apirest.wyscout.com/v3',
      tier: 'enterprise',
      licenseScope: 'commercial-display',
      capabilities: { liveEvents: true },
      mapFixture: (o) => {
        const id = reqStr(o, 'wyId', 'wyscout.fixture')
        const obs = reqStr(o, 'dateutc', 'wyscout.fixture')
        return {
          externalId: id,
          eventSeq: Math.max(0, Math.floor(optNum(o, 'seq', 1))),
          observedAt: obs,
          sourceRef: `wyscout/v3/matches/${id}`,
          payload: {
            fixtureId: id,
            competitionCode: String(o.competitionId ?? 'WYS'),
            season: String(o.seasonId ?? '2026/27'),
            kickoffIso: obs,
            status: normalizeStatus(o.status),
            homeTeam: reqStr(o, 'homeLabel', 'wyscout.fixture'),
            awayTeam: reqStr(o, 'awayLabel', 'wyscout.fixture'),
            homeGoals: o.homeScore === undefined || o.homeScore === null ? null : optNum(o, 'homeScore'),
            awayGoals: o.awayScore === undefined || o.awayScore === null ? null : optNum(o, 'awayScore'),
          },
        }
      },
      mapPlayerStats: (o) => {
        const id = reqStr(o, 'wyId', 'wyscout.playerStats')
        const obs = reqStr(o, 'observedAt', 'wyscout.playerStats')
        return {
          externalId: id,
          eventSeq: Math.max(0, Math.floor(optNum(o, 'seq', 1))),
          observedAt: obs,
          sourceRef: `wyscout/v3/players/${id}/advancedstats`,
          payload: {
            playerId: id,
            playerName: reqStr(o, 'shortName', 'wyscout.playerStats'),
            teamName: reqStr(o, 'currentTeamName', 'wyscout.playerStats'),
            position: String(o.roleCode ?? 'CM'),
            minutesPlayed: optNum(o, 'minutesOnField'),
            goals: optNum(o, 'goals'),
            assists: optNum(o, 'assists'),
            shots: optNum(o, 'shots'),
            progressivePasses: optNum(o, 'progressivePasses'),
            tackles: optNum(o, 'successfulDefensiveActions'),
            interceptions: optNum(o, 'interceptions'),
            expectedGoals: optNum(o, 'xg'),
          },
        }
      },
    }),
  ]
}


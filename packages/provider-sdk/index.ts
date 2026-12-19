import { createHash } from 'node:crypto'

export type DataClass = 'OBSERVED' | 'DERIVED' | 'MODELLED' | 'HYPOTHESIS' | 'SYNTHETIC'

export interface ProvenanceEnvelope {
  providerId: string
  dataClass: DataClass
  licenseScope: 'free-intel-only' | 'commercial-display' | 'research-open' | 'internal-synthetic' | 'unlicensed'
  observedAt: string
  ingestedAt: string
  ttlSeconds: number
  sourceRef: string
}

export interface ProviderRecord<T> {
  canonicalId: string
  externalId: string
  eventSeq: number
  payloadHash: string
  provenance: ProvenanceEnvelope
  payload: T
}

export interface FootballProvider {
  readonly id: string
  readonly tier: 'free' | 'commercial' | 'enterprise' | 'research'
  readonly configured: boolean
  healthCheck(): Promise<{ ok: boolean; configured: boolean; message: string }>
}

export function computeIdempotenceKey(providerId: string, externalId: string, eventSeq: number, payload: unknown): string {
  const digest = createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16)
  return `${providerId}:${externalId}:${eventSeq}:${digest}`
}

export function assertNotSyntheticForProduction<T>(record: ProviderRecord<T>): void {
  if (record.provenance.dataClass === 'SYNTHETIC' || record.provenance.licenseScope === 'internal-synthetic') {
    throw new Error(`Synthetic fixture rejected from production intelligence pipeline: ${record.canonicalId}`)
  }
}

export function createUnconfiguredCommercialAdapter(id: string, envKey: string, tier: FootballProvider['tier']): FootballProvider {
  const configured = Boolean(process.env[envKey]?.trim())
  return {
    id,
    tier,
    configured,
    async healthCheck() {
      if (!configured) {
        return {
          ok: false,
          configured: false,
          message: `Fail-closed: ${id} requires commercial API key (${envKey}) and signed license verification.`,
        }
      }
      return { ok: true, configured: true, message: `${id} credentials present (live call gated on commercial license check).` }
    },
  }
}

export function createProviderRegistry(): FootballProvider[] {
  return [
    {
      id: 'thesportsdb',
      tier: 'free',
      configured: true,
      async healthCheck() {
        const hasPaidKey = Boolean(process.env.THESPORTSDB_API_KEY?.trim())
        return {
          ok: true,
          configured: true,
          message: hasPaidKey
            ? 'TheSportsDB configured (paid key; intel-only, zero broadcast rights).'
            : 'TheSportsDB using public free test key "123" (intel-only, zero broadcast rights).',
        }
      },
    },
    createUnconfiguredCommercialAdapter('sportmonks', 'SPORTMONKS_API_TOKEN', 'commercial'),
    createUnconfiguredCommercialAdapter('statsbomb', 'STATSBOMB_API_KEY', 'research'),
    createUnconfiguredCommercialAdapter('skillcorner', 'SKILLCORNER_API_TOKEN', 'enterprise'),
    createUnconfiguredCommercialAdapter('opta', 'STATS_PERFORM_OPTA_KEY', 'enterprise'),
    createUnconfiguredCommercialAdapter('football-data', 'FOOTBALL_DATA_API_KEY', 'commercial'),
    createUnconfiguredCommercialAdapter('api-football', 'API_FOOTBALL_KEY', 'commercial'),
    createUnconfiguredCommercialAdapter('wyscout', 'HUDL_WYSCOUT_API_KEY', 'enterprise'),
    createUnconfiguredCommercialAdapter('soccernet', 'SOCCERNET_RESEARCH_TOKEN', 'research'),
  ]
}


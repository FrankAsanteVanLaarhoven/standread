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

export interface ProviderCapabilities {
  statsRead: boolean
  liveEvents: boolean
  spatialTracking: boolean
  videoPlaybackRights: boolean
  derivativeTrailerRights: boolean
  redistributionRights: boolean
  requiresSignedCommercialLicense: boolean
}

export interface FootballProvider {
  readonly id: string
  readonly tier: 'free' | 'commercial' | 'enterprise' | 'research'
  readonly configured: boolean
  readonly capabilities: ProviderCapabilities
  healthCheck(): Promise<{ ok: boolean; configured: boolean; message: string }>
}

const DEFAULT_NO_VIDEO_CAPS = (overrides: Partial<ProviderCapabilities>): ProviderCapabilities => ({
  statsRead: true,
  liveEvents: false,
  spatialTracking: false,
  videoPlaybackRights: false,
  derivativeTrailerRights: false,
  redistributionRights: false,
  requiresSignedCommercialLicense: true,
  ...overrides,
})

const HEX_HASH_RE = /^[0-9a-f]{16,64}$/i
const IDEMPOTENCE_KEY_RE = /^[^:\s]+:[^:\s]+:\d+:[0-9a-f]{16}$/i

export function computeIdempotenceKey(providerId: string, externalId: string, eventSeq: number, payload: unknown): string {
  const digest = createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16)
  return `${providerId}:${externalId}:${eventSeq}:${digest}`
}

export function assertNotSyntheticForProduction<T>(record: ProviderRecord<T>): void {
  if (record.provenance.dataClass === 'SYNTHETIC' || record.provenance.licenseScope === 'internal-synthetic') {
    throw new Error(`Synthetic fixture rejected from production intelligence pipeline: ${record.canonicalId}`)
  }
}

export interface RecordContractOptions {
  nowIso?: string
  allowSynthetic?: boolean
  requireCommercialDisplay?: boolean
}

export function validateProviderRecordContract<T>(
  record: ProviderRecord<T>,
  opts: RecordContractOptions = {},
): void {
  if (!record.canonicalId?.trim() || !record.externalId?.trim()) {
    throw new Error('INVALID_RECORD_IDENTITY: canonicalId and externalId must be non-empty')
  }
  if (!Number.isInteger(record.eventSeq) || record.eventSeq < 0) {
    throw new Error('INVALID_EVENT_SEQ: eventSeq must be a non-negative integer')
  }
  if (!record.payloadHash?.trim() || (!HEX_HASH_RE.test(record.payloadHash) && !IDEMPOTENCE_KEY_RE.test(record.payloadHash))) {
    throw new Error('INVALID_PAYLOAD_HASH: expected hex digest or provider idempotence key')
  }
  const prov = record.provenance
  if (!prov || !prov.providerId?.trim() || !prov.sourceRef?.trim()) {
    throw new Error('INVALID_PROVENANCE: providerId and sourceRef are required')
  }
  if (prov.licenseScope === 'unlicensed') {
    throw new Error(`UNLICENSED_RECORD_REJECTED: ${record.canonicalId}`)
  }
  if (!opts.allowSynthetic) {
    assertNotSyntheticForProduction(record)
  }
  if (opts.requireCommercialDisplay && (prov.licenseScope === 'free-intel-only' || prov.licenseScope === 'research-open')) {
    throw new Error(`COMMERCIAL_DISPLAY_RIGHTS_REQUIRED: ${record.canonicalId} (${prov.licenseScope})`)
  }
  const observedMs = Date.parse(prov.observedAt)
  const ingestedMs = Date.parse(prov.ingestedAt)
  const nowMs = Date.parse(opts.nowIso ?? new Date().toISOString())
  if (!Number.isFinite(observedMs) || !Number.isFinite(ingestedMs) || !Number.isFinite(nowMs)) {
    throw new Error('INVALID_TIMESTAMP: observedAt, ingestedAt, and nowIso must be finite ISO timestamps')
  }
  if (!Number.isFinite(prov.ttlSeconds) || prov.ttlSeconds <= 0) {
    throw new Error('INVALID_TTL: ttlSeconds must be positive')
  }
  if (observedMs > nowMs + 60_000) {
    throw new Error(`FUTURE_TIMESTAMP_REJECTED: ${record.canonicalId} observedAt exceeds clock skew band`)
  }
  if (ingestedMs < observedMs) {
    throw new Error(`INGESTED_BEFORE_OBSERVED: ${record.canonicalId} ingestedAt precedes observedAt`)
  }
  if (nowMs - observedMs > prov.ttlSeconds * 1000) {
    throw new Error(`STALE_RECORD: ${record.canonicalId} exceeded TTL (${prov.ttlSeconds}s)`)
  }
}

export function validateCorrectionEvent<T>(
  previous: ProviderRecord<T>,
  correction: ProviderRecord<T> & { correctionReason?: string },
  opts: RecordContractOptions = {},
): void {
  validateProviderRecordContract(correction, opts)
  if (
    previous.canonicalId !== correction.canonicalId
    || previous.externalId !== correction.externalId
    || previous.provenance.providerId !== correction.provenance.providerId
  ) {
    throw new Error('CORRECTION_IDENTITY_MISMATCH: canonicalId, externalId, and providerId must match')
  }
  if (correction.eventSeq <= previous.eventSeq) {
    throw new Error('NON_MONOTONIC_CORRECTION_SEQ: correction eventSeq must exceed previous eventSeq')
  }
  if (!correction.correctionReason?.trim() && correction.payloadHash === previous.payloadHash) {
    throw new Error('EMPTY_CORRECTION: provide correctionReason or updated payloadHash')
  }
}

export function createUnconfiguredCommercialAdapter(
  id: string,
  envKey: string,
  tier: FootballProvider['tier'],
  capabilities: Partial<ProviderCapabilities> = {},
): FootballProvider {
  const configured = Boolean(process.env[envKey]?.trim())
  return {
    id,
    tier,
    configured,
    capabilities: DEFAULT_NO_VIDEO_CAPS(capabilities),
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
      capabilities: DEFAULT_NO_VIDEO_CAPS({
        statsRead: true,
        liveEvents: false,
        spatialTracking: false,
        requiresSignedCommercialLicense: false,
      }),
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
    createUnconfiguredCommercialAdapter('sportmonks', 'SPORTMONKS_API_TOKEN', 'commercial', { liveEvents: true }),
    createUnconfiguredCommercialAdapter('statsbomb', 'STATSBOMB_API_KEY', 'research', { liveEvents: true }),
    createUnconfiguredCommercialAdapter('skillcorner', 'SKILLCORNER_API_TOKEN', 'enterprise', { spatialTracking: true }),
    createUnconfiguredCommercialAdapter('opta', 'STATS_PERFORM_OPTA_KEY', 'enterprise', { liveEvents: true, spatialTracking: true }),
    createUnconfiguredCommercialAdapter('football-data', 'FOOTBALL_DATA_API_KEY', 'commercial', { liveEvents: true }),
    createUnconfiguredCommercialAdapter('api-football', 'API_FOOTBALL_KEY', 'commercial', { liveEvents: true }),
    createUnconfiguredCommercialAdapter('wyscout', 'HUDL_WYSCOUT_API_KEY', 'enterprise', { liveEvents: true }),
    createUnconfiguredCommercialAdapter('soccernet', 'SOCCERNET_RESEARCH_TOKEN', 'research', { spatialTracking: true }),
  ]
}

export {
  createCommercialAdapters,
  type CommercialFootballAdapter,
  type NormalizedFixture,
  type NormalizedPlayerStat,
  type NormalizeOptions,
} from './adapters/commercial-adapters.ts'

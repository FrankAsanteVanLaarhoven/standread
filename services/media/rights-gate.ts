export interface StreamRightsRecord {
  streamId: string
  title: string
  sourceType: 'creator-original' | 'standread-gameplay' | 'authorized-match-feed' | 'unauthorized-broadcast'
  rightsGranted: boolean
  allowedTerritories: readonly string[] // ['*'] for global original creator streams
  requiredTier: 'free' | 'pro' | 'enterprise'
  expiresAtIso: string
  playbackUrl?: string
}

export interface PlaybackRequest {
  stream: StreamRightsRecord
  viewerTerritory: string
  viewerTier: 'free' | 'pro' | 'enterprise'
  nowIso?: string
}

export type PlaybackDecision =
  | { allowed: true; status: 200; streamId: string; title: string; playbackUrl: string; sourceType: StreamRightsRecord['sourceType'] }
  | { allowed: false; status: 403; streamId: string; reason: string }

const TIER_RANK: Record<'free' | 'pro' | 'enterprise', number> = { free: 0, pro: 1, enterprise: 2 }

/**
 * Fail-closed rights, territory, expiry, and entitlement enforcement for Standread Live.
 * Never returns a playback URL when ANY check fails or source is unauthorized.
 */
export function evaluatePlaybackRights(req: PlaybackRequest): PlaybackDecision {
  const { stream, viewerTerritory, viewerTier } = req
  const nowMs = Date.parse(req.nowIso ?? new Date().toISOString())
  const expMs = Date.parse(stream.expiresAtIso)

  if (stream.sourceType === 'unauthorized-broadcast') {
    return { allowed: false, status: 403, streamId: stream.streamId, reason: 'UNAUTHORIZED_BROADCAST_PROHIBITED' }
  }
  if (!stream.rightsGranted) {
    return { allowed: false, status: 403, streamId: stream.streamId, reason: 'RIGHTS_NOT_GRANTED' }
  }
  if (!Number.isFinite(expMs) || expMs <= nowMs) {
    return { allowed: false, status: 403, streamId: stream.streamId, reason: 'RIGHTS_EXPIRED' }
  }
  const territoryUpper = viewerTerritory.trim().toUpperCase()
  const territoryOk = stream.allowedTerritories.includes('*') || stream.allowedTerritories.includes(territoryUpper)
  if (!territoryUpper || !territoryOk) {
    return { allowed: false, status: 403, streamId: stream.streamId, reason: 'TERRITORY_RESTRICTED' }
  }
  if (TIER_RANK[viewerTier] < TIER_RANK[stream.requiredTier]) {
    return { allowed: false, status: 403, streamId: stream.streamId, reason: 'ENTITLEMENT_INSUFFICIENT' }
  }
  if (!stream.playbackUrl) {
    return { allowed: false, status: 403, streamId: stream.streamId, reason: 'STREAM_INGEST_UNAVAILABLE' }
  }

  return {
    allowed: true,
    status: 200,
    streamId: stream.streamId,
    title: stream.title,
    playbackUrl: stream.playbackUrl,
    sourceType: stream.sourceType,
  }
}

export const LAWFUL_STREAM_CATALOG: readonly StreamRightsRecord[] = [
  {
    streamId: 'creator-tactical-desk',
    title: 'Standread Tactical Desk (Original Creator Audio/Video)',
    sourceType: 'creator-original',
    rightsGranted: true,
    allowedTerritories: ['*'],
    requiredTier: 'free',
    expiresAtIso: '2030-01-01T00:00:00Z',
    // Explicitly no fabricated third-party CDN URL until AWS IVS channel is provisioned.
    playbackUrl: undefined,
  },
  {
    streamId: 'standread-ue5-vertical-slice',
    title: 'Standread Play — UE 5.8.3 Vertical Slice Feed',
    sourceType: 'standread-gameplay',
    rightsGranted: true,
    allowedTerritories: ['*'],
    requiredTier: 'free',
    expiresAtIso: '2030-01-01T00:00:00Z',
    playbackUrl: undefined,
  },
]


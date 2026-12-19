import { NextResponse } from 'next/server'
import { LAWFUL_STREAM_CATALOG, evaluatePlaybackRights } from '@/services/media/rights-gate'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const streamId = url.searchParams.get('streamId')
  const territory = url.searchParams.get('territory') ?? 'GB'
  const viewerTier = 'free' as const

  if (streamId) {
    const stream = LAWFUL_STREAM_CATALOG.find((s) => s.streamId === streamId)
    if (!stream) {
      return NextResponse.json({ allowed: false, status: 403, streamId, reason: 'STREAM_NOT_FOUND_OR_UNAUTHORIZED' }, { status: 403 })
    }
    const decision = evaluatePlaybackRights({ stream, viewerTerritory: territory, viewerTier })
    return NextResponse.json(decision, { status: decision.status })
  }

  return NextResponse.json({
    policy: 'fail-closed',
    notice: 'Original creator streams and authorized Standread feeds only. Zero unauthorized broadcast retransmission.',
    streams: LAWFUL_STREAM_CATALOG.map((s) => ({
      streamId: s.streamId,
      title: s.title,
      sourceType: s.sourceType,
      requiredTier: s.requiredTier,
      playbackReady: Boolean(s.playbackUrl),
    })),
  })
}


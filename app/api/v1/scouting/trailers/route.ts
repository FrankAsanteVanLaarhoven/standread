import { NextResponse } from 'next/server'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const trailerRequestSchema = z.object({
  playerId: z.string().regex(/^sr-plr-[a-zA-Z0-9_-]+$/),
  position: z.enum(['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'WINGER', 'STRIKER']),
  product: z.enum(['SHOWCASE_REEL', 'BALANCED_SCOUTING_REEL', 'COMPLETE_ACTION_REEL']),
  clips: z.array(z.object({
    clipId: z.string().min(1),
    rightsGranted: z.boolean(),
    derivativeTrailerAllowed: z.boolean(),
    durationS: z.number().positive(),
    isUnsuccessful: z.boolean().default(false),
  })).min(1),
})

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const parsed = trailerRequestSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_TRAILER_REQUEST', issues: parsed.error.issues }, { status: 400 })
  }
  const { product, clips } = parsed.data

  // Fail closed on ANY clip lacking footage or derivative-trailer rights.
  for (const clip of clips) {
    if (!clip.rightsGranted) {
      return NextResponse.json({ allowed: false, reason: 'FOOTAGE_RIGHTS_REQUIRED', clipId: clip.clipId }, { status: 403 })
    }
    if (!clip.derivativeTrailerAllowed) {
      return NextResponse.json({ allowed: false, reason: 'DERIVATIVE_TRAILER_RIGHTS_REQUIRED', clipId: clip.clipId }, { status: 403 })
    }
  }
  const selected = product === 'SHOWCASE_REEL' ? clips.filter((c) => !c.isUnsuccessful) : clips
  if (selected.length === 0) {
    return NextResponse.json({ allowed: false, reason: 'SHOWCASE_REEL_NO_POSITIVE_CLIPS' }, { status: 422 })
  }
  if (product === 'BALANCED_SCOUTING_REEL' && !selected.some((c) => c.isUnsuccessful)) {
    return NextResponse.json({ allowed: false, reason: 'BALANCED_REEL_REQUIRES_LIMITATION_CLIPS' }, { status: 422 })
  }
  const totalS = selected.reduce((acc, c) => acc + c.durationS, 0)
  if ((product === 'SHOWCASE_REEL' || product === 'BALANCED_SCOUTING_REEL') && (totalS < 120 || totalS > 180)) {
    return NextResponse.json({ allowed: false, reason: 'TRAILER_DURATION_OUT_OF_RANGE', totalDurationS: totalS }, { status: 422 })
  }
  return NextResponse.json({
    allowed: true,
    visualizationMode: 'ORIGINAL_FOOTAGE',
    product,
    clipCount: selected.length,
    totalDurationS: Number(totalS.toFixed(2)),
    renderStatus: 'PLAN_READY_FFMPEG_REQUIRED',
  })
}


import { NextResponse } from 'next/server'
import { z } from 'zod'
import { logPythonFailure, runPythonCli } from '@/lib/python-cli'
import { SYNTHETIC_LAB_SCOUTING_POOL } from '@/lib/synthetic-lab'

export const dynamic = 'force-dynamic'

const studioComposeSchema = z.object({
  playerId: z.string().min(1).optional(),
  product: z.enum(['SHOWCASE_REEL', 'BALANCED_SCOUTING_REEL', 'COMPLETE_ACTION_REEL']).default('BALANCED_SCOUTING_REEL'),
  visualizationMode: z.enum([
    'ORIGINAL_FOOTAGE',
    'OBSERVED_RECONSTRUCTION',
    'ESTIMATED_RECONSTRUCTION',
    'TACTICAL_SIMULATION',
  ]).default('ORIGINAL_FOOTAGE'),
  includeUnrightedProbe: z.boolean().default(false),
})

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const parsed = studioComposeSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_STUDIO_REQUEST', issues: parsed.error.issues }, { status: 400 })
  }

  const targetId = parsed.data.playerId ?? SYNTHETIC_LAB_SCOUTING_POOL[0]?.player_id
  const player = SYNTHETIC_LAB_SCOUTING_POOL.find((p) => p.player_id === targetId)
  if (!player) {
    return NextResponse.json({ error: 'PLAYER_NOT_FOUND', playerId: targetId }, { status: 404 })
  }

  try {
    const { stdout, stderr, exitCode } = await runPythonCli('services/scouting/cli_studio.py', {
      player,
      product: parsed.data.product,
      visualizationMode: parsed.data.visualizationMode,
      includeUnrightedProbe: parsed.data.includeUnrightedProbe,
    })

    let data: Record<string, unknown>
    try {
      data = JSON.parse(stdout) as Record<string, unknown>
    } catch {
      logPythonFailure('studio/compose', stderr || 'invalid json output')
      return NextResponse.json({ error: 'STUDIO_OUTPUT_PARSE_ERROR' }, { status: 500 })
    }

    if (exitCode === 3) {
      return NextResponse.json(
        {
          allowed: false,
          error: String(data.error ?? 'RIGHTS_DENIED'),
          detail: String(data.detail ?? 'MEDIA_RIGHTS_REQUIRED'),
          videoOutputUrl: null,
        },
        { status: 403 },
      )
    }
    if (exitCode !== 0) {
      return NextResponse.json(
        {
          allowed: false,
          error: String(data.error ?? 'STUDIO_COMPOSE_INVALID'),
          detail: String(data.detail ?? 'Invalid composition parameters'),
        },
        { status: 422 },
      )
    }

    return NextResponse.json({ allowed: true, ...data })
  } catch (err) {
    logPythonFailure('studio/compose', err)
    return NextResponse.json({ error: 'STUDIO_RUNTIME_ERROR' }, { status: 500 })
  }
}


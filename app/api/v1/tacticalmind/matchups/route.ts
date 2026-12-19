import { NextResponse } from 'next/server'
import { z } from 'zod'
import { logPythonFailure, runPythonCli } from '@/lib/python-cli'
import { SYNTHETIC_LAB_SQUAD } from '@/lib/synthetic-lab'

export const dynamic = 'force-dynamic'

const matchupRequestSchema = z.object({
  formation: z.enum(['4-3-3', '4-2-3-1', '3-5-2', '4-4-2']),
  venue: z.enum(['home', 'away', 'neutral']).default('home'),
  opponentStrength: z.number().min(20).max(100).default(70),
  xiIds: z
    .array(z.string().trim().min(1))
    .min(7)
    .max(11)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'xiIds must be unique' }),
})

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const parsed = matchupRequestSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_MATCHUP_REQUEST', issues: parsed.error.issues }, { status: 400 })
  }

  const byId = new Map(SYNTHETIC_LAB_SQUAD.map((p) => [p.player_id, p]))
  const unknownIds = parsed.data.xiIds.filter((id) => !byId.has(id))
  if (unknownIds.length > 0) {
    return NextResponse.json(
      { error: 'UNKNOWN_PLAYER_ID', unknownIds },
      { status: 400 },
    )
  }
  const xiPlayers = parsed.data.xiIds.map((id) => byId.get(id)!)

  try {
    const { stdout, stderr, exitCode } = await runPythonCli('services/tacticalmind/cli_matchups.py', {
      formation: parsed.data.formation,
      venue: parsed.data.venue,
      opponent_strength: parsed.data.opponentStrength,
      xi_players: xiPlayers,
    })

    let data: Record<string, unknown>
    try {
      data = JSON.parse(stdout) as Record<string, unknown>
    } catch {
      logPythonFailure('tacticalmind/matchups', stderr || 'invalid json output')
      return NextResponse.json({ error: 'MATCHUP_OUTPUT_PARSE_ERROR' }, { status: 500 })
    }
    if (exitCode !== 0) {
      return NextResponse.json({ error: String(data.error ?? 'MATCHUP_FAILED'), detail: data.detail }, { status: 400 })
    }
    return NextResponse.json({
      ...data,
      dataProvenance: 'SYNTHETIC_LAB_FIXTURE',
      notice: 'Contextual PvP duel estimates — probabilities are scoped to opponent strength, venue, and formation.',
    })
  } catch (err) {
    logPythonFailure('tacticalmind/matchups', err)
    return NextResponse.json({ error: 'MATCHUP_RUNTIME_ERROR' }, { status: 500 })
  }
}


import { NextResponse } from 'next/server'
import { z } from 'zod'
import { logPythonFailure, runPythonCli } from '@/lib/python-cli'
import { SYNTHETIC_LAB_SQUAD } from '@/lib/synthetic-lab'

export const dynamic = 'force-dynamic'

const briefingRequestSchema = z.object({
  opponentId: z.string().trim().min(1).max(60).default('opp-lab-1'),
  opponentName: z.string().trim().min(1).max(80).default('Harbour City Lab'),
  opponentFormation: z.enum(['4-3-3', '4-2-3-1', '3-5-2', '4-4-2']).default('4-3-3'),
  pressingIntensity: z.number().min(0).max(1).default(0.72),
  highLineHeight: z.number().min(0).max(1).default(0.70),
  setPieceThreat: z.number().min(0).max(1).default(0.58),
  defensiveWeaknesses: z.array(z.string().trim().min(1).max(80)).max(6).default([]),
  attackingStrengths: z.array(z.string().trim().min(1).max(80)).max(6).default([]),
  formation: z.enum(['4-3-3', '4-2-3-1', '3-5-2', '4-4-2']).default('4-3-3'),
  venue: z.enum(['home', 'away', 'neutral']).default('home'),
  opponentStrength: z.number().min(20).max(100).default(72),
  seed: z.number().int().default(42),
})

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const parsed = briefingRequestSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_COACH_BRIEFING_REQUEST', issues: parsed.error.issues }, { status: 400 })
  }

  try {
    const { stdout, stderr, exitCode } = await runPythonCli('services/tacticalmind/cli_coach.py', {
      ...parsed.data,
      squad: SYNTHETIC_LAB_SQUAD,
    })

    let data: Record<string, unknown>
    try {
      data = JSON.parse(stdout) as Record<string, unknown>
    } catch {
      logPythonFailure('coach/briefing', stderr || 'invalid json output')
      return NextResponse.json({ error: 'COACH_OUTPUT_PARSE_ERROR' }, { status: 500 })
    }

    if (exitCode === 3) {
      return NextResponse.json({ error: 'INFEASIBLE_SQUAD_CONSTRAINTS', detail: data.detail }, { status: 422 })
    }
    if (exitCode !== 0) {
      return NextResponse.json({ error: String(data.error ?? 'COACH_BRIEFING_FAILED'), detail: data.detail }, { status: 400 })
    }

    return NextResponse.json(data)
  } catch (err) {
    logPythonFailure('coach/briefing', err)
    return NextResponse.json({ error: 'COACH_RUNTIME_ERROR' }, { status: 500 })
  }
}


import { NextResponse } from 'next/server'
import { z } from 'zod'
import { logPythonFailure, runPythonCli } from '@/lib/python-cli'
import { SYNTHETIC_LAB_SCOUTING_POOL, SYNTHETIC_LAB_SQUAD } from '@/lib/synthetic-lab'

export const dynamic = 'force-dynamic'

const directorModelSchema = z.object({
  targetPlayerId: z.string().min(1).optional(),
  proposedFeeGbp: z.number().min(0).max(250_000_000).default(4_200_000),
  weeklyWageGbp: z.number().min(0).max(1_000_000).default(28_000),
  contractYears: z.number().int().min(1).max(7).default(4),
  agentFeePct: z.number().min(0).max(25).default(8),
  transferBudgetGbp: z.number().min(0).max(500_000_000).default(8_000_000),
  annualWageCapGbp: z.number().min(0).max(200_000_000).default(2_200_000),
  contractMonthsRemaining: z.number().int().min(1).max(60).default(24),
})

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const parsed = directorModelSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_DIRECTOR_REQUEST', issues: parsed.error.issues }, { status: 400 })
  }
  try {
    const { stdout, stderr, exitCode } = await runPythonCli('services/scouting/cli_director.py', {
      squad: SYNTHETIC_LAB_SQUAD,
      candidates: SYNTHETIC_LAB_SCOUTING_POOL,
      ...parsed.data,
    })
    let data: Record<string, unknown>
    try {
      data = JSON.parse(stdout) as Record<string, unknown>
    } catch {
      logPythonFailure('director/model', stderr || 'invalid json output')
      return NextResponse.json({ error: 'DIRECTOR_OUTPUT_PARSE_ERROR' }, { status: 500 })
    }
    if (exitCode === 4) {
      return NextResponse.json({ error: String(data.error ?? 'UNKNOWN_TARGET_PLAYER') }, { status: 404 })
    }
    if (exitCode !== 0) {
      return NextResponse.json({ error: String(data.error ?? 'DIRECTOR_MODEL_FAILED'), detail: data.detail }, { status: 400 })
    }
    return NextResponse.json(data)
  } catch (err) {
    logPythonFailure('director/model', err)
    return NextResponse.json({ error: 'DIRECTOR_RUNTIME_ERROR' }, { status: 500 })
  }
}


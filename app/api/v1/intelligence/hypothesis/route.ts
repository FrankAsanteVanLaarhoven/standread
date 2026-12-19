import { NextResponse } from 'next/server'
import { z } from 'zod'
import { logPythonFailure, runPythonCli } from '@/lib/python-cli'
import { SYNTHETIC_LAB_SQUAD } from '@/lib/synthetic-lab'

export const dynamic = 'force-dynamic'

const hypothesisSchema = z.object({
  questionType: z.enum(['formation_shift', 'venue_impact', 'high_line_vulnerability', 'striker_profile_swap']).default('formation_shift'),
  fromFormation: z.enum(['4-3-3', '4-2-3-1', '3-5-2', '4-4-2']).default('4-3-3'),
  toFormation: z.enum(['4-3-3', '4-2-3-1', '3-5-2', '4-4-2']).default('3-5-2'),
  venue: z.enum(['home', 'away', 'neutral']).default('away'),
  opponentStrength: z.number().min(20).max(100).default(78),
  strategy: z.enum([
    'best_overall',
    'opposition_specific',
    'high_pressing',
    'counterattacking',
    'possession',
    'defensive',
    'physical',
    'rotation',
    'youth_development',
    'second_leg',
  ]).default('opposition_specific'),
  seed: z.number().int().default(42),
})

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const parsed = hypothesisSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_HYPOTHESIS_REQUEST', issues: parsed.error.issues }, { status: 400 })
  }
  try {
    const { stdout, stderr, exitCode } = await runPythonCli('services/tacticalmind/cli_hypothesis.py', {
      ...parsed.data,
      squad: SYNTHETIC_LAB_SQUAD,
    })
    let data: Record<string, unknown>
    try {
      data = JSON.parse(stdout) as Record<string, unknown>
    } catch {
      logPythonFailure('intelligence/hypothesis', stderr || 'invalid json output')
      return NextResponse.json({ error: 'HYPOTHESIS_OUTPUT_PARSE_ERROR' }, { status: 500 })
    }
    if (exitCode === 3) {
      return NextResponse.json({ error: 'INFEASIBLE_SQUAD_CONSTRAINTS', detail: data.detail }, { status: 422 })
    }
    if (exitCode !== 0) {
      return NextResponse.json({ error: String(data.error ?? 'HYPOTHESIS_FAILED'), detail: data.detail }, { status: 400 })
    }
    return NextResponse.json(data)
  } catch (err) {
    logPythonFailure('intelligence/hypothesis', err)
    return NextResponse.json({ error: 'HYPOTHESIS_RUNTIME_ERROR' }, { status: 500 })
  }
}


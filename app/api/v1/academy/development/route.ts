import { NextResponse } from 'next/server'
import { z } from 'zod'
import { logPythonFailure, runPythonCli } from '@/lib/python-cli'
import { SYNTHETIC_LAB_SCOUTING_POOL, SYNTHETIC_LAB_SQUAD } from '@/lib/synthetic-lab'

export const dynamic = 'force-dynamic'

const academyRequestSchema = z.object({
  maxAge: z.number().int().min(18).max(24).default(23),
  position: z.enum(['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'WINGER', 'STRIKER']).nullable().optional(),
  horizonSeasons: z.number().int().min(1).max(5).default(3),
})

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const parsed = academyRequestSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_ACADEMY_REQUEST', issues: parsed.error.issues }, { status: 400 })
  }

  try {
    const { stdout, stderr, exitCode } = await runPythonCli('services/scouting/cli_academy.py', {
      candidates: SYNTHETIC_LAB_SCOUTING_POOL,
      squad: SYNTHETIC_LAB_SQUAD,
      maxAge: parsed.data.maxAge,
      position: parsed.data.position ?? null,
      horizonSeasons: parsed.data.horizonSeasons,
    })

    let data: Record<string, unknown>
    try {
      data = JSON.parse(stdout) as Record<string, unknown>
    } catch {
      logPythonFailure('academy/development', stderr || 'invalid json output')
      return NextResponse.json({ error: 'ACADEMY_OUTPUT_PARSE_ERROR' }, { status: 500 })
    }

    if (exitCode !== 0) {
      return NextResponse.json({ error: String(data.error ?? 'ACADEMY_ANALYSIS_FAILED') }, { status: 400 })
    }

    return NextResponse.json(data)
  } catch (err) {
    logPythonFailure('academy/development', err)
    return NextResponse.json({ error: 'ACADEMY_RUNTIME_ERROR' }, { status: 500 })
  }
}


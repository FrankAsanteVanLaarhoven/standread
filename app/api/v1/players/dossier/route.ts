import { NextResponse } from 'next/server'
import { z } from 'zod'
import { logPythonFailure, runPythonCli } from '@/lib/python-cli'
import { SYNTHETIC_LAB_SCOUTING_POOL } from '@/lib/synthetic-lab'

export const dynamic = 'force-dynamic'

const dossierQuerySchema = z.object({
  playerId: z.string().trim().min(1).max(80),
  compareWith: z.string().trim().min(1).max(80).optional(),
})

export async function GET(request: Request) {
  const url = new URL(request.url)
  const rawPlayerId = url.searchParams.has('playerId')
    ? (url.searchParams.get('playerId') ?? '')
    : SYNTHETIC_LAB_SCOUTING_POOL[0].player_id
  const rawCompareWith = url.searchParams.has('compareWith')
    ? (url.searchParams.get('compareWith') ?? '')
    : undefined
  const parsed = dossierQuerySchema.safeParse({
    playerId: rawPlayerId,
    compareWith: rawCompareWith === '' ? undefined : rawCompareWith,
  })
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_DOSSIER_QUERY', issues: parsed.error.issues }, { status: 400 })
  }

  try {
    const { stdout, stderr, exitCode } = await runPythonCli('services/scouting/cli_passport.py', {
      candidates: SYNTHETIC_LAB_SCOUTING_POOL,
      playerId: parsed.data.playerId,
      compareWith: parsed.data.compareWith ?? null,
    })
    let data: Record<string, unknown>
    try {
      data = JSON.parse(stdout) as Record<string, unknown>
    } catch {
      logPythonFailure('players/dossier', stderr || 'invalid json output')
      return NextResponse.json({ error: 'PASSPORT_OUTPUT_PARSE_ERROR' }, { status: 500 })
    }
    if (exitCode === 4) {
      return NextResponse.json(data, { status: 404 })
    }
    if (exitCode !== 0) {
      return NextResponse.json(data, { status: exitCode === 2 ? 400 : 500 })
    }
    return NextResponse.json(data)
  } catch (err) {
    logPythonFailure('players/dossier', err)
    return NextResponse.json({ error: 'PASSPORT_RUNTIME_ERROR' }, { status: 500 })
  }
}


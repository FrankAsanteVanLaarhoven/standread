import { execFile } from 'node:child_process'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { SYNTHETIC_LAB_SQUAD } from '@/lib/synthetic-lab'

export const dynamic = 'force-dynamic'

const PYTHON_BIN = process.env.STANDREAD_PYTHON_BIN || '/home/favl/miniforge3/envs/ml-torch/bin/python'

const matchupRequestSchema = z.object({
  formation: z.enum(['4-3-3', '4-2-3-1', '3-5-2', '4-4-2']),
  venue: z.enum(['home', 'away', 'neutral']).default('home'),
  opponentStrength: z.number().min(20).max(100).default(70),
  xiIds: z.array(z.string().min(1)).min(7).max(11),
})

function runPythonCli(scriptPath: string, inputObj: unknown): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      PYTHON_BIN,
      [scriptPath],
      { cwd: process.cwd(), timeout: 15_000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          const code = typeof (error as NodeJS.ErrnoException).code === 'number'
            ? Number((error as NodeJS.ErrnoException).code)
            : (error as { code?: number | string }).code === 'ENOENT' ? -1 : 1
          if (code === -1 || (error as { killed?: boolean }).killed) {
            reject(error)
            return
          }
          resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), exitCode: code })
          return
        }
        resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), exitCode: 0 })
      },
    )
    child.stdin?.write(JSON.stringify(inputObj))
    child.stdin?.end()
  })
}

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
  const xiPlayers = parsed.data.xiIds.map((id) => byId.get(id)).filter((p) => Boolean(p))
  if (xiPlayers.length < 7) {
    return NextResponse.json({ error: 'UNKNOWN_SQUAD_PLAYERS', detail: 'Provide at least 7 valid lab squad player IDs.' }, { status: 400 })
  }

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
      return NextResponse.json({ error: 'MATCHUP_OUTPUT_PARSE_ERROR', stderr: stderr.slice(0, 400) }, { status: 500 })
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
    return NextResponse.json({ error: 'MATCHUP_RUNTIME_ERROR', detail: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}


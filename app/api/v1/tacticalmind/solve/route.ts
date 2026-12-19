import { execFile } from 'node:child_process'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { SYNTHETIC_LAB_SQUAD } from '@/lib/synthetic-lab'

export const dynamic = 'force-dynamic'

const PYTHON_BIN = process.env.STANDREAD_PYTHON_BIN || '/home/favl/miniforge3/envs/ml-torch/bin/python'

const playerSchema = z.object({
  player_id: z.string().min(1),
  age: z.number().int().min(15).max(45),
  positions: z.array(z.enum(['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'WINGER', 'STRIKER'])).min(1),
  available: z.boolean().default(true),
  eligible: z.boolean().default(true),
  tactical_suitability: z.number().min(0).max(100).default(75),
  matchup_advantage: z.number().min(0).max(100).default(75),
  collective_chemistry: z.number().min(0).max(100).default(75),
  form_readiness: z.number().min(0).max(100).default(75),
  workload_risk: z.number().min(0).max(100).default(25),
})

const solveRequestSchema = z.object({
  formation: z.enum(['4-3-3', '4-2-3-1', '3-5-2', '4-4-2']),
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
  ]),
  topK: z.number().int().min(1).max(5).default(3),
  opponentStrength: z.number().min(20).max(100).default(70),
  seed: z.number().int().default(42),
  nTrials: z.number().int().min(100).max(5000).default(2000),
  squad: z.array(playerSchema).min(1).optional(),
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
  const parsed = solveRequestSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_SOLVE_REQUEST', issues: parsed.error.issues }, { status: 400 })
  }

  const usesSynthetic = !parsed.data.squad
  const squad = parsed.data.squad ?? SYNTHETIC_LAB_SQUAD

  try {
    const { stdout, stderr, exitCode } = await runPythonCli('services/tacticalmind/cli_solve.py', {
      formation: parsed.data.formation,
      strategy: parsed.data.strategy,
      top_k: parsed.data.topK,
      opponent_strength: parsed.data.opponentStrength,
      seed: parsed.data.seed,
      n_trials: parsed.data.nTrials,
      squad,
    })

    let data: Record<string, unknown>
    try {
      data = JSON.parse(stdout) as Record<string, unknown>
    } catch {
      return NextResponse.json({ error: 'SOLVER_OUTPUT_PARSE_ERROR', stderr: stderr.slice(0, 400) }, { status: 500 })
    }

    if (exitCode === 3 || data.error === 'INFEASIBLE_SQUAD_CONSTRAINTS') {
      return NextResponse.json({
        error: 'INFEASIBLE_SQUAD_CONSTRAINTS',
        detail: data.detail ?? 'Squad cannot satisfy formation slot, availability, or eligibility constraints.',
      }, { status: 422 })
    }
    if (exitCode !== 0) {
      return NextResponse.json({ error: String(data.error ?? 'SOLVER_FAILED'), detail: data.detail }, { status: exitCode === 2 ? 400 : 500 })
    }

    return NextResponse.json({
      ...data,
      solverLatencyMs: data.latencyMs,
      dataProvenance: usesSynthetic ? 'SYNTHETIC_LAB_FIXTURE' : 'CALLER_SUPPLIED',
      visualizationMode: 'TACTICAL_SIMULATION',
      counterfactualNotice: 'SciPy HiGHS MILP + Monte Carlo counterfactual estimate — NOT a guaranteed match outcome.',
    })
  } catch (err) {
    return NextResponse.json(
      { error: 'SOLVER_RUNTIME_ERROR', detail: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    )
  }
}

import { execFile } from 'node:child_process'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { SYNTHETIC_LAB_SCOUTING_POOL } from '@/lib/synthetic-lab'

export const dynamic = 'force-dynamic'

const PYTHON_BIN = process.env.STANDREAD_PYTHON_BIN || '/home/favl/miniforge3/envs/ml-torch/bin/python'

const candidateSchema = z.object({
  player_id: z.string().min(1),
  name: z.string().optional(),
  club: z.string().optional(),
  position: z.enum(['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'WINGER', 'STRIKER']),
  preferred_foot: z.enum(['Left', 'Right']),
  age: z.number().int().min(15).max(45),
  estimated_value_gbp: z.number().min(0),
  league_code: z.string().min(1),
  league_strength_factor: z.number().positive().default(1.0),
  possession_adjustment: z.number().positive().default(1.0),
  opponent_adjustment: z.number().positive().default(1.0),
  minutes_played: z.number().int().min(0),
  data_coverage: z.number().min(0).max(1),
  tactical_fit: z.number().min(0).max(1).default(0.75),
  raw_percentiles: z.record(z.string(), z.number().min(0).max(100)),
  supporting_clip_ids: z.array(z.string()).default([]),
})

const evaluateRequestSchema = z.object({
  position: z.enum(['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'WINGER', 'STRIKER']),
  preferredFoot: z.enum(['Left', 'Right']).nullable().optional(),
  ageMin: z.number().int().min(15).max(45).default(16),
  ageMax: z.number().int().min(15).max(45).default(40),
  maxValueGbp: z.number().min(0).nullable().optional(),
  requireSufficientEvidence: z.boolean().default(false),
  candidates: z.array(candidateSchema).optional(),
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
  const parsed = evaluateRequestSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_EVALUATE_REQUEST', issues: parsed.error.issues }, { status: 400 })
  }

  const usesSynthetic = !parsed.data.candidates
  const candidates = parsed.data.candidates ?? SYNTHETIC_LAB_SCOUTING_POOL

  try {
    const { stdout, stderr, exitCode } = await runPythonCli('services/scouting/cli_evaluate.py', {
      query: {
        position: parsed.data.position,
        preferred_foot: parsed.data.preferredFoot ?? null,
        age_min: parsed.data.ageMin,
        age_max: parsed.data.ageMax,
        max_value_gbp: parsed.data.maxValueGbp ?? null,
        require_sufficient_evidence: parsed.data.requireSufficientEvidence,
      },
      candidates,
    })

    let data: Record<string, unknown>
    try {
      data = JSON.parse(stdout) as Record<string, unknown>
    } catch {
      return NextResponse.json({ error: 'EVALUATOR_OUTPUT_PARSE_ERROR', stderr: stderr.slice(0, 400) }, { status: 500 })
    }

    if (exitCode !== 0) {
      return NextResponse.json({ error: String(data.error ?? 'EVALUATOR_FAILED'), detail: data.detail }, { status: exitCode === 2 ? 400 : 500 })
    }

    return NextResponse.json({
      ...data,
      dataProvenance: usesSynthetic ? 'SYNTHETIC_LAB_FIXTURE' : 'CALLER_SUPPLIED',
      medicalDomainIncluded: false,
      notice: usesSynthetic
        ? 'Synthetic lab scouting pool — formulas and uncertainty calculations are live Python outputs, not real player data.'
        : 'Caller-supplied candidate pool evaluated via formula-traced Python engine.',
    })
  } catch (err) {
    return NextResponse.json(
      { error: 'EVALUATOR_RUNTIME_ERROR', detail: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    )
  }
}


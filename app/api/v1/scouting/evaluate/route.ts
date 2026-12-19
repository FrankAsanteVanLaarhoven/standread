import { NextResponse } from 'next/server'
import { z } from 'zod'
import { logPythonFailure, runPythonCli } from '@/lib/python-cli'
import { SYNTHETIC_LAB_SCOUTING_POOL } from '@/lib/synthetic-lab'

export const dynamic = 'force-dynamic'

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

const evaluateRequestSchema = z
  .object({
    position: z.enum(['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'WINGER', 'STRIKER']),
    preferredFoot: z.enum(['Left', 'Right']).nullable().optional(),
    ageMin: z.number().int().min(15).max(45).default(16),
    ageMax: z.number().int().min(15).max(45).default(40),
    maxValueGbp: z.number().min(0).nullable().optional(),
    requireSufficientEvidence: z.boolean().default(false),
    candidates: z.array(candidateSchema).optional(),
  })
  .refine((d) => d.ageMin <= d.ageMax, { message: 'ageMin must be <= ageMax' })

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
      logPythonFailure('scouting/evaluate', stderr || 'invalid json output')
      return NextResponse.json({ error: 'EVALUATOR_OUTPUT_PARSE_ERROR' }, { status: 500 })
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
    logPythonFailure('scouting/evaluate', err)
    return NextResponse.json({ error: 'EVALUATOR_RUNTIME_ERROR' }, { status: 500 })
  }
}


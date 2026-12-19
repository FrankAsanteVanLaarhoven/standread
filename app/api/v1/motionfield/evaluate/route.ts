import { NextResponse } from 'next/server'
import { z } from 'zod'
import { logPythonFailure, runPythonCli } from '@/lib/python-cli'

export const dynamic = 'force-dynamic'

const motionFieldSchema = z.object({
  datasetId: z.string().min(1).default('mf-lab-mocap-01'),
  provenance: z.enum(['MEASURED_MOCAP', 'INFERRED_VIDEO', 'SYNTHETIC']).default('MEASURED_MOCAP'),
  commercialAnimationLicense: z.boolean().default(true),
  athleteConsentRecorded: z.boolean().default(true),
  split: z.enum(['train', 'val', 'test']).default('train'),
  contactNoiseCm: z.number().min(0).max(25).default(2.1),
  skateNoiseCm: z.number().min(0).max(10).default(0.35),
  seed: z.number().int().default(42),
})

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const parsed = motionFieldSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_MOTIONFIELD_REQUEST', issues: parsed.error.issues }, { status: 400 })
  }
  try {
    const { stdout, stderr, exitCode } = await runPythonCli('motionfield/cli_evaluate.py', parsed.data, {
      kind: 'torch',
      timeoutMs: 25_000,
    })
    let data: Record<string, unknown>
    try {
      data = JSON.parse(stdout) as Record<string, unknown>
    } catch {
      logPythonFailure('motionfield/evaluate', stderr || 'invalid json output')
      return NextResponse.json({ error: 'MOTIONFIELD_OUTPUT_PARSE_ERROR' }, { status: 500 })
    }
    if (exitCode === 3) return NextResponse.json(data, { status: 403 })
    if (exitCode === 4) return NextResponse.json(data, { status: 422 })
    if (exitCode !== 0) return NextResponse.json(data, { status: exitCode === 2 ? 400 : 500 })
    return NextResponse.json({
      ...data,
      dataProvenance: 'SYNTHETIC_LAB_FIXTURE',
      notice: 'Deterministic PyTorch contact/skate evaluation behind fail-closed consent, licensing, and split-isolation gates.',
    })
  } catch (err) {
    logPythonFailure('motionfield/evaluate', err)
    return NextResponse.json({ error: 'MOTIONFIELD_RUNTIME_ERROR' }, { status: 500 })
  }
}


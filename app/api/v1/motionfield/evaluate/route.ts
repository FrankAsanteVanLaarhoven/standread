import { execFile } from 'node:child_process'
import { NextResponse } from 'next/server'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const TORCH_PYTHON_BIN = process.env.STANDREAD_TORCH_PYTHON_BIN || '/home/favl/.venv-train/bin/python'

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

function runPythonCli(scriptPath: string, inputObj: unknown): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      TORCH_PYTHON_BIN,
      [scriptPath],
      { cwd: process.cwd(), timeout: 25_000, maxBuffer: 4 * 1024 * 1024 },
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
  const parsed = motionFieldSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_MOTIONFIELD_REQUEST', issues: parsed.error.issues }, { status: 400 })
  }
  try {
    const { stdout, stderr, exitCode } = await runPythonCli('motionfield/cli_evaluate.py', parsed.data)
    let data: Record<string, unknown>
    try {
      data = JSON.parse(stdout) as Record<string, unknown>
    } catch {
      return NextResponse.json({ error: 'MOTIONFIELD_OUTPUT_PARSE_ERROR', stderr: stderr.slice(0, 400) }, { status: 500 })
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
    return NextResponse.json({ error: 'MOTIONFIELD_RUNTIME_ERROR', detail: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}


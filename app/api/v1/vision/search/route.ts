import { execFile } from 'node:child_process'
import { NextResponse } from 'next/server'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const PYTHON_BIN = process.env.STANDREAD_PYTHON_BIN || '/home/favl/miniforge3/envs/ml-torch/bin/python'

const searchSchema = z.object({
  query: z.string().max(160).default(''),
  actionType: z.string().nullable().optional(),
  position: z.enum(['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'WINGER', 'STRIKER']).nullable().optional(),
  includeLimitations: z.boolean().default(true),
  simulatedDriftMs: z.number().min(0).max(3000).default(180),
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
  const parsed = searchSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_VISION_SEARCH', issues: parsed.error.issues }, { status: 400 })
  }
  try {
    const { stdout, stderr, exitCode } = await runPythonCli('services/vision/cli_vision.py', parsed.data)
    let data: Record<string, unknown>
    try {
      data = JSON.parse(stdout) as Record<string, unknown>
    } catch {
      return NextResponse.json({ error: 'VISION_OUTPUT_PARSE_ERROR', stderr: stderr.slice(0, 400) }, { status: 500 })
    }
    if (exitCode !== 0) {
      return NextResponse.json(data, { status: 400 })
    }
    return NextResponse.json(data)
  } catch (err) {
    return NextResponse.json({ error: 'VISION_RUNTIME_ERROR', detail: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

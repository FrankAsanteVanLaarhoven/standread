import { NextResponse } from 'next/server'
import { z } from 'zod'
import { logPythonFailure, runPythonCli } from '@/lib/python-cli'

export const dynamic = 'force-dynamic'

const searchSchema = z.object({
  query: z.string().max(160).default(''),
  actionType: z.string().trim().max(40).nullable().optional(),
  position: z.enum(['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'WINGER', 'STRIKER']).nullable().optional(),
  includeLimitations: z.boolean().default(true),
  simulatedDriftMs: z.number().min(0).max(3000).default(180),
})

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
      logPythonFailure('vision/search', stderr || 'invalid json output')
      return NextResponse.json({ error: 'VISION_OUTPUT_PARSE_ERROR' }, { status: 500 })
    }
    if (exitCode !== 0) {
      return NextResponse.json(data, { status: 400 })
    }
    return NextResponse.json(data)
  } catch (err) {
    logPythonFailure('vision/search', err)
    return NextResponse.json({ error: 'VISION_RUNTIME_ERROR' }, { status: 500 })
  }
}


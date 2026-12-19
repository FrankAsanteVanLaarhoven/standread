import { NextResponse } from 'next/server'
import { z } from 'zod'
import { logPythonFailure, runPythonCli } from '@/lib/python-cli'

export const dynamic = 'force-dynamic'

const forecastSchema = z.object({
  homeTeam: z.string().min(1).default('Northbridge Lab'),
  awayTeam: z.string().min(1).default('Harbour City Lab'),
  venue: z.enum(['home', 'away', 'neutral']).default('home'),
  homeAttack: z.number().min(0.3).max(3.5).default(1.55),
  homeDefense: z.number().min(0.3).max(3.5).default(0.95),
  awayAttack: z.number().min(0.3).max(3.5).default(1.25),
  awayDefense: z.number().min(0.3).max(3.5).default(1.15),
  rho: z.number().min(-0.25).max(0.25).default(-0.04),
})

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const parsed = forecastSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_FORECAST_REQUEST', issues: parsed.error.issues }, { status: 400 })
  }
  try {
    const { stdout, stderr, exitCode } = await runPythonCli('services/forecasting/cli_forecast.py', parsed.data)
    let data: Record<string, unknown>
    try {
      data = JSON.parse(stdout) as Record<string, unknown>
    } catch {
      logPythonFailure('intelligence/forecast', stderr || 'invalid json output')
      return NextResponse.json({ error: 'FORECAST_OUTPUT_PARSE_ERROR' }, { status: 500 })
    }
    if (exitCode !== 0) {
      return NextResponse.json({ error: String(data.error ?? 'FORECAST_FAILED'), detail: data.detail }, { status: 400 })
    }
    return NextResponse.json(data)
  } catch (err) {
    logPythonFailure('intelligence/forecast', err)
    return NextResponse.json({ error: 'FORECAST_RUNTIME_ERROR' }, { status: 500 })
  }
}


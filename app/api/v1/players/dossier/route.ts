import { execFile } from 'node:child_process'
import { NextResponse } from 'next/server'
import { SYNTHETIC_LAB_SCOUTING_POOL } from '@/lib/synthetic-lab'

export const dynamic = 'force-dynamic'

const PYTHON_BIN = process.env.STANDREAD_PYTHON_BIN || '/home/favl/miniforge3/envs/ml-torch/bin/python'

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

export async function GET(request: Request) {
  const url = new URL(request.url)
  const playerId = url.searchParams.get('playerId') ?? SYNTHETIC_LAB_SCOUTING_POOL[0].player_id
  const compareWith = url.searchParams.get('compareWith') ?? undefined

  try {
    const { stdout, stderr, exitCode } = await runPythonCli('services/scouting/cli_passport.py', {
      candidates: SYNTHETIC_LAB_SCOUTING_POOL,
      playerId,
      compareWith: compareWith || null,
    })
    let data: Record<string, unknown>
    try {
      data = JSON.parse(stdout) as Record<string, unknown>
    } catch {
      return NextResponse.json({ error: 'PASSPORT_OUTPUT_PARSE_ERROR', stderr: stderr.slice(0, 400) }, { status: 500 })
    }
    if (exitCode === 4) {
      return NextResponse.json(data, { status: 404 })
    }
    if (exitCode !== 0) {
      return NextResponse.json(data, { status: exitCode === 2 ? 400 : 500 })
    }
    return NextResponse.json(data)
  } catch (err) {
    return NextResponse.json({ error: 'PASSPORT_RUNTIME_ERROR', detail: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}


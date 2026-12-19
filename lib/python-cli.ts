import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

export type PythonRuntimeKind = 'default' | 'torch'

export interface PythonCliOptions {
  kind?: PythonRuntimeKind
  timeoutMs?: number
  maxBuffer?: number
}

export interface PythonCliResult {
  stdout: string
  stderr: string
  exitCode: number
}

function firstExisting(candidates: Array<string | undefined | null>): string | null {
  for (const candidate of candidates) {
    if (candidate && candidate.trim().length > 0 && existsSync(candidate)) {
      return candidate
    }
  }
  return null
}

/**
 * Resolve a Python interpreter without hardcoding personal absolute paths.
 */
export function resolvePythonBin(kind: PythonRuntimeKind = 'default'): string {
  const home = process.env.HOME
  const venv = process.env.VIRTUAL_ENV
  if (kind === 'torch') {
    if (process.env.STANDREAD_TORCH_PYTHON_BIN?.trim()) {
      return process.env.STANDREAD_TORCH_PYTHON_BIN.trim()
    }
    if (process.env.STANDREAD_PYTHON_BIN?.trim()) {
      return process.env.STANDREAD_PYTHON_BIN.trim()
    }
    return (
      firstExisting([
        venv ? path.join(venv, 'bin', 'python') : null,
        home ? path.join(home, '.venv-train', 'bin', 'python') : null,
      ]) ?? 'python3'
    )
  }

  if (process.env.STANDREAD_PYTHON_BIN?.trim()) {
    return process.env.STANDREAD_PYTHON_BIN.trim()
  }
  return (
    firstExisting([
      venv ? path.join(venv, 'bin', 'python') : null,
      home ? path.join(home, 'miniforge3', 'envs', 'ml-torch', 'bin', 'python') : null,
    ]) ?? 'python3'
  )
}

export function logPythonFailure(tag: string, detail: unknown): void {
  const msg = detail instanceof Error ? detail.message : String(detail ?? 'unknown error')
  console.error(`[standread:${tag}]`, msg.slice(0, 800))
}

export function runPythonCli(
  scriptPath: string,
  inputObj: unknown,
  options: PythonCliOptions = {},
): Promise<PythonCliResult> {
  const pythonBin = resolvePythonBin(options.kind ?? 'default')
  const timeout = options.timeoutMs ?? 15_000
  const maxBuffer = options.maxBuffer ?? 4 * 1024 * 1024

  return new Promise((resolve, reject) => {
    const child = execFile(
      pythonBin,
      [scriptPath],
      { cwd: process.cwd(), timeout, maxBuffer },
      (error, stdout, stderr) => {
        if (error) {
          const errnoCode = (error as NodeJS.ErrnoException).code
          const code = typeof errnoCode === 'number'
            ? errnoCode
            : errnoCode === 'ENOENT' ? -1 : 1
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
    child.stdin?.on('error', () => {
      // Prevent unhandled EPIPE if the interpreter exits before reading stdin (e.g. ENOENT).
    })
    child.stdin?.write(JSON.stringify(inputObj))
    child.stdin?.end()
  })
}


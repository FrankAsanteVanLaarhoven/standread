import { readFile, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const STORE_PATH = process.env.STANDREAD_SCENARIOS_FILE || '/tmp/standread-scenarios.json'
const MAX_SCENARIOS = 20

const savedScenarioSchema = z
  .object({
    label: z.string().trim().min(1).max(80),
    formation: z.enum(['4-3-3', '4-2-3-1', '3-5-2', '4-4-2']),
    venue: z.enum(['home', 'away', 'neutral']),
    mode: z.enum(['pre_match', 'in_play']).default('pre_match'),
    activePlayersCount: z.number().int().min(7).max(11).default(11),
    opponentStrength: z.number().min(20).max(100).default(70),
    xiIds: z.array(z.string().trim().min(1)).length(11),
    winProb: z.number().min(0).max(1),
    drawProb: z.number().min(0).max(1),
    lossProb: z.number().min(0).max(1),
    projectedXg: z.number().min(0),
    projectedXga: z.number().min(0),
  })
  .refine(
    (d) => Math.abs(d.winProb + d.drawProb + d.lossProb - 1) <= 1e-3,
    { message: 'outcome probabilities must sum to 1' },
  )

const idQuerySchema = z.string().trim().min(1).max(80)

export interface StoredScenario {
  id: string
  createdAt: string
  label: string
  formation: string
  venue: string
  mode: string
  activePlayersCount: number
  opponentStrength: number
  xiIds: string[]
  winProb: number
  drawProb: number
  lossProb: number
  projectedXg: number
  projectedXga: number
  dataProvenance: 'SYNTHETIC_LAB_FIXTURE'
}

async function readStore(): Promise<StoredScenario[]> {
  try {
    const raw = await readFile(STORE_PATH, 'utf8')
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as StoredScenario[]) : []
  } catch {
    return []
  }
}

async function writeStore(items: StoredScenario[]): Promise<void> {
  await writeFile(STORE_PATH, JSON.stringify(items.slice(0, MAX_SCENARIOS), null, 2), 'utf8')
}

export async function GET() {
  const scenarios = await readStore()
  return NextResponse.json({
    storage: 'local-tmp-json',
    maxScenarios: MAX_SCENARIOS,
    dataProvenance: 'SYNTHETIC_LAB_FIXTURE',
    scenarios,
  })
}

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const parsed = savedScenarioSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_SAVED_SCENARIO', issues: parsed.error.issues }, { status: 400 })
  }

  const entry: StoredScenario = {
    id: `scn-${randomUUID().slice(0, 8)}`,
    createdAt: new Date().toISOString(),
    ...parsed.data,
    dataProvenance: 'SYNTHETIC_LAB_FIXTURE',
  }
  const current = await readStore()
  const updated = [entry, ...current].slice(0, MAX_SCENARIOS)
  await writeStore(updated)
  return NextResponse.json({ saved: true, scenario: entry, scenarios: updated }, { status: 201 })
}

export async function DELETE(request: Request) {
  const url = new URL(request.url)
  const idParsed = idQuerySchema.safeParse(url.searchParams.get('id'))
  if (!idParsed.success) {
    return NextResponse.json({ error: 'INVALID_SCENARIO_ID' }, { status: 400 })
  }
  const id = idParsed.data
  const current = await readStore()
  const updated = current.filter((s) => s.id !== id)
  if (updated.length === current.length) {
    return NextResponse.json({ error: 'SCENARIO_NOT_FOUND', id }, { status: 404 })
  }
  await writeStore(updated)
  return NextResponse.json({ deleted: true, id, scenarios: updated })
}


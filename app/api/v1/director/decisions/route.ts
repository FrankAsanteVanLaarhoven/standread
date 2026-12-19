import { readFile, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const STORE_PATH = process.env.STANDREAD_DIRECTOR_DECISIONS_FILE || '/tmp/standread-director-decisions.json'
const MAX_RECORDS = 30

const statusEnum = z.enum(['SHORTLISTED', 'SCOUT_ASSIGNED', 'COMMITTEE_APPROVED', 'REJECTED'])

const createSchema = z.object({
  playerId: z.string().min(1),
  name: z.string().min(1).max(80),
  position: z.enum(['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'WINGER', 'STRIKER']),
  proposedFeeGbp: z.number().min(0),
  annualBookCostGbp: z.number().min(0),
  note: z.string().max(280).default('Initial sporting director shortlist entry.'),
  evidenceClipIds: z.array(z.string()).default([]),
})

const patchSchema = z.object({
  id: z.string().trim().min(1).max(80),
  status: statusEnum,
  note: z.string().max(280).optional(),
  actor: z.string().trim().min(1).max(60).default('sporting-director-lab'),
})

const idQuerySchema = z.string().trim().min(1).max(80)

export interface AuditEntry {
  at: string
  actor: string
  status: z.infer<typeof statusEnum>
  note: string
}

export interface CommitteeDecision {
  id: string
  playerId: string
  name: string
  position: string
  proposedFeeGbp: number
  annualBookCostGbp: number
  status: z.infer<typeof statusEnum>
  evidenceClipIds: string[]
  createdAt: string
  updatedAt: string
  auditTrail: AuditEntry[]
  dataProvenance: 'SYNTHETIC_LAB_FIXTURE'
}

async function readStore(): Promise<CommitteeDecision[]> {
  try {
    const raw = await readFile(STORE_PATH, 'utf8')
    const data = JSON.parse(raw)
    return Array.isArray(data) ? (data as CommitteeDecision[]) : []
  } catch {
    return []
  }
}

async function writeStore(items: CommitteeDecision[]): Promise<void> {
  await writeFile(STORE_PATH, JSON.stringify(items.slice(0, MAX_RECORDS), null, 2), 'utf8')
}

export async function GET() {
  const decisions = await readStore()
  return NextResponse.json({
    storage: 'local-tmp-json',
    dataProvenance: 'SYNTHETIC_LAB_FIXTURE',
    decisions,
  })
}

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const parsed = createSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_DECISION', issues: parsed.error.issues }, { status: 400 })
  }
  const now = new Date().toISOString()
  const item: CommitteeDecision = {
    id: `dir-${randomUUID().slice(0, 8)}`,
    playerId: parsed.data.playerId,
    name: parsed.data.name,
    position: parsed.data.position,
    proposedFeeGbp: parsed.data.proposedFeeGbp,
    annualBookCostGbp: parsed.data.annualBookCostGbp,
    status: 'SHORTLISTED',
    evidenceClipIds: parsed.data.evidenceClipIds,
    createdAt: now,
    updatedAt: now,
    auditTrail: [{ at: now, actor: 'sporting-director-lab', status: 'SHORTLISTED', note: parsed.data.note }],
    dataProvenance: 'SYNTHETIC_LAB_FIXTURE',
  }
  const current = await readStore()
  const updated = [item, ...current].slice(0, MAX_RECORDS)
  await writeStore(updated)
  return NextResponse.json({ created: true, decision: item, decisions: updated }, { status: 201 })
}

export async function PATCH(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const parsed = patchSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_TRANSITION', issues: parsed.error.issues }, { status: 400 })
  }
  const current = await readStore()
  const idx = current.findIndex((d) => d.id === parsed.data.id)
  if (idx === -1) {
    return NextResponse.json({ error: 'DECISION_NOT_FOUND', id: parsed.data.id }, { status: 404 })
  }
  const now = new Date().toISOString()
  const target = current[idx]
  if (target.status === 'REJECTED' && parsed.data.status !== 'REJECTED') {
    return NextResponse.json(
      { error: 'INVALID_STATUS_TRANSITION', from: target.status, to: parsed.data.status },
      { status: 409 },
    )
  }
  const updatedItem: CommitteeDecision = {
    ...target,
    status: parsed.data.status,
    updatedAt: now,
    auditTrail: [
      ...target.auditTrail,
      { at: now, actor: parsed.data.actor, status: parsed.data.status, note: parsed.data.note ?? `Transitioned to ${parsed.data.status}` },
    ],
  }
  const updated = [...current]
  updated[idx] = updatedItem
  await writeStore(updated)
  return NextResponse.json({ updated: true, decision: updatedItem, decisions: updated })
}

export async function DELETE(request: Request) {
  const idParsed = idQuerySchema.safeParse(new URL(request.url).searchParams.get('id'))
  if (!idParsed.success) return NextResponse.json({ error: 'INVALID_DECISION_ID' }, { status: 400 })
  const id = idParsed.data
  const current = await readStore()
  const updated = current.filter((d) => d.id !== id)
  if (updated.length === current.length) return NextResponse.json({ error: 'DECISION_NOT_FOUND', id }, { status: 404 })
  await writeStore(updated)
  return NextResponse.json({ deleted: true, id, decisions: updated })
}


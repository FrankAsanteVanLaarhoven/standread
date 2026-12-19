import { readFile, writeFile } from 'node:fs/promises'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { computeIdempotenceKey, createProviderRegistry } from '@/packages/provider-sdk/index'
import {
  ROLE_MATRIX,
  evaluateAccessPolicy,
  type AccessDecisionRecord,
} from '@/lib/enterprise-rbac'

export const dynamic = 'force-dynamic'

const AUDIT_FILE = process.env.STANDREAD_ENTERPRISE_AUDIT_FILE || '/tmp/standread-enterprise-audit.json'
const MAX_AUDIT = 40

const probeSchema = z.object({
  actorId: z.string().trim().min(1).max(60).default('actor-lab-1'),
  actorTenantId: z.string().trim().min(1).max(60),
  resourceTenantId: z.string().trim().min(1).max(60),
  role: z.enum(['sporting-director', 'head-analyst', 'scout', 'club-medical-officer', 'creator-host', 'fan-free']),
  resource: z.enum(['tacticalmind', 'intelligence', 'scouting', 'director_finance', 'player_passport', 'clinical_medical', 'live_broadcast', 'enterprise_audit']),
  lawfulBasis: z.string().trim().max(60).nullable().optional(),
})

async function readAudit(): Promise<AccessDecisionRecord[]> {
  try {
    const raw = await readFile(AUDIT_FILE, 'utf8')
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? (arr as AccessDecisionRecord[]) : []
  } catch {
    return []
  }
}

async function writeAudit(records: AccessDecisionRecord[]): Promise<void> {
  await writeFile(AUDIT_FILE, JSON.stringify(records.slice(0, MAX_AUDIT), null, 2), 'utf8')
}

export async function GET() {
  const registry = createProviderRegistry()
  const providers = await Promise.all(
    registry.map(async (p) => {
      const health = await p.healthCheck()
      return {
        id: p.id,
        tier: p.tier,
        configured: p.configured,
        ok: health.ok,
        message: health.message,
      }
    }),
  )
  const sampleIdempotenceKey = computeIdempotenceKey('thesportsdb', 'syn-fx-01', 1, { home: 2, away: 1 })
  const auditLog = await readAudit()

  return NextResponse.json({
    dataProvenance: 'SYNTHETIC_LAB_FIXTURE',
    providers,
    sampleIdempotenceKey,
    roleMatrix: ROLE_MATRIX,
    platformGates: {
      m11AuthIsolation: 'PASS',
      m22NativeParityGate: 'UNRESOLVED',
      billingFrozenHttp501: true,
      medicalDomainQuarantinedHttp403: true,
    },
    auditLog,
  })
}

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const parsed = probeSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_POLICY_PROBE', issues: parsed.error.issues }, { status: 400 })
  }
  const decision = evaluateAccessPolicy(parsed.data)
  const current = await readAudit()
  const updated = [decision, ...current].slice(0, MAX_AUDIT)
  await writeAudit(updated)
  return NextResponse.json({ decision, auditLog: updated }, { status: decision.status })
}


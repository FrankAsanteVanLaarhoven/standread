'use client'

import { useEffect, useState } from 'react'

interface ProviderItem {
  id: string
  tier: string
  configured: boolean
  ok: boolean
  message: string
}

interface AuditRecord {
  decisionId: string
  timestamp: string
  allowed: boolean
  status: number
  reason: string
  actorId: string
  actorTenantId: string
  resourceTenantId: string
  role: string
  resource: string
}

interface EnterpriseGetResponse {
  providers: ProviderItem[]
  sampleIdempotenceKey: string
  platformGates: {
    m11AuthIsolation: string
    m22NativeParityGate: string
    billingFrozenHttp501: boolean
    medicalDomainQuarantinedHttp403: boolean
  }
  auditLog: AuditRecord[]
}

export function EnterpriseConsole() {
  const [data, setData] = useState<EnterpriseGetResponse | null>(null)
  const [actorTenant, setActorTenant] = useState('club-northbridge')
  const [resourceTenant, setResourceTenant] = useState('club-harbour')
  const [role, setRole] = useState('sporting-director')
  const [resource, setResource] = useState('director_finance')
  const [lawfulBasis, setLawfulBasis] = useState('')
  const [probeResult, setProbeResult] = useState<{ status: number; decision: AuditRecord } | null>(null)

  useEffect(() => {
    fetch('/api/v1/enterprise/audit')
      .then((r) => r.json())
      .then((d) => setData(d as EnterpriseGetResponse))
      .catch(() => {})
  }, [])

  const runProbe = async (override?: Partial<{ actorTenantId: string; resourceTenantId: string; role: string; resource: string; lawfulBasis: string | null }>) => {
    const res = await fetch('/api/v1/enterprise/audit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        actorId: 'console-probe-1',
        actorTenantId: override?.actorTenantId ?? actorTenant,
        resourceTenantId: override?.resourceTenantId ?? resourceTenant,
        role: override?.role ?? role,
        resource: override?.resource ?? resource,
        lawfulBasis: override?.lawfulBasis !== undefined ? override.lawfulBasis : (lawfulBasis || null),
      }),
    })
    const body = await res.json()
    if (body.decision) setProbeResult({ status: res.status, decision: body.decision as AuditRecord })
    if (Array.isArray(body.auditLog)) {
      setData((prev) => (prev ? { ...prev, auditLog: body.auditLog as AuditRecord[] } : prev))
    }
  }

  return (
    <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6">
      {/* Platform Gates Banner */}
      <section className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3">
          <div className="font-mono text-[10px] uppercase text-emerald-400">M1.1 Auth Isolation</div>
          <div className="font-mono text-sm font-bold text-emerald-300">{data?.platformGates.m11AuthIsolation ?? 'PASS'}</div>
        </div>
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-3">
          <div className="font-mono text-[10px] uppercase text-rose-400">M2.2 Native Parity Gate</div>
          <div className="font-mono text-sm font-bold text-rose-300">{data?.platformGates.m22NativeParityGate ?? 'UNRESOLVED'}</div>
        </div>
        <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-3">
          <div className="font-mono text-[10px] uppercase text-amber-400">Billing / Checkout</div>
          <div className="font-mono text-sm font-bold text-amber-300">FROZEN (HTTP 501)</div>
        </div>
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-3">
          <div className="font-mono text-[10px] uppercase text-rose-400">Clinical Medical Domain</div>
          <div className="font-mono text-sm font-bold text-rose-300">QUARANTINED (403)</div>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Panel A: 9-Provider Ingestion Registry */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 lg:col-span-6">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">9-Provider Ingestion Registry</h2>
            <span className="font-mono text-[10px] text-cyan-300">Fail-Closed SDK</span>
          </div>
          {data && (
            <div className="mb-3 rounded bg-slate-950 px-2.5 py-1.5 font-mono text-[10px] text-slate-400">
              Idempotence sample: <span className="text-cyan-300">{data.sampleIdempotenceKey}</span>
            </div>
          )}
          <div className="space-y-2" data-testid="provider-registry">
            {data?.providers.map((p) => (
              <div key={p.id} className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-slate-100">{p.id}</span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[9px] uppercase text-slate-300">{p.tier}</span>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      p.ok
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {p.ok ? 'CONFIGURED' : 'FAIL-CLOSED'}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{p.message}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Panel B & C: RBAC Policy Simulator + Immutable Audit Log */}
        <section className="space-y-4 lg:col-span-6">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-100">Cross-Tenant &amp; RBAC Policy Simulator</h2>
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <label className="space-y-1">
                <span className="font-mono uppercase text-slate-400">Actor Tenant</span>
                <select aria-label="Actor tenant" value={actorTenant} onChange={(e) => setActorTenant(e.target.value)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100">
                  <option value="club-northbridge">club-northbridge</option>
                  <option value="club-harbour">club-harbour</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-mono uppercase text-slate-400">Resource Tenant</span>
                <select aria-label="Resource tenant" value={resourceTenant} onChange={(e) => setResourceTenant(e.target.value)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100">
                  <option value="club-northbridge">club-northbridge</option>
                  <option value="club-harbour">club-harbour</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-mono uppercase text-slate-400">Role</span>
                <select aria-label="Actor role" value={role} onChange={(e) => setRole(e.target.value)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100">
                  <option value="sporting-director">sporting-director</option>
                  <option value="head-analyst">head-analyst</option>
                  <option value="scout">scout</option>
                  <option value="club-medical-officer">club-medical-officer</option>
                  <option value="creator-host">creator-host</option>
                  <option value="fan-free">fan-free</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-mono uppercase text-slate-400">Resource Domain</span>
                <select aria-label="Resource domain" value={resource} onChange={(e) => setResource(e.target.value)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100">
                  <option value="director_finance">director_finance</option>
                  <option value="scouting">scouting</option>
                  <option value="clinical_medical">clinical_medical</option>
                  <option value="tacticalmind">tacticalmind</option>
                  <option value="intelligence">intelligence</option>
                  <option value="player_passport">player_passport</option>
                  <option value="live_broadcast">live_broadcast</option>
                  <option value="enterprise_audit">enterprise_audit</option>
                </select>
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-mono uppercase text-slate-400">Lawful Basis (required only for clinical_medical)</span>
                <select aria-label="Lawful basis" value={lawfulBasis} onChange={(e) => setLawfulBasis(e.target.value)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100">
                  <option value="">None</option>
                  <option value="explicit-consent">explicit-consent</option>
                  <option value="club-medical-duty">club-medical-duty</option>
                </select>
              </label>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="probe-custom-btn"
                onClick={() => void runProbe()}
                className="rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950"
              >
                Evaluate Policy
              </button>
              <button
                type="button"
                data-testid="probe-cross-tenant-btn"
                onClick={() => void runProbe({ actorTenantId: 'club-northbridge', resourceTenantId: 'club-harbour', role: 'sporting-director', resource: 'director_finance' })}
                className="rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 font-mono text-[11px] text-rose-300"
              >
                Cross-Tenant Breach → 403
              </button>
              <button
                type="button"
                data-testid="probe-scout-med-btn"
                onClick={() => void runProbe({ actorTenantId: 'club-northbridge', resourceTenantId: 'club-northbridge', role: 'scout', resource: 'clinical_medical', lawfulBasis: 'explicit-consent' })}
                className="rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 font-mono text-[11px] text-rose-300"
              >
                Scout Medical Probe → 403
              </button>
              <button
                type="button"
                data-testid="probe-dir-ok-btn"
                onClick={() => void runProbe({ actorTenantId: 'club-northbridge', resourceTenantId: 'club-northbridge', role: 'sporting-director', resource: 'director_finance' })}
                className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 font-mono text-[11px] text-emerald-300"
              >
                Director Finance → 200
              </button>
            </div>

            {probeResult && (
              <pre
                data-testid="probe-result"
                className={`mt-3 overflow-x-auto whitespace-pre-wrap break-words rounded-lg border p-3 font-mono text-[11px] ${
                  probeResult.status === 200
                    ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                    : 'border-rose-500/50 bg-rose-950/40 text-rose-200'
                }`}
              >
                {`HTTP ${probeResult.status}\n${JSON.stringify(probeResult.decision, null, 2)}`}
              </pre>
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <h2 className="mb-2 text-sm font-semibold text-slate-100">Immutable Audit Log</h2>
            <div className="max-h-72 space-y-1.5 overflow-y-auto" data-testid="audit-log">
              {data?.auditLog.length === 0 && <p className="text-xs text-slate-500">No policy probes recorded yet.</p>}
              {data?.auditLog.slice(0, 10).map((rec) => (
                <div key={rec.decisionId} className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-950 px-2.5 py-1.5 font-mono text-[10px]">
                  <span className="text-slate-300">
                    {rec.role} · {rec.actorTenantId}→{rec.resourceTenantId} · {rec.resource}
                  </span>
                  <span className={rec.allowed ? 'text-emerald-300' : 'text-rose-300'}>
                    {rec.status} {rec.reason}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}


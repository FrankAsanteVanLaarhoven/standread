'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'

const AXES = ['Technical', 'Physical', 'Defensive', 'Tactical', 'Attacking', 'Consistency'] as const

interface DossierItem {
  sourceId: string
  rating: number
  uncertaintyHalfWidth: number
  insufficientEvidence: boolean
  radarAxes: Record<string, number>
  valuationBand: { lowGbp: number; midGbp: number; highGbp: number; uncertaintySpreadPct: number }
  clinicalMedicalAccess: string
  passport: {
    player_id: string
    identity: { name: string; age: number; preferredFoot: string; currentClub: string; leagueCode: string }
    career: Array<{ season: string; club: string; leagueCode: string; minutesPlayed: number; leagueStrengthFactor: number }>
    primary_position: string
    secondary_positions: string[]
    technical: Record<string, number>
    physical: Record<string, number>
    defensive: Record<string, number>
    tactical: Record<string, number>
    attacking: Record<string, number>
    consistency: Record<string, number>
    financial: { valuationType: string; lowGbp: number; midGbp: number; highGbp: number; uncertaintySpreadPct: number }
    availability: { status: string; expected_return_date: string | null }
    video_clip_ids: string[]
    recruitment: { compositeFit: number; insufficientEvidence: boolean; formulaContributions: Record<string, number> }
    evidence: { source: string; observed_at: string; confidence: number; processing_version: string; rights_scope: string; data_class: string }
  }
}

interface DossierResponse {
  passportCategoriesCount: number
  clinicalMedicalAccess: string
  primary: DossierItem
  comparison: {
    other: DossierItem
    axisDeltas: Record<string, number>
    ratingDelta: number
    ageDelta: number
    valuationMidDeltaGbp: number
  } | null
  catalog: Array<{ playerId: string; name: string; position: string; leagueCode: string; age: number }>
}

function radarPolygon(axes: Record<string, number>, cx: number, cy: number, rMax: number): string {
  return AXES.map((axis, idx) => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / AXES.length
    const ratio = Math.max(0, Math.min(1, (axes[axis] ?? 0) / 100))
    const x = cx + Math.cos(angle) * rMax * ratio
    const y = cy + Math.sin(angle) * rMax * ratio
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
}

const fmtM = (gbp: number) => `£${(gbp / 1_000_000).toFixed(2)}M`

export function PlayerDossierHub() {
  const [playerId, setPlayerId] = useState('sr-sc-cb-1')
  const [compareWith, setCompareWith] = useState('sr-sc-cb-2')
  const [data, setData] = useState<DossierResponse | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const loadDossier = useCallback(async () => {
    setErr(null)
    try {
      const url = `/api/v1/players/dossier?playerId=${encodeURIComponent(playerId)}${compareWith ? `&compareWith=${encodeURIComponent(compareWith)}` : ''}`
      const res = await fetch(url)
      const json = await res.json()
      if (!res.ok) {
        setErr(`${res.status}: ${json.error ?? 'DOSSIER_FAILED'}`)
        return
      }
      setData(json as DossierResponse)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Network error')
    }
  }, [playerId, compareWith])

  useEffect(() => {
    void loadDossier()
  }, [loadDossier])

  const p = data?.primary
  const o = data?.comparison?.other
  const cx = 140
  const cy = 128
  const rMax = 88

  return (
    <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6">
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
        <strong>SYNTHETIC LAB FIXTURE · 14-CATEGORY PASSPORT (MEDICAL QUARANTINED):</strong> Every dossier is validated via
        Pydantic <code className="font-mono">PlayerPassport</code>. Clinical medical records remain strictly separated and fail
        closed with <code className="font-mono">HTTP 403</code>.
      </div>

      {/* Selector Bar */}
      <section className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap gap-3">
          <label className="space-y-1 text-xs">
            <span className="font-mono uppercase text-cyan-300">Primary Player</span>
            <select
              aria-label="Primary player"
              value={playerId}
              onChange={(e) => setPlayerId(e.target.value)}
              className="block w-64 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
            >
              {(data?.catalog ?? [{ playerId: 'sr-sc-cb-1', name: 'K. Mensah-Addo', position: 'CB', leagueCode: 'BEL-1', age: 21 }]).map((c) => (
                <option key={c.playerId} value={c.playerId}>
                  {c.name} ({c.position}, {c.leagueCode}, {c.age})
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-mono uppercase text-amber-300">Compare With</span>
            <select
              aria-label="Compare player"
              value={compareWith}
              onChange={(e) => setCompareWith(e.target.value)}
              className="block w-64 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
            >
              <option value="">None</option>
              {(data?.catalog ?? []).map((c) => (
                <option key={c.playerId} value={c.playerId}>
                  {c.name} ({c.position}, {c.leagueCode}, {c.age})
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <span
            data-testid="medical-quarantine-badge"
            className="rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[10px] font-semibold uppercase text-rose-300"
          >
            MEDICAL: {data?.clinicalMedicalAccess ?? 'QUARANTINED_HTTP_403'}
          </span>
          <Link href="/scouting" className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-cyan-300 hover:border-cyan-400">
            Scouting Workbench →
          </Link>
          <Link href="/director" className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-emerald-300 hover:border-emerald-400">
            Director Valuation →
          </Link>
        </div>
      </section>

      {err && <div className="rounded border border-rose-500/50 bg-rose-500/10 p-3 text-xs text-rose-200">{err}</div>}

      {p && (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left: 6-Axis Radar Comparison */}
          <section className="space-y-4 lg:col-span-5">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">6-Axis Comparison Radar</h2>
                <span className="font-mono text-[10px] text-slate-400">0–100 normalized</span>
              </div>

              <svg viewBox="0 0 280 256" className="mx-auto h-auto w-full max-w-[340px]" data-testid="radar-chart" role="img" aria-label="6-axis player comparison radar chart">
                {[0.25, 0.5, 0.75, 1.0].map((lvl) => {
                  const pts = AXES.map((_, idx) => {
                    const a = -Math.PI / 2 + (idx * 2 * Math.PI) / AXES.length
                    return `${(cx + Math.cos(a) * rMax * lvl).toFixed(1)},${(cy + Math.sin(a) * rMax * lvl).toFixed(1)}`
                  }).join(' ')
                  return <polygon key={lvl} points={pts} fill="none" stroke="rgba(148,163,184,0.22)" strokeWidth={1} />
                })}
                {AXES.map((axis, idx) => {
                  const a = -Math.PI / 2 + (idx * 2 * Math.PI) / AXES.length
                  const x2 = cx + Math.cos(a) * rMax
                  const y2 = cy + Math.sin(a) * rMax
                  const lx = cx + Math.cos(a) * (rMax + 20)
                  const ly = cy + Math.sin(a) * (rMax + 15)
                  return (
                    <g key={axis}>
                      <line x1={cx} y1={cy} x2={x2} y2={y2} stroke="rgba(148,163,184,0.25)" strokeWidth={1} />
                      <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle" fontSize={9.5} fill="#cbd5e1" fontFamily="monospace">
                        {axis}
                      </text>
                    </g>
                  )
                })}
                {o && (
                  <polygon
                    points={radarPolygon(o.radarAxes, cx, cy, rMax)}
                    fill="rgba(245,158,11,0.22)"
                    stroke="#f59e0b"
                    strokeWidth={2}
                  />
                )}
                <polygon
                  points={radarPolygon(p.radarAxes, cx, cy, rMax)}
                  fill="rgba(6,182,212,0.26)"
                  stroke="#06b6d4"
                  strokeWidth={2}
                />
              </svg>

              <div className="mt-2 flex justify-center gap-5 font-mono text-[11px]">
                <span className="text-cyan-300">■ {p.passport.identity.name} ({p.rating.toFixed(1)})</span>
                {o && <span className="text-amber-300">■ {o.passport.identity.name} ({o.rating.toFixed(1)})</span>}
              </div>

              {data?.comparison && (
                <table className="mt-3 w-full font-mono text-xs" data-testid="comparison-delta-table">
                  <thead>
                    <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                      <th className="py-1 text-left">Axis</th>
                      <th className="py-1 text-right text-cyan-300">Primary</th>
                      <th className="py-1 text-right text-amber-300">Compare</th>
                      <th className="py-1 text-right">Delta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {AXES.map((axis) => {
                      const d = data.comparison!.axisDeltas[axis] ?? 0
                      return (
                        <tr key={axis} className="border-b border-slate-800/60">
                          <td className="py-1 text-slate-300">{axis}</td>
                          <td className="py-1 text-right text-slate-100">{p.radarAxes[axis].toFixed(1)}</td>
                          <td className="py-1 text-right text-slate-300">{data.comparison!.other.radarAxes[axis].toFixed(1)}</td>
                          <td className={`py-1 text-right font-semibold ${d >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                            {d >= 0 ? '+' : ''}{d.toFixed(1)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </section>

          {/* Right: 14-Category Passport Grid */}
          <section className="grid gap-3 sm:grid-cols-2 lg:col-span-7" data-testid="passport-grid">
            {[
              { cat: '1. Identity', val: `${p.passport.identity.name} · Age ${p.passport.identity.age} · ${p.passport.identity.preferredFoot} foot · ${p.passport.identity.currentClub} (${p.passport.identity.leagueCode})` },
              { cat: '2. Career', val: `${p.passport.career[0]?.season ?? '—'} · ${p.passport.career[0]?.minutesPlayed ?? 0} min · LSF ×${p.passport.career[0]?.leagueStrengthFactor ?? 1}` },
              { cat: '3. Position', val: `${p.passport.primary_position} (canonical ID: ${p.passport.player_id})` },
              { cat: '4. Technical', val: `Score ${p.passport.technical.score} / 100 · Formula rating ${p.passport.technical.formulaRating}` },
              { cat: '5. Physical', val: `Score ${p.passport.physical.score} / 100 · ${p.passport.physical.minutesPlayed} min indexed` },
              { cat: '6. Defensive', val: `Score ${p.passport.defensive.score} / 100` },
              { cat: '7. Tactical', val: `Score ${p.passport.tactical.score} / 100 · Club fit ${p.passport.tactical.tacticalFit}%` },
              { cat: '8. Attacking', val: `Score ${p.passport.attacking.score} / 100` },
              { cat: '9. Consistency', val: `Score ${p.passport.consistency.score} / 100 · Coverage ${p.passport.consistency.dataCoveragePct}% · ±${p.passport.consistency.uncertaintyHalfWidth}` },
              { cat: '10. Financial (Model-Derived)', val: `${fmtM(p.passport.financial.lowGbp)} – ${fmtM(p.passport.financial.midGbp)} – ${fmtM(p.passport.financial.highGbp)} (±${p.passport.financial.uncertaintySpreadPct}%)` },
              { cat: '11. Availability (Non-Clinical)', val: `Status: ${p.passport.availability.status.toUpperCase()} · Clinical records quarantined (403)` },
              { cat: '12. Video Evidence Refs', val: p.passport.video_clip_ids.length ? p.passport.video_clip_ids.join(', ') : 'No indexed clips' },
              { cat: '13. Recruitment Summary', val: `Composite fit ${(p.passport.recruitment.compositeFit * 100).toFixed(0)}% · Insufficient evidence: ${p.passport.recruitment.insufficientEvidence ? 'YES' : 'NO'}` },
              { cat: '14. Evidence Envelope', val: `${p.passport.evidence.data_class} · ${p.passport.evidence.processing_version} · conf ${p.passport.evidence.confidence}` },
            ].map((item) => (
              <div key={item.cat} className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-wide text-cyan-300">{item.cat}</div>
                <div className="mt-1 text-xs text-slate-200">{item.val}</div>
              </div>
            ))}
          </section>
        </div>
      )}
    </main>
  )
}


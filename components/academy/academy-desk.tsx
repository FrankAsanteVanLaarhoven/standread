'use client'

import { useEffect, useRef, useState } from 'react'

type PositionFilter = 'ALL' | 'GK' | 'CB' | 'FB' | 'DM' | 'CM' | 'AM' | 'WINGER' | 'STRIKER'

interface HistoryPoint {
  seasonLabel: string
  age: number
  rating: number
  seriesClass: string
}

interface ProjectionPoint {
  seasonLabel: string
  age: number
  p10: number
  p50: number
  p90: number
  seriesClass: string
}

interface AcademyProspect {
  playerId: string
  name: string
  club: string
  position: string
  preferredFoot: string
  age: number
  leagueCode: string
  minutesPlayed: number
  dataCoverage: number
  currentRating: number
  uncertaintyHalfWidth: number
  insufficientEvidence: boolean
  growthSlopePerSeason: number
  readinessIndex: number
  firstTeamDepth: number
  firstTeamOldestAge: number
  firstTeamPathwayGap: string
  pathway: string
  history: HistoryPoint[]
  projections: ProjectionPoint[]
  clinicalMedicalAccess: string
}

interface AcademyResponse {
  dataProvenance: string
  clinicalMedicalAccess: string
  summary: {
    totalProspects: number
    pathwayCounts: Record<string, number>
  }
  prospects: AcademyProspect[]
  epistemicNotice: string
}

const PATHWAY_BADGES: Record<string, { label: string; cls: string }> = {
  FIRST_TEAM_PROMOTION: { label: 'Promotion Ready', cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300' },
  STRATEGIC_LOAN_TIER_2: { label: 'Strategic Loan', cls: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300' },
  U21_LOAD_BUILDING: { label: 'U21 Load Building', cls: 'border-slate-600 bg-slate-800 text-slate-200' },
  INSUFFICIENT_EVIDENCE_MONITOR: { label: 'Insufficient Evidence', cls: 'border-amber-500/40 bg-amber-500/15 text-amber-300' },
}

function TrajectoryChart({ prospect }: { prospect: AcademyProspect }) {
  const width = 620
  const height = 240
  const padL = 44
  const padR = 24
  const padT = 20
  const padB = 34
  const totalPts = prospect.history.length + prospect.projections.length
  const xAt = (idx: number) => padL + (idx / Math.max(1, totalPts - 1)) * (width - padL - padR)
  const yMin = 35
  const yMax = 100
  const yAt = (val: number) => padT + ((yMax - val) / (yMax - yMin)) * (height - padT - padB)

  const histPts = prospect.history.map((h, i) => ({ x: xAt(i), y: yAt(h.rating), label: h.seasonLabel, val: h.rating }))
  const lastHist = prospect.history[prospect.history.length - 1]
  const startIdx = prospect.history.length - 1
  const projPts = [
    { x: xAt(startIdx), y10: yAt(lastHist.rating), y50: yAt(lastHist.rating), y90: yAt(lastHist.rating), label: lastHist.seasonLabel, p50: lastHist.rating },
    ...prospect.projections.map((p, i) => ({
      x: xAt(startIdx + 1 + i),
      y10: yAt(p.p10),
      y50: yAt(p.p50),
      y90: yAt(p.p90),
      label: p.seasonLabel,
      p50: p.p50,
    })),
  ]

  const histPath = histPts.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ')
  const projMidPath = projPts.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y50.toFixed(1)}`).join(' ')
  const fanPoly = [
    ...projPts.map((pt) => `${pt.x.toFixed(1)},${pt.y90.toFixed(1)}`),
    ...[...projPts].reverse().map((pt) => `${pt.x.toFixed(1)},${pt.y10.toFixed(1)}`),
  ].join(' ')

  return (
    <div className="space-y-2" data-testid="academy-trajectory-chart">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full rounded-lg border border-slate-800 bg-slate-950/90">
        {[40, 55, 70, 85, 100].map((tick) => (
          <g key={tick}>
            <line x1={padL} y1={yAt(tick)} x2={width - padR} y2={yAt(tick)} stroke="#1e293b" strokeDasharray="3 3" />
            <text x={padL - 8} y={yAt(tick) + 3} textAnchor="end" className="fill-slate-500 font-mono text-[10px]">
              {tick}
            </text>
          </g>
        ))}
        {/* Model-derived uncertainty fan [p10, p90] */}
        <polygon points={fanPoly} fill="rgba(34,211,238,0.16)" stroke="rgba(34,211,238,0.35)" strokeWidth="1" />
        {/* Observed lab history line */}
        <path d={histPath} fill="none" stroke="#34d399" strokeWidth="2.5" />
        {/* Projected median line */}
        <path d={projMidPath} fill="none" stroke="#22d3ee" strokeWidth="2.5" strokeDasharray="6 4" />
        {histPts.map((pt) => (
          <g key={`h-${pt.label}`}>
            <circle cx={pt.x} cy={pt.y} r="4" fill="#34d399" />
            <text x={pt.x} y={height - 12} textAnchor="middle" className="fill-slate-400 font-mono text-[10px]">
              {pt.label}
            </text>
          </g>
        ))}
        {projPts.slice(1).map((pt) => (
          <g key={`p-${pt.label}`}>
            <circle cx={pt.x} cy={pt.y50} r="4" fill="#22d3ee" />
            <text x={pt.x} y={height - 12} textAnchor="middle" className="fill-cyan-300 font-mono text-[10px]">
              {pt.label}
            </text>
          </g>
        ))}
      </svg>
      <div className="flex flex-wrap items-center gap-4 font-mono text-[10px] text-slate-400">
        <span className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-4 bg-emerald-400" />Synthetic Lab History</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-cyan-400" />Model-Derived p50 Projection</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-4 rounded-sm bg-cyan-400/20 ring-1 ring-cyan-400/40" />Uncertainty Band [p10, p90]</span>
      </div>
    </div>
  )
}

export function AcademyDesk() {
  const [maxAge, setMaxAge] = useState<number>(23)
  const [position, setPosition] = useState<PositionFilter>('ALL')
  const [horizonSeasons, setHorizonSeasons] = useState<number>(3)
  const [data, setData] = useState<AcademyResponse | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const requestIdRef = useRef(0)

  useEffect(() => {
    const reqId = ++requestIdRef.current
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setLoading(true)
      setError(null)
      try {
        const res = await fetch('/api/v1/academy/development', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            maxAge,
            position: position === 'ALL' ? null : position,
            horizonSeasons,
          }),
        })
        const json = (await res.json()) as AcademyResponse & { error?: string }
        if (reqId !== requestIdRef.current) return
        if (!res.ok) {
          setError(json.error ?? `HTTP ${res.status}`)
          return
        }
        setData(json)
        setSelectedId((prev) =>
          prev && json.prospects.some((p) => p.playerId === prev)
            ? prev
            : (json.prospects[0]?.playerId ?? null),
        )
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return
        if (reqId !== requestIdRef.current) return
        setError('Failed to reach Academy Development API')
      } finally {
        if (reqId === requestIdRef.current) setLoading(false)
      }
    }, 150)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [maxAge, position, horizonSeasons])

  const selected = data?.prospects.find((p) => p.playerId === selectedId) ?? data?.prospects[0] ?? null

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-slate-100">Academy & Longitudinal Talent Development</h1>
          <p className="text-sm text-slate-400">
            Evidence-gated progression curves comparing synthetic historical performance against forward model-derived
            [p10, p50, p90] development bands and first-team positional depth.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 font-mono text-[10px] uppercase tracking-wider">
          <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-amber-300">
            SYNTHETIC LAB FIXTURE
          </span>
          <span className="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-rose-300">
            MEDICAL QUARANTINED (HTTP 403)
          </span>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[10px] uppercase text-slate-400">Age Band</span>
            {[20, 21, 23].map((age) => (
              <button
                key={age}
                type="button"
                onClick={() => setMaxAge(age)}
                className={
                  maxAge === age
                    ? 'rounded bg-cyan-500/20 px-2.5 py-1 font-mono text-cyan-200 ring-1 ring-cyan-400/50'
                    : 'rounded bg-slate-800 px-2.5 py-1 font-mono text-slate-300 hover:bg-slate-700'
                }
              >
                U{age}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase text-slate-400">Position</span>
            <select
              value={position}
              onChange={(e) => setPosition(e.target.value as PositionFilter)}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
            >
              {(['ALL', 'GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'WINGER', 'STRIKER'] as PositionFilter[]).map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase text-slate-400">Horizon</span>
            <select
              value={horizonSeasons}
              onChange={(e) => setHorizonSeasons(Number(e.target.value))}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
            >
              {[1, 2, 3, 4, 5].map((h) => (
                <option key={h} value={h}>{h} season{h > 1 ? 's' : ''}</option>
              ))}
            </select>
          </label>
        </div>
        {loading && <span className="font-mono text-[10px] text-cyan-400">Recalculating cohort…</span>}
      </div>

      {error && (
        <div className="rounded border border-rose-500/40 bg-rose-500/10 p-3 font-mono text-xs text-rose-300">
          Error: {error}
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="academy-kpis">
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
              <div className="font-mono text-[10px] uppercase text-emerald-400">Promotion Ready</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-emerald-300">{data.summary.pathwayCounts.FIRST_TEAM_PROMOTION ?? 0}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
              <div className="font-mono text-[10px] uppercase text-cyan-400">Strategic Loan</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-cyan-300">{data.summary.pathwayCounts.STRATEGIC_LOAN_TIER_2 ?? 0}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
              <div className="font-mono text-[10px] uppercase text-slate-400">U21 Load Building</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-slate-200">{data.summary.pathwayCounts.U21_LOAD_BUILDING ?? 0}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
              <div className="font-mono text-[10px] uppercase text-amber-400">Insufficient Evidence</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-amber-300">{data.summary.pathwayCounts.INSUFFICIENT_EVIDENCE_MONITOR ?? 0}</div>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-12">
            {/* Prospect Cohort Table */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-7">
              <h2 className="mb-3 font-mono text-xs uppercase tracking-wider text-slate-300">
                Eligible Academy Cohort ({data.summary.totalProspects} prospects)
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs" data-testid="academy-cohort-table">
                  <thead className="border-b border-slate-800 font-mono text-[10px] uppercase text-slate-400">
                    <tr>
                      <th className="py-2 pr-3">Prospect</th>
                      <th className="py-2 pr-3">Pos</th>
                      <th className="py-2 pr-3 text-right">Age</th>
                      <th className="py-2 pr-3 text-right">Rating (±)</th>
                      <th className="py-2 pr-3 text-right">Min</th>
                      <th className="py-2 pr-3">Pathway</th>
                      <th className="py-2 text-right">FT Depth</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {data.prospects.map((p) => {
                      const badge = PATHWAY_BADGES[p.pathway] ?? PATHWAY_BADGES.U21_LOAD_BUILDING
                      const active = selected?.playerId === p.playerId
                      return (
                        <tr
                          key={p.playerId}
                          onClick={() => setSelectedId(p.playerId)}
                          className={
                            active
                              ? 'cursor-pointer bg-cyan-500/10'
                              : 'cursor-pointer hover:bg-slate-800/50'
                          }
                        >
                          <td className="py-2 pr-3 font-medium text-slate-100">
                            <div>{p.name}</div>
                            <div className="font-mono text-[10px] text-slate-500">{p.club} · {p.leagueCode}</div>
                          </td>
                          <td className="py-2 pr-3 font-mono text-cyan-300">{p.position}</td>
                          <td className="py-2 pr-3 text-right font-mono text-slate-200">{p.age}</td>
                          <td className="py-2 pr-3 text-right font-mono text-slate-100">
                            {p.currentRating.toFixed(1)} <span className="text-slate-400">±{p.uncertaintyHalfWidth.toFixed(1)}</span>
                          </td>
                          <td className="py-2 pr-3 text-right font-mono text-slate-300">{p.minutesPlayed}</td>
                          <td className="py-2 pr-3">
                            <span className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[10px] ${badge.cls}`}>
                              {badge.label}
                            </span>
                          </td>
                          <td className="py-2 text-right font-mono text-slate-300">{p.firstTeamDepth}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Selected Prospect Longitudinal Chart */}
            <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-5">
              {selected ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-slate-100">{selected.name}</h2>
                      <p className="font-mono text-[11px] text-slate-400">
                        {selected.position} · Age {selected.age} · Slope +{selected.growthSlopePerSeason.toFixed(2)}/season · Gap: {selected.firstTeamPathwayGap}
                      </p>
                    </div>
                    <span className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[10px] text-cyan-300">
                      Readiness {selected.readinessIndex.toFixed(1)}/100
                    </span>
                  </div>

                  <TrajectoryChart prospect={selected} />

                  <div className="grid grid-cols-3 gap-2 font-mono text-[10px]">
                    {selected.projections.slice(-1).map((last) => (
                      <div key={last.seasonLabel} className="col-span-3 flex items-center justify-between rounded border border-slate-800 bg-slate-950 px-3 py-2 text-slate-300">
                        <span>{last.seasonLabel} Projection (Age {last.age})</span>
                        <span>
                          p10 <span className="text-amber-300">{last.p10.toFixed(1)}</span> · p50 <span className="text-cyan-300">{last.p50.toFixed(1)}</span> · p90 <span className="text-emerald-300">{last.p90.toFixed(1)}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="py-12 text-center font-mono text-xs text-slate-400">No prospects match current filter.</div>
              )}
              <p className="font-mono text-[10px] text-slate-500">{data.epistemicNotice}</p>
            </section>
          </div>
        </>
      )}
    </div>
  )
}


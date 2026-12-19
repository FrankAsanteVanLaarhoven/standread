'use client'

import { useCallback, useEffect, useState } from 'react'
import type { TacticalPosition } from '@/lib/synthetic-lab'

const POSITIONS: TacticalPosition[] = ['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'WINGER', 'STRIKER']

interface EvaluatedCandidate {
  playerId: string
  name: string
  club: string
  position: TacticalPosition
  preferredFoot: 'Left' | 'Right'
  leagueCode: string
  age: number
  estimatedValueGbp: number
  rating: number
  uncertaintyHalfWidth: number
  insufficientEvidence: boolean
  tacticalFit: number
  compositeScore: number
  formulaVersion: string
  leagueStrengthFactor: number
  minutesPlayed: number
  dataCoverage: number
  contributions: Record<string, number>
  supportingClipIds: string[]
}

interface EvaluateResponse {
  formulaVersion: string
  position: TacticalPosition
  totalEvaluated: number
  dataProvenance: string
  ranked: EvaluatedCandidate[]
  excluded: Array<{ playerId: string; name: string; leagueCode: string; insufficientEvidence: boolean; reasons: string[] }>
  notice: string
}

interface ClipConfig {
  clipId: string
  label: string
  durationS: number
  rightsGranted: boolean
  derivativeTrailerAllowed: boolean
  isUnsuccessful: boolean
}

const INITIAL_CLIPS: ClipConfig[] = [
  { clipId: 'clip-01', label: 'Build-up line-breaking pass', durationS: 45, rightsGranted: true, derivativeTrailerAllowed: true, isUnsuccessful: false },
  { clipId: 'clip-02', label: 'Aerial duel victory', durationS: 45, rightsGranted: true, derivativeTrailerAllowed: true, isUnsuccessful: false },
  { clipId: 'clip-03', label: 'Recovery sprint & tackle', durationS: 35, rightsGranted: true, derivativeTrailerAllowed: true, isUnsuccessful: false },
  { clipId: 'clip-04', label: 'Limitation: beaten on turn', durationS: 25, rightsGranted: true, derivativeTrailerAllowed: true, isUnsuccessful: true },
]

export function ScoutingWorkbench() {
  const [position, setPosition] = useState<TacticalPosition>('CB')
  const [preferredFoot, setPreferredFoot] = useState<'Any' | 'Left' | 'Right'>('Any')
  const [ageMin, setAgeMin] = useState(18)
  const [ageMax, setAgeMax] = useState(28)
  const [maxValueM, setMaxValueM] = useState(10)
  const [requireSufficient, setRequireSufficient] = useState(false)

  const [evalRes, setEvalRes] = useState<EvaluateResponse | null>(null)
  const [evalError, setEvalError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  const [product, setProduct] = useState<'SHOWCASE_REEL' | 'BALANCED_SCOUTING_REEL' | 'COMPLETE_ACTION_REEL'>('BALANCED_SCOUTING_REEL')
  const [clips, setClips] = useState<ClipConfig[]>(INITIAL_CLIPS)
  const [trailerResult, setTrailerResult] = useState<{ status: number; body: Record<string, unknown> } | null>(null)

  const [medicalResult, setMedicalResult] = useState<{ status: number; body: Record<string, unknown> } | null>(null)

  const [visionQuery, setVisionQuery] = useState('progressive pass')
  const [driftMs, setDriftMs] = useState(180)
  const [visionResult, setVisionResult] = useState<{
    syncTelemetry: { driftPpm: number; p50S: number; p95S: number; passes1sP95Gate: boolean }
    rightsBlockedCount: number
    results: Array<{ clipId: string; playerName: string; position: string; actionType: string; videoTsS: number; syncErrorMs: number; similarityScore: number; isUnsuccessful: boolean }>
  } | null>(null)

  const runVisionSearch = async () => {
    const res = await fetch('/api/v1/vision/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: visionQuery, simulatedDriftMs: driftMs }),
    })
    if (res.ok) {
      setVisionResult(await res.json())
    }
  }

  const runEvaluate = useCallback(async () => {
    setIsLoading(true)
    setEvalError(null)
    try {
      const res = await fetch('/api/v1/scouting/evaluate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          position,
          preferredFoot: preferredFoot === 'Any' ? null : preferredFoot,
          ageMin,
          ageMax,
          maxValueGbp: maxValueM * 1_000_000,
          requireSufficientEvidence: requireSufficient,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setEvalError(`${res.status}: ${data.error ?? 'EVALUATE_FAILED'}`)
        return
      }
      setEvalRes(data as EvaluateResponse)
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setIsLoading(false)
    }
  }, [position, preferredFoot, ageMin, ageMax, maxValueM, requireSufficient])

  useEffect(() => {
    void runEvaluate()
  }, [runEvaluate])

  const handlePlanTrailer = async () => {
    const res = await fetch('/api/v1/scouting/trailers', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        playerId: 'sr-plr-lab-cb-1',
        position,
        product,
        clips: clips.map((c) => ({
          clipId: c.clipId,
          rightsGranted: c.rightsGranted,
          derivativeTrailerAllowed: c.derivativeTrailerAllowed,
          durationS: c.durationS,
          isUnsuccessful: c.isUnsuccessful,
        })),
      }),
    })
    const body = await res.json()
    setTrailerResult({ status: res.status, body })
  }

  const handleTestMedical = async () => {
    const res = await fetch('/api/v1/medical/restricted')
    const body = await res.json()
    setMedicalResult({ status: res.status, body })
  }

  const updateClip = (idx: number, patch: Partial<ClipConfig>) => {
    setClips((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)))
  }

  return (
    <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6">
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
        <strong>SYNTHETIC LAB FIXTURE:</strong> Cross-league scouting evaluations are computed live by{' '}
        <span className="font-mono">services/scouting/evaluator.py</span> (<span className="font-mono">standread-pos-eval-v1</span>)
        using deterministic synthetic player records. Trailer planning enforces fail-closed derivative rights and balanced limitation rules.
        Medical records remain strictly quarantined.
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Cross-League Evaluator */}
        <section className="space-y-4 lg:col-span-7">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Cross-League Recruitment Filter</h2>
              <span className="font-mono text-[11px] text-cyan-300">
                {evalRes?.formulaVersion ?? 'standread-pos-eval-v1'}
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-xs">
                <span className="font-mono uppercase text-slate-400">Position (8 roles)</span>
                <select
                  aria-label="Position"
                  value={position}
                  onChange={(e) => setPosition(e.target.value as TacticalPosition)}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                >
                  {POSITIONS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-mono uppercase text-slate-400">Preferred Foot</span>
                <select
                  aria-label="Preferred Foot"
                  value={preferredFoot}
                  onChange={(e) => setPreferredFoot(e.target.value as 'Any' | 'Left' | 'Right')}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                >
                  <option value="Any">Any</option>
                  <option value="Left">Left</option>
                  <option value="Right">Right</option>
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="flex justify-between font-mono uppercase text-slate-400">
                  <span>Age</span>
                  <span className="text-slate-100">{ageMin}–{ageMax}</span>
                </span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min={15}
                    max={ageMax}
                    value={ageMin}
                    onChange={(e) => setAgeMin(Number(e.target.value))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                  />
                  <input
                    type="number"
                    min={ageMin}
                    max={40}
                    value={ageMax}
                    onChange={(e) => setAgeMax(Number(e.target.value))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                  />
                </div>
              </label>

              <label className="space-y-1 text-xs">
                <span className="flex justify-between font-mono uppercase text-slate-400">
                  <span>Max Value</span>
                  <span className="text-slate-100">£{maxValueM}M</span>
                </span>
                <input
                  type="range"
                  min={1}
                  max={15}
                  value={maxValueM}
                  onChange={(e) => setMaxValueM(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={requireSufficient}
                  onChange={(e) => setRequireSufficient(e.target.checked)}
                  className="accent-cyan-400"
                />
                Hide insufficient evidence (&lt;450 min or &lt;60% coverage)
              </label>
              <button
                type="button"
                onClick={() => void runEvaluate()}
                disabled={isLoading}
                className="rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                {isLoading ? 'Evaluating…' : 'Evaluate Pool'}
              </button>
            </div>
          </div>

          {evalError && (
            <div className="rounded border border-rose-500/50 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {evalError}
            </div>
          )}

          {/* Ranked Candidate Cards */}
          <div className="space-y-3" data-testid="scouting-results">
            {evalRes?.ranked.length === 0 && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center text-xs text-slate-400">
                No synthetic lab candidates match the active filters.
              </div>
            )}
            {evalRes?.ranked.map((c) => {
              const maxContrib = Math.max(25, ...Object.values(c.contributions))
              return (
                <article key={c.playerId} className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-slate-100">{c.name}</h3>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                          {c.position}
                        </span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                          {c.leagueCode} (×{c.leagueStrengthFactor.toFixed(2)})
                        </span>
                        {c.insufficientEvidence && (
                          <span
                            data-testid="insufficient-evidence-badge"
                            className="rounded border border-amber-500/50 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-amber-300"
                          >
                            Insufficient Evidence
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {c.club} · Age {c.age} · {c.preferredFoot} foot · Est. £{(c.estimatedValueGbp / 1_000_000).toFixed(2)}M ·{' '}
                        {c.minutesPlayed} min · {(c.dataCoverage * 100).toFixed(0)}% coverage
                      </p>
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-lg font-bold text-cyan-300">
                        {c.rating.toFixed(2)} <span className="text-xs font-normal text-slate-400">±{c.uncertaintyHalfWidth}</span>
                      </div>
                      <div className="text-[10px] text-emerald-300">Composite {c.compositeScore.toFixed(2)}</div>
                    </div>
                  </div>

                  {/* Contribution Bars */}
                  <div className="mt-3 space-y-1.5">
                    {Object.entries(c.contributions).map(([attr, val]) => (
                      <div key={attr} className="grid grid-cols-12 items-center gap-2 text-[11px]">
                        <span className="col-span-4 truncate font-mono text-slate-400">{attr.replaceAll('_', ' ')}</span>
                        <div className="col-span-6 h-2 overflow-hidden rounded-full bg-slate-800">
                          <div
                            className="h-full rounded-full bg-cyan-500"
                            style={{ width: `${Math.min(100, (val / maxContrib) * 100)}%` }}
                          />
                        </div>
                        <span className="col-span-2 text-right font-mono text-slate-200">+{val.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                </article>
              )
            })}
          </div>
        </section>

        {/* Right: Trailer Planner + Semantic Video Search + Quarantined Medical */}
        <section className="space-y-4 lg:col-span-5">
          {/* Semantic Video-Event Search & Sync KPI Panel */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Video-Event Sync &amp; Semantic Search</h2>
              {visionResult && (
                <span
                  data-testid="sync-kpi-badge"
                  className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase ${
                    visionResult.syncTelemetry.passes1sP95Gate
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-rose-500/20 text-rose-300'
                  }`}
                >
                  SYNC p95 {visionResult.syncTelemetry.p95S.toFixed(2)}s {visionResult.syncTelemetry.passes1sP95Gate ? 'PASS' : 'FAIL'}
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                data-testid="vision-query-input"
                value={visionQuery}
                onChange={(e) => setVisionQuery(e.target.value)}
                placeholder="Search e.g. progressive pass, save, shot…"
                className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
              />
              <button
                type="button"
                data-testid="vision-search-btn"
                onClick={() => void runVisionSearch()}
                className="rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950"
              >
                Search
              </button>
            </div>
            <label className="mt-2 block space-y-1 text-[11px]">
              <span className="flex justify-between font-mono text-slate-400">
                <span>Simulated Sync Jitter</span>
                <span className="text-slate-100">{driftMs} ms</span>
              </span>
              <input type="range" min={0} max={2000} step={20} value={driftMs} onChange={(e) => setDriftMs(Number(e.target.value))} className="w-full accent-cyan-400" />
            </label>
            {visionResult && (
              <div className="mt-2.5 space-y-1.5" data-testid="vision-results">
                <div className="flex justify-between font-mono text-[10px] text-slate-400">
                  <span>drift {visionResult.syncTelemetry.driftPpm} ppm</span>
                  <span className="text-amber-300" data-testid="vision-rights-blocked">
                    rights-blocked: {visionResult.rightsBlockedCount}
                  </span>
                </div>
                {visionResult.results.slice(0, 4).map((r) => (
                  <div key={r.clipId} className="flex items-center justify-between rounded bg-slate-950 px-2.5 py-1.5 font-mono text-[10px]">
                    <span className="truncate text-slate-200">{r.playerName} · {r.actionType}</span>
                    <span className="ml-2 shrink-0 text-cyan-300">t={r.videoTsS.toFixed(1)}s · sim {r.similarityScore.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-1 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Automated 120–180s Trailer Planner</h2>
              <span className="rounded border border-cyan-500/40 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[9px] uppercase text-cyan-300">
                ORIGINAL_FOOTAGE
              </span>
            </div>
            <p className="mb-3 text-xs text-slate-400">
              Live call to <span className="font-mono">POST /api/v1/scouting/trailers</span>. Toggle rights or limitation clips to verify fail-closed <code className="font-mono text-slate-300">403</code> / <code className="font-mono text-slate-300">422</code> behavior.
            </p>

            <label className="mb-3 block space-y-1 text-xs">
              <span className="font-mono uppercase text-slate-400">Video Product</span>
              <select
                aria-label="Trailer product"
                value={product}
                onChange={(e) => setProduct(e.target.value as typeof product)}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              >
                <option value="BALANCED_SCOUTING_REEL">Balanced Scouting Reel (requires limitation clip)</option>
                <option value="SHOWCASE_REEL">Showcase Reel (positive highlights only)</option>
                <option value="COMPLETE_ACTION_REEL">Complete Action Reel (all available)</option>
              </select>
            </label>

            <div className="space-y-2">
              {clips.map((clip, idx) => (
                <div key={clip.clipId} className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-200">{clip.label}</span>
                    <span className="font-mono text-slate-400">{clip.durationS}s</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-3 text-[11px] text-slate-300">
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={clip.rightsGranted}
                        onChange={(e) => updateClip(idx, { rightsGranted: e.target.checked })}
                        data-testid={`clip-${idx}-rights`}
                      />
                      Footage rights
                    </label>
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={clip.derivativeTrailerAllowed}
                        onChange={(e) => updateClip(idx, { derivativeTrailerAllowed: e.target.checked })}
                        data-testid={`clip-${idx}-deriv`}
                      />
                      Derivative OK
                    </label>
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={clip.isUnsuccessful}
                        onChange={(e) => updateClip(idx, { isUnsuccessful: e.target.checked })}
                      />
                      Limitation
                    </label>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              data-testid="plan-trailer-btn"
              onClick={() => void handlePlanTrailer()}
              className="mt-3 w-full rounded bg-cyan-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
            >
              Generate Trailer Plan
            </button>

            {trailerResult && (
              <pre
                data-testid="trailer-result"
                className={`mt-3 overflow-x-auto rounded-lg border p-3 font-mono text-[11px] ${
                  trailerResult.status === 200
                    ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                    : trailerResult.status === 403
                      ? 'border-rose-500/50 bg-rose-950/40 text-rose-200'
                      : 'border-amber-500/50 bg-amber-950/40 text-amber-200'
                }`}
              >
                {`HTTP ${trailerResult.status}\n${JSON.stringify(trailerResult.body, null, 2)}`}
              </pre>
            )}
          </div>

          {/* Quarantined Medical Access Panel */}
          <div className="rounded-xl border border-rose-900/60 bg-slate-900/70 p-4">
            <h2 className="mb-1 text-sm font-semibold text-slate-100">Quarantined Medical Domain</h2>
            <p className="mb-3 text-xs text-slate-400">
              Clinical records require explicit lawful basis and restricted club-medical-officer authorization. Standard
              scouting sessions must fail closed with HTTP <code className="font-mono text-slate-300">403</code>.
            </p>
            <button
              type="button"
              data-testid="test-medical-btn"
              onClick={() => void handleTestMedical()}
              className="w-full rounded border border-rose-500/50 bg-rose-500/10 px-3 py-2 font-mono text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
            >
              Probe GET /api/v1/medical/restricted
            </button>
            {medicalResult && (
              <pre
                data-testid="medical-result"
                className="mt-3 overflow-x-auto rounded-lg border border-rose-500/50 bg-rose-950/40 p-3 font-mono text-[11px] text-rose-200"
              >
                {`HTTP ${medicalResult.status}\n${JSON.stringify(medicalResult.body, null, 2)}`}
              </pre>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}

'use client'

import { useCallback, useEffect, useState } from 'react'

type Venue = 'home' | 'away' | 'neutral'
type Formation = '4-3-3' | '4-2-3-1' | '3-5-2' | '4-4-2'
type QuestionType = 'formation_shift' | 'venue_impact' | 'high_line_vulnerability' | 'striker_profile_swap'

const TEAMS = [
  'Northbridge Lab',
  'Harbour City Lab',
  'Midlands Athletic Lab',
  'Southcoast Rovers Lab',
  'Highland United Lab',
  'Eastgate FC Lab',
]

const QUESTIONS: Array<{ value: QuestionType; label: string }> = [
  { value: 'formation_shift', label: 'Shift from 4-3-3 to 3-5-2 (away vs stronger opponent)' },
  { value: 'venue_impact', label: 'Impact of switching home to away in same shape' },
  { value: 'high_line_vulnerability', label: 'Counter high-line transition exposure (possession vs counter)' },
  { value: 'striker_profile_swap', label: 'Promote high-pressing striker profile' },
]

interface ForecastResponse {
  dataProvenance: string
  epistemicLabel: string
  teams: string[]
  eloPrediction: { winProb: number; drawProb: number; lossProb: number; homeRating: number; awayRating: number }
  dixonColesPrediction: {
    winProb: number
    drawProb: number
    lossProb: number
    lamHome: number
    lamAway: number
    rho: number
    scorelineMatrix: number[][]
    mostLikelyScoreline: { homeGoals: number; awayGoals: number; probability: number }
  }
  calibrationHoldout: {
    trainMatches: number
    testMatches: number
    temporalLeakageVerified: boolean
    models: Array<{ model: string; brierScore: number; logLoss: number; rps: number }>
  }
  disclaimer: string
}

interface HypothesisResponse {
  dataProvenance: string
  epistemicLabel: string
  question: string
  observations: string[]
  assumptions: string[]
  hypotheses: string[]
  simulationResults: {
    visualizationMode: string
    baseline: { formation: string; strategy: string; objectiveScore: number; winProb: number; drawProb: number; lossProb: number; expectedXg: number; expectedXga: number }
    counterfactual: { formation: string; strategy: string; objectiveScore: number; winProb: number; drawProb: number; lossProb: number; expectedXg: number; expectedXga: number }
    delta: { deltaWinPp: number; deltaXg: number; deltaXga: number; deltaWorkloadRisk: number }
  }
  counterarguments: string[]
  uncertainty: { winCi95HalfWidth: number; nTrials: number; evidenceCoverage: string; counterfactualNotice: string }
}

const fmtPct = (v: number) => `${(v * 100).toFixed(1)}%`

export function IntelligenceDesk() {
  const [homeTeam, setHomeTeam] = useState(TEAMS[0])
  const [awayTeam, setAwayTeam] = useState(TEAMS[1])
  const [venue, setVenue] = useState<Venue>('home')
  const [homeAttack, setHomeAttack] = useState(1.55)
  const [homeDefense, setHomeDefense] = useState(0.95)
  const [awayAttack, setAwayAttack] = useState(1.25)
  const [awayDefense, setAwayDefense] = useState(1.15)
  const [rho, setRho] = useState(-0.04)

  const [forecast, setForecast] = useState<ForecastResponse | null>(null)
  const [forecastErr, setForecastErr] = useState<string | null>(null)
  const [isForecasting, setIsForecasting] = useState(false)

  const [questionType, setQuestionType] = useState<QuestionType>('formation_shift')
  const [fromFormation, setFromFormation] = useState<Formation>('4-3-3')
  const [toFormation, setToFormation] = useState<Formation>('3-5-2')
  const [hypVenue, setHypVenue] = useState<Venue>('away')
  const [oppStrength, setOppStrength] = useState(78)

  const [hypothesis, setHypothesis] = useState<HypothesisResponse | null>(null)
  const [hypErr, setHypErr] = useState<string | null>(null)
  const [isTestingHyp, setIsTestingHyp] = useState(false)

  const runForecast = useCallback(async () => {
    setIsForecasting(true)
    setForecastErr(null)
    try {
      const res = await fetch('/api/v1/intelligence/forecast', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ homeTeam, awayTeam, venue, homeAttack, homeDefense, awayAttack, awayDefense, rho }),
      })
      const data = await res.json()
      if (!res.ok) {
        setForecastErr(`${res.status}: ${data.error ?? 'FORECAST_FAILED'}`)
        return
      }
      setForecast(data as ForecastResponse)
    } catch (err) {
      setForecastErr(err instanceof Error ? err.message : 'Forecast network error')
    } finally {
      setIsForecasting(false)
    }
  }, [homeTeam, awayTeam, venue, homeAttack, homeDefense, awayAttack, awayDefense, rho])

  useEffect(() => {
    void runForecast()
  }, [runForecast])

  const runHypothesis = async () => {
    setIsTestingHyp(true)
    setHypErr(null)
    try {
      const res = await fetch('/api/v1/intelligence/hypothesis', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          questionType,
          fromFormation,
          toFormation,
          venue: hypVenue,
          opponentStrength: oppStrength,
          strategy: 'opposition_specific',
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setHypErr(`${res.status}: ${data.error ?? 'HYPOTHESIS_FAILED'}`)
        return
      }
      setHypothesis(data as HypothesisResponse)
    } catch (err) {
      setHypErr(err instanceof Error ? err.message : 'Hypothesis network error')
    } finally {
      setIsTestingHyp(false)
    }
  }

  return (
    <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6">
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
        <strong>SYNTHETIC LAB FIXTURE · MODELLED:</strong> Elo &amp; Dixon-Coles forecasts and holdout calibration run live
        on a deterministic 30-match chronological synthetic league (<code className="font-mono">20</code> train / <code className="font-mono">10</code> held-out test).
        No real club ratings, bookmaker odds, or guaranteed predictions.
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Panel A: Calibrated Match Forecaster */}
        <section className="space-y-4 lg:col-span-6">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Calibrated Match Forecaster (Elo vs. Dixon-Coles)</h2>
              <span className="rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] uppercase text-cyan-300">
                MODELLED
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs">
                <span className="font-mono uppercase text-slate-400">Home Lab Club</span>
                <select aria-label="Home team" value={homeTeam} onChange={(e) => setHomeTeam(e.target.value)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100">
                  {TEAMS.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-mono uppercase text-slate-400">Away Lab Club</span>
                <select aria-label="Away team" value={awayTeam} onChange={(e) => setAwayTeam(e.target.value)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100">
                  {TEAMS.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-mono uppercase text-slate-400">Venue</span>
                <select aria-label="Forecast venue" value={venue} onChange={(e) => setVenue(e.target.value as Venue)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100">
                  <option value="home">Home</option>
                  <option value="neutral">Neutral</option>
                  <option value="away">Away</option>
                </select>
              </label>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <label className="space-y-1 text-[11px]">
                <span className="flex justify-between font-mono text-slate-400"><span>H Att</span><span>{homeAttack.toFixed(2)}</span></span>
                <input type="range" min={0.6} max={2.8} step={0.05} value={homeAttack} onChange={(e) => setHomeAttack(Number(e.target.value))} className="w-full accent-cyan-400" />
              </label>
              <label className="space-y-1 text-[11px]">
                <span className="flex justify-between font-mono text-slate-400"><span>H Def</span><span>{homeDefense.toFixed(2)}</span></span>
                <input type="range" min={0.5} max={2.2} step={0.05} value={homeDefense} onChange={(e) => setHomeDefense(Number(e.target.value))} className="w-full accent-cyan-400" />
              </label>
              <label className="space-y-1 text-[11px]">
                <span className="flex justify-between font-mono text-slate-400"><span>A Att</span><span>{awayAttack.toFixed(2)}</span></span>
                <input type="range" min={0.6} max={2.8} step={0.05} value={awayAttack} onChange={(e) => setAwayAttack(Number(e.target.value))} className="w-full accent-emerald-400" />
              </label>
              <label className="space-y-1 text-[11px]">
                <span className="flex justify-between font-mono text-slate-400"><span>A Def</span><span>{awayDefense.toFixed(2)}</span></span>
                <input type="range" min={0.5} max={2.2} step={0.05} value={awayDefense} onChange={(e) => setAwayDefense(Number(e.target.value))} className="w-full accent-emerald-400" />
              </label>
              <label className="space-y-1 text-[11px]">
                <span className="flex justify-between font-mono text-slate-400"><span>rho</span><span>{rho.toFixed(2)}</span></span>
                <input type="range" min={-0.15} max={0.15} step={0.01} value={rho} onChange={(e) => setRho(Number(e.target.value))} className="w-full accent-amber-400" />
              </label>
            </div>

            {forecastErr && (
              <div className="mt-3 rounded border border-rose-500/50 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{forecastErr}</div>
            )}

            {forecast && (
              <div className="mt-4 space-y-4" data-testid="forecast-results">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                    <div className="mb-1 flex justify-between font-mono text-[10px] uppercase text-slate-400">
                      <span>Elo Baseline</span>
                      <span>{forecast.eloPrediction.homeRating} vs {forecast.eloPrediction.awayRating}</span>
                    </div>
                    <div className="flex justify-between font-mono text-xs">
                      <span className="text-emerald-300">W {fmtPct(forecast.eloPrediction.winProb)}</span>
                      <span className="text-slate-300">D {fmtPct(forecast.eloPrediction.drawProb)}</span>
                      <span className="text-rose-300">L {fmtPct(forecast.eloPrediction.lossProb)}</span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                    <div className="mb-1 flex justify-between font-mono text-[10px] uppercase text-slate-400">
                      <span>Dixon-Coles (λ {forecast.dixonColesPrediction.lamHome}/{forecast.dixonColesPrediction.lamAway})</span>
                      <span>Top {forecast.dixonColesPrediction.mostLikelyScoreline.homeGoals}-{forecast.dixonColesPrediction.mostLikelyScoreline.awayGoals}</span>
                    </div>
                    <div className="flex justify-between font-mono text-xs">
                      <span className="text-emerald-300">W {fmtPct(forecast.dixonColesPrediction.winProb)}</span>
                      <span className="text-slate-300">D {fmtPct(forecast.dixonColesPrediction.drawProb)}</span>
                      <span className="text-rose-300">L {fmtPct(forecast.dixonColesPrediction.lossProb)}</span>
                    </div>
                  </div>
                </div>

                {/* 5x5 Scoreline Heatmap Matrix */}
                <div>
                  <h3 className="mb-1.5 font-mono text-[11px] font-semibold uppercase text-slate-400">
                    5×5 Scoreline Probability Matrix (Home rows × Away cols)
                  </h3>
                  <div className="overflow-x-auto" data-testid="scoreline-matrix">
                    <table className="w-full border-collapse font-mono text-[11px]">
                      <thead>
                        <tr className="text-slate-400">
                          <th className="p-1.5 text-left">H \ A</th>
                          {[0, 1, 2, 3, 4].map((a) => <th key={a} className="p-1.5 text-center">{a}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {forecast.dixonColesPrediction.scorelineMatrix.map((row, h) => (
                          <tr key={h}>
                            <td className="p-1.5 font-semibold text-slate-400">{h}</td>
                            {row.map((prob, a) => {
                              const alpha = Math.min(0.85, prob * 5.2)
                              const bg = h > a
                                ? `rgba(16, 185, 129, ${alpha})`
                                : h === a
                                  ? `rgba(148, 163, 184, ${alpha})`
                                  : `rgba(244, 63, 94, ${alpha})`
                              return (
                                <td key={a} className="border border-slate-900 p-1.5 text-center text-slate-100" style={{ backgroundColor: bg }}>
                                  {(prob * 100).toFixed(1)}%
                                </td>
                              )
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Temporal Holdout Calibration Table */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <h3 className="font-mono text-[11px] font-semibold uppercase text-slate-400">
                      Temporal Holdout Calibration ({forecast.calibrationHoldout.trainMatches} train → {forecast.calibrationHoldout.testMatches} test)
                    </h3>
                    {forecast.calibrationHoldout.temporalLeakageVerified && (
                      <span
                        data-testid="zero-leakage-badge"
                        className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[9px] font-semibold uppercase text-emerald-300"
                      >
                        ZERO TEMPORAL LEAKAGE
                      </span>
                    )}
                  </div>
                  <table className="w-full font-mono text-xs" data-testid="calibration-table">
                    <thead>
                      <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                        <th className="py-1.5 text-left">Model</th>
                        <th className="py-1.5 text-right">Brier ↓</th>
                        <th className="py-1.5 text-right">Log Loss ↓</th>
                        <th className="py-1.5 text-right">RPS ↓</th>
                      </tr>
                    </thead>
                    <tbody>
                      {forecast.calibrationHoldout.models.map((m) => (
                        <tr key={m.model} className="border-b border-slate-800/60">
                          <td className="py-1.5 text-slate-200">{m.model}</td>
                          <td className="py-1.5 text-right text-cyan-300">{m.brierScore.toFixed(4)}</td>
                          <td className="py-1.5 text-right text-slate-200">{m.logLoss.toFixed(4)}</td>
                          <td className="py-1.5 text-right text-emerald-300">{m.rps.toFixed(4)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-2 text-[11px] text-slate-500">
                    {isForecasting ? 'Refreshing forecast… ' : ''}{forecast.disclaimer}
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Panel B: Context-Bounded Tactical Hypothesis Desk */}
        <section className="space-y-4 lg:col-span-6">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Context-Bounded Tactical Hypothesis Desk</h2>
              <span className="rounded border border-indigo-500/40 bg-indigo-500/10 px-2 py-0.5 font-mono text-[10px] uppercase text-indigo-300">
                HYPOTHESIS_WITH_SIMULATION
              </span>
            </div>

            <div className="space-y-3">
              <label className="block space-y-1 text-xs">
                <span className="font-mono uppercase text-slate-400">Structured Tactical Question</span>
                <select
                  aria-label="Tactical question"
                  value={questionType}
                  onChange={(e) => setQuestionType(e.target.value as QuestionType)}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                >
                  {QUESTIONS.map((q) => <option key={q.value} value={q.value}>{q.label}</option>)}
                </select>
              </label>

              <div className="grid gap-3 sm:grid-cols-4">
                <label className="space-y-1 text-xs">
                  <span className="font-mono uppercase text-slate-400">From</span>
                  <select aria-label="From formation" value={fromFormation} onChange={(e) => setFromFormation(e.target.value as Formation)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100">
                    {(['4-3-3', '4-2-3-1', '3-5-2', '4-4-2'] as Formation[]).map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-mono uppercase text-slate-400">To</span>
                  <select aria-label="To formation" value={toFormation} onChange={(e) => setToFormation(e.target.value as Formation)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100">
                    {(['4-3-3', '4-2-3-1', '3-5-2', '4-4-2'] as Formation[]).map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-mono uppercase text-slate-400">Venue</span>
                  <select aria-label="Hypothesis venue" value={hypVenue} onChange={(e) => setHypVenue(e.target.value as Venue)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100">
                    <option value="home">Home</option>
                    <option value="away">Away</option>
                    <option value="neutral">Neutral</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs">
                  <span className="flex justify-between font-mono uppercase text-slate-400"><span>Opp</span><span>{oppStrength}</span></span>
                  <input type="range" min={35} max={95} value={oppStrength} onChange={(e) => setOppStrength(Number(e.target.value))} className="w-full accent-indigo-400" />
                </label>
              </div>

              <button
                type="button"
                data-testid="run-hypothesis-btn"
                disabled={isTestingHyp}
                onClick={() => void runHypothesis()}
                className="w-full rounded bg-cyan-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                {isTestingHyp ? 'Running HiGHS MILP + 2,000-Trial Counterfactual…' : 'Evaluate Tactical Hypothesis'}
              </button>
            </div>

            {hypErr && (
              <div className="mt-3 rounded border border-rose-500/50 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{hypErr}</div>
            )}

            {hypothesis && (
              <div className="mt-4 space-y-3 text-xs" data-testid="hypothesis-results">
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 font-medium text-slate-100">
                  {hypothesis.question}
                </div>

                <div className="rounded-lg border border-cyan-500/30 bg-cyan-950/20 p-3">
                  <h3 className="mb-1 font-mono text-[10px] font-semibold uppercase text-cyan-300">Observations</h3>
                  <ul className="list-disc space-y-0.5 pl-4 text-slate-200">
                    {hypothesis.observations.map((o) => <li key={o}>{o}</li>)}
                  </ul>
                </div>

                <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-3">
                  <h3 className="mb-1 font-mono text-[10px] font-semibold uppercase text-amber-300">Assumptions</h3>
                  <ul className="list-disc space-y-0.5 pl-4 text-slate-200">
                    {hypothesis.assumptions.map((a) => <li key={a}>{a}</li>)}
                  </ul>
                </div>

                <div className="rounded-lg border border-indigo-500/40 bg-indigo-950/25 p-3">
                  <div className="mb-1.5 flex items-center justify-between">
                    <h3 className="font-mono text-[10px] font-semibold uppercase text-indigo-300">Simulation Results</h3>
                    <span className="font-mono text-[10px] text-indigo-200">{hypothesis.simulationResults.visualizationMode}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                    <div className="rounded bg-slate-950/80 p-2">
                      <div className="text-[10px] text-slate-400">Baseline ({hypothesis.simulationResults.baseline.formation})</div>
                      <div className="text-slate-100">W {fmtPct(hypothesis.simulationResults.baseline.winProb)}</div>
                      <div className="text-slate-400">xG {hypothesis.simulationResults.baseline.expectedXg.toFixed(2)} / {hypothesis.simulationResults.baseline.expectedXga.toFixed(2)}</div>
                    </div>
                    <div className="rounded bg-slate-950/80 p-2">
                      <div className="text-[10px] text-slate-400">Counterfactual ({hypothesis.simulationResults.counterfactual.formation})</div>
                      <div className="text-cyan-300">W {fmtPct(hypothesis.simulationResults.counterfactual.winProb)}</div>
                      <div className="text-slate-400">xG {hypothesis.simulationResults.counterfactual.expectedXg.toFixed(2)} / {hypothesis.simulationResults.counterfactual.expectedXga.toFixed(2)}</div>
                    </div>
                    <div className="rounded bg-slate-950/80 p-2">
                      <div className="text-[10px] text-slate-400">Delta</div>
                      <div className={hypothesis.simulationResults.delta.deltaWinPp >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                        {hypothesis.simulationResults.delta.deltaWinPp >= 0 ? '+' : ''}{hypothesis.simulationResults.delta.deltaWinPp} pp
                      </div>
                      <div className="text-slate-400">
                        ΔxG {hypothesis.simulationResults.delta.deltaXg >= 0 ? '+' : ''}{hypothesis.simulationResults.delta.deltaXg.toFixed(2)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-rose-500/30 bg-rose-950/20 p-3">
                  <h3 className="mb-1 font-mono text-[10px] font-semibold uppercase text-rose-300">Counterarguments &amp; Trade-offs</h3>
                  <ul className="list-disc space-y-0.5 pl-4 text-slate-200">
                    {hypothesis.counterarguments.map((c) => <li key={c}>{c}</li>)}
                  </ul>
                </div>

                <div className="rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-[10px] text-slate-400">
                  Uncertainty: CI95 ±{(hypothesis.uncertainty.winCi95HalfWidth * 100).toFixed(1)} pp · {hypothesis.uncertainty.nTrials} trials · {hypothesis.uncertainty.counterfactualNotice}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}


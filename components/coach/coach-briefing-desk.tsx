'use client'

import { useEffect, useRef, useState } from 'react'

type Formation = '4-3-3' | '4-2-3-1' | '3-5-2' | '4-4-2'
type Venue = 'home' | 'away' | 'neutral'

interface OppositionPreset {
  id: string
  label: string
  opponentName: string
  opponentFormation: Formation
  pressingIntensity: number
  highLineHeight: number
  setPieceThreat: number
  opponentStrength: number
  defensiveWeaknesses: string[]
  attackingStrengths: string[]
}

const PRESETS: OppositionPreset[] = [
  {
    id: 'opp-high-press',
    label: 'High-Press 4-3-3',
    opponentName: 'Harbour City Lab',
    opponentFormation: '4-3-3',
    pressingIntensity: 0.82,
    highLineHeight: 0.78,
    setPieceThreat: 0.48,
    opponentStrength: 76,
    defensiveWeaknesses: ['space-behind-fullbacks', 'central-counter-rest-defence'],
    attackingStrengths: ['high-pressing-traps', 'half-space-overloads'],
  },
  {
    id: 'opp-low-block',
    label: 'Low-Block 4-4-2',
    opponentName: 'Midlands Athletic Lab',
    opponentFormation: '4-4-2',
    pressingIntensity: 0.36,
    highLineHeight: 0.28,
    setPieceThreat: 0.62,
    opponentStrength: 68,
    defensiveWeaknesses: ['cutbacks-from-byline', 'zone-14-late-runners'],
    attackingStrengths: ['compact-back-four', 'direct-long-ball-outlets'],
  },
  {
    id: 'opp-set-piece',
    label: 'Set-Piece Physical 3-5-2',
    opponentName: 'Highland United Lab',
    opponentFormation: '3-5-2',
    pressingIntensity: 0.58,
    highLineHeight: 0.46,
    setPieceThreat: 0.88,
    opponentStrength: 73,
    defensiveWeaknesses: ['wingback-recovery-channels', 'wide-1v1-isolation'],
    attackingStrengths: ['near-post-corner-routines', 'aerial-duel-volume'],
  },
]

interface BriefingResponse {
  dataProvenance: string
  epistemicClass: string
  selectedStrategy: string
  formation: string
  venue: string
  solverLatencyMs: number
  totalScriptDurationSec: number
  notice: string
  opponent: {
    opponentName: string
    formation: string
    pressingIntensity: number
    highLineHeight: number
    setPieceThreat: number
    defensiveWeaknesses: string[]
    attackingStrengths: string[]
    probableLineupConfidence: number
  }
  counterXI: {
    objectiveScore: number
    alternativeScore: number | null
    breakdown: Record<string, number>
    assignments: Array<{
      slotIndex: number
      slotPos: string
      playerId: string
      playerName: string
      shirt: number
      age: number
      workloadRisk: number
    }>
  }
  outcomeForecast: {
    winProb: number
    drawProb: number
    lossProb: number
    winCi95HalfWidth: number
    expectedXg: number
    expectedXga: number
  }
  keyMatchups: Array<{
    kind: string
    homePlayerName: string
    opponentUnitId: string
    totalAdvantage: number
    uncertaintyCi95: number
    visualizationMode: string
  }>
  setPiecePlan: Array<{
    assignment: string
    playerId: string
    playerName: string
    position: string
    aerialWinProb: number
    concedeRiskProb: number
    instruction: string
  }>
  subTriggers: Array<{
    trigger: string
    playerInId: string
    playerInName: string
    playerOutId: string
    playerOutName: string
    projectedImpactNote: string
  }>
  briefingScript: Array<{
    chapter: number
    title: string
    startSec: number
    endSec: number
    talkingPoint: string
  }>
}

function fmtSec(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function CoachBriefingDesk() {
  const [activePreset, setActivePreset] = useState<string>(PRESETS[0].id)
  const [opponentName, setOpponentName] = useState(PRESETS[0].opponentName)
  const [opponentFormation, setOpponentFormation] = useState<Formation>(PRESETS[0].opponentFormation)
  const [pressingIntensity, setPressingIntensity] = useState(PRESETS[0].pressingIntensity)
  const [highLineHeight, setHighLineHeight] = useState(PRESETS[0].highLineHeight)
  const [setPieceThreat, setSetPieceThreat] = useState(PRESETS[0].setPieceThreat)
  const [opponentStrength, setOpponentStrength] = useState(PRESETS[0].opponentStrength)
  const [weaknesses, setWeaknesses] = useState<string[]>(PRESETS[0].defensiveWeaknesses)
  const [strengths, setStrengths] = useState<string[]>(PRESETS[0].attackingStrengths)
  const [formation, setFormation] = useState<Formation>('4-3-3')
  const [venue, setVenue] = useState<Venue>('home')
  const [data, setData] = useState<BriefingResponse | null>(null)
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
        const res = await fetch('/api/v1/coach/briefing', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            opponentId: activePreset,
            opponentName,
            opponentFormation,
            pressingIntensity,
            highLineHeight,
            setPieceThreat,
            opponentStrength,
            defensiveWeaknesses: weaknesses,
            attackingStrengths: strengths,
            formation,
            venue,
            seed: 42,
          }),
        })
        const json = (await res.json()) as BriefingResponse & { error?: string }
        if (reqId !== requestIdRef.current) return
        if (!res.ok) {
          setError(json.error ?? `HTTP ${res.status}`)
          return
        }
        setData(json)
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return
        if (reqId !== requestIdRef.current) return
        setError('Failed to reach Coach Briefing API')
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false)
        }
      }
    }, 150)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [activePreset, opponentName, opponentFormation, pressingIntensity, highLineHeight, setPieceThreat, opponentStrength, weaknesses, strengths, formation, venue])

  const applyPreset = (preset: OppositionPreset) => {
    setActivePreset(preset.id)
    setOpponentName(preset.opponentName)
    setOpponentFormation(preset.opponentFormation)
    setPressingIntensity(preset.pressingIntensity)
    setHighLineHeight(preset.highLineHeight)
    setSetPieceThreat(preset.setPieceThreat)
    setOpponentStrength(preset.opponentStrength)
    setWeaknesses(preset.defensiveWeaknesses)
    setStrengths(preset.attackingStrengths)
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-slate-100">Opposition Preparation & Pre-Match Briefing Desk</h1>
          <p className="text-sm text-slate-400">
            Select an opposition tactical profile to auto-compute a counter-XI (SciPy HiGHS MILP), 7-pair PvP matchups,
            6-role set-piece marking assignments, conditional substitution triggers, and a 180-second timed briefing script.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 font-mono text-[10px] uppercase tracking-wider">
          <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-amber-300">
            SYNTHETIC LAB FIXTURE
          </span>
          <span className="rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-cyan-300">
            MODEL-DERIVED COUNTERFACTUAL
          </span>
        </div>
      </div>

      {/* Controls */}
      <div className="grid gap-4 lg:grid-cols-12">
        <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-mono text-xs uppercase tracking-wider text-slate-300">Opposition Dossier Presets</h2>
            {loading && <span className="font-mono text-[10px] text-cyan-400">Solving…</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p)}
                className={
                  activePreset === p.id
                    ? 'rounded-lg bg-cyan-500/20 px-3 py-1.5 font-mono text-xs text-cyan-200 ring-1 ring-cyan-400/50'
                    : 'rounded-lg bg-slate-800 px-3 py-1.5 font-mono text-xs text-slate-300 hover:bg-slate-700'
                }
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="font-mono text-[10px] uppercase text-slate-400">Our Formation</span>
              <select
                value={formation}
                onChange={(e) => setFormation(e.target.value as Formation)}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
              >
                {(['4-3-3', '4-2-3-1', '3-5-2', '4-4-2'] as Formation[]).map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-mono text-[10px] uppercase text-slate-400">Venue</span>
              <select
                value={venue}
                onChange={(e) => setVenue(e.target.value as Venue)}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
              >
                <option value="home">Home</option>
                <option value="neutral">Neutral</option>
                <option value="away">Away</option>
              </select>
            </label>
          </div>

          <div className="space-y-3 text-xs">
            <label className="block space-y-1">
              <div className="flex justify-between font-mono text-[10px] uppercase text-slate-400">
                <span>Pressing Intensity</span>
                <span className="text-cyan-300">{pressingIntensity.toFixed(2)}</span>
              </div>
              <input
                aria-label="Pressing Intensity"
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={pressingIntensity}
                onChange={(e) => setPressingIntensity(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between font-mono text-[10px] uppercase text-slate-400">
                <span>High Line Height</span>
                <span className="text-cyan-300">{highLineHeight.toFixed(2)}</span>
              </div>
              <input
                aria-label="High Line Height"
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={highLineHeight}
                onChange={(e) => setHighLineHeight(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between font-mono text-[10px] uppercase text-slate-400">
                <span>Set-Piece Threat</span>
                <span className="text-cyan-300">{setPieceThreat.toFixed(2)}</span>
              </div>
              <input
                aria-label="Set-Piece Threat"
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={setPieceThreat}
                onChange={(e) => setSetPieceThreat(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </label>
          </div>
          {error && (
            <div className="rounded border border-rose-500/40 bg-rose-500/10 p-2 font-mono text-xs text-rose-300">
              Error: {error}
            </div>
          )}
        </section>

        {/* Outcome Summary + Strategy */}
        <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-7">
          {data ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-mono text-xs uppercase tracking-wider text-slate-400">
                    Recommended Counter-Plan vs {data.opponent.opponentName} ({data.opponent.formation})
                  </h2>
                  <p className="mt-0.5 text-lg font-semibold text-cyan-300">
                    Objective: <span className="font-mono">{data.selectedStrategy}</span> · Shape {data.formation} ({data.venue})
                  </p>
                </div>
                <span className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-[11px] text-slate-300">
                  HiGHS {data.solverLatencyMs.toFixed(2)} ms · J={data.counterXI.objectiveScore.toFixed(2)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                  <div className="font-mono text-[10px] uppercase text-slate-400">Win Prob</div>
                  <div className="mt-1 font-mono text-xl font-semibold text-emerald-300">
                    {(data.outcomeForecast.winProb * 100).toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                  <div className="font-mono text-[10px] uppercase text-slate-400">Draw Prob</div>
                  <div className="mt-1 font-mono text-xl font-semibold text-slate-200">
                    {(data.outcomeForecast.drawProb * 100).toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                  <div className="font-mono text-[10px] uppercase text-slate-400">Loss Prob</div>
                  <div className="mt-1 font-mono text-xl font-semibold text-rose-300">
                    {(data.outcomeForecast.lossProb * 100).toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                  <div className="font-mono text-[10px] uppercase text-slate-400">Projected xG</div>
                  <div className="mt-1 font-mono text-xl font-semibold text-cyan-300">
                    {data.outcomeForecast.expectedXg.toFixed(2)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                  <div className="font-mono text-[10px] uppercase text-slate-400">Projected xGA</div>
                  <div className="mt-1 font-mono text-xl font-semibold text-amber-300">
                    {data.outcomeForecast.expectedXga.toFixed(2)}
                  </div>
                </div>
              </div>

              <div>
                <h3 className="mb-2 font-mono text-[10px] uppercase tracking-wider text-slate-400">Counter-XI Selection (11 Unique Players)</h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {data.counterXI.assignments.map((a) => (
                    <div key={a.slotIndex} className="rounded border border-slate-800 bg-slate-950/80 px-2.5 py-2 text-xs">
                      <div className="flex items-center justify-between font-mono text-[10px] text-cyan-400">
                        <span>{a.slotPos}</span>
                        <span>#{a.shirt}</span>
                      </div>
                      <div className="truncate font-medium text-slate-100">{a.playerName}</div>
                      <div className="font-mono text-[10px] text-slate-400">Age {a.age} · Risk {a.workloadRisk.toFixed(0)}</div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="py-12 text-center font-mono text-xs text-slate-400">Generating opposition briefing…</div>
          )}
        </section>
      </div>

      {data && (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Set-Piece Marking Plan */}
          <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-7">
            <h2 className="mb-3 font-mono text-xs uppercase tracking-wider text-slate-300">
              Set-Piece Defensive Marking Plan (6 Assignments)
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 font-mono text-[10px] uppercase text-slate-400">
                  <tr>
                    <th className="py-2 pr-3">Zone / Role</th>
                    <th className="py-2 pr-3">Assigned Player</th>
                    <th className="py-2 pr-3 text-right">Aerial Win</th>
                    <th className="py-2 pr-3 text-right">Concede Risk</th>
                    <th className="py-2">Instruction</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {data.setPiecePlan.map((sp) => (
                    <tr key={sp.assignment}>
                      <td className="py-2 pr-3 font-medium text-slate-100">{sp.assignment}</td>
                      <td className="py-2 pr-3 text-cyan-300">{sp.playerName} ({sp.position})</td>
                      <td className="py-2 pr-3 text-right font-mono text-emerald-300">{(sp.aerialWinProb * 100).toFixed(1)}%</td>
                      <td className="py-2 pr-3 text-right font-mono text-amber-300">{(sp.concedeRiskProb * 100).toFixed(1)}%</td>
                      <td className="py-2 text-slate-400">{sp.instruction}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Sub Triggers + Key Matchups */}
          <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-5">
            <div>
              <h2 className="mb-2 font-mono text-xs uppercase tracking-wider text-slate-300">
                Conditional Substitution Triggers
              </h2>
              <div className="space-y-2">
                {data.subTriggers.map((st) => (
                  <div key={st.trigger} className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs">
                    <div className="font-mono text-[10px] uppercase text-amber-300">{st.trigger}</div>
                    <div className="mt-0.5 font-medium text-slate-100">
                      IN <span className="text-emerald-300">{st.playerInName}</span> · OUT <span className="text-rose-300">{st.playerOutName}</span>
                    </div>
                    <p className="mt-0.5 text-slate-400">{st.projectedImpactNote}</p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h2 className="mb-2 font-mono text-xs uppercase tracking-wider text-slate-300">Key PvP Edges</h2>
              <div className="grid grid-cols-2 gap-2">
                {data.keyMatchups.slice(0, 4).map((m) => (
                  <div key={m.kind} className="rounded border border-slate-800 bg-slate-950 p-2 text-xs">
                    <div className="font-mono text-[10px] text-slate-400">{m.kind}</div>
                    <div className="truncate text-slate-100">{m.homePlayerName}</div>
                    <div className={m.totalAdvantage >= 0 ? 'font-mono text-emerald-300' : 'font-mono text-rose-300'}>
                      {m.totalAdvantage >= 0 ? '+' : ''}{m.totalAdvantage.toFixed(2)} edge
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* 180-Second Briefing Timeline */}
          <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 lg:col-span-12">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-mono text-xs uppercase tracking-wider text-slate-300">
                180-Second Pre-Match Tactical Briefing Script (00:00 – 03:00)
              </h2>
              <span className="font-mono text-[10px] text-slate-400">
                6 Chapters · Total {data.totalScriptDurationSec}s · Win CI95 ±{(data.outcomeForecast.winCi95HalfWidth * 100).toFixed(1)} pp
              </span>
            </div>
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {data.briefingScript.map((ch) => (
                <div key={ch.chapter} className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs">
                  <div className="flex items-center justify-between font-mono text-[10px] text-cyan-400">
                    <span>CH {ch.chapter} · {ch.title}</span>
                    <span>{fmtSec(ch.startSec)}–{fmtSec(ch.endSec)}</span>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-slate-300">{ch.talkingPoint}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 font-mono text-[10px] text-slate-500">{data.notice}</p>
          </section>
        </div>
      )}
    </div>
  )
}


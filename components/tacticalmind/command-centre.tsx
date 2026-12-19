'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FORMATION_SLOTS_UI,
  SYNTHETIC_LAB_SQUAD,
  type LabSquadPlayer,
  type TacticalPosition,
} from '@/lib/synthetic-lab'

type Formation = '4-3-3' | '4-2-3-1' | '3-5-2' | '4-4-2'
type Venue = 'home' | 'away' | 'neutral'
type MatchMode = 'pre_match' | 'in_play'
type OverlayMode = 'formation' | 'matchups' | 'pitch_control' | 'defensive_exposure'
type Strategy =
  | 'best_overall'
  | 'opposition_specific'
  | 'high_pressing'
  | 'counterattacking'
  | 'possession'
  | 'defensive'
  | 'physical'
  | 'rotation'
  | 'youth_development'
  | 'second_leg'

const STRATEGIES: Array<{ value: Strategy; label: string }> = [
  { value: 'best_overall', label: 'Best Overall' },
  { value: 'opposition_specific', label: 'Opposition Specific' },
  { value: 'high_pressing', label: 'High Pressing' },
  { value: 'counterattacking', label: 'Counterattacking' },
  { value: 'possession', label: 'Possession' },
  { value: 'defensive', label: 'Defensive' },
  { value: 'physical', label: 'Physical' },
  { value: 'rotation', label: 'Rotation (Low Risk)' },
  { value: 'youth_development', label: 'Youth Development' },
  { value: 'second_leg', label: 'Second Leg' },
]

interface ScenarioSnapshot {
  formation: Formation
  xiIds: string[]
  venue: Venue
  mode: MatchMode
  minuteRemaining: number
  scoreDiff: number
  activePlayersCount: number
  opponentStrength: number
}

interface ScenarioPrediction {
  accepted: boolean
  revision: number
  stage: string
  stageNote?: string
  winProb: number
  drawProb: number
  lossProb: number
  cleanSheetProb: number
  projectedXg: number
  projectedXga: number
  baselineDiff: {
    deltaWinPp: number
    deltaDrawPp: number
    deltaLossPp: number
    deltaXg: number
    deltaXga: number
  } | null
  modelVersion: string
  counterfactualNotice: string
}

interface SolveSolution {
  rank: number
  strategy: Strategy
  formation: Formation
  objectiveScore: number
  breakdown: { T: number; M: number; C: number; F: number; R: number }
  assignments: Array<{ slotIndex: number; slotPosition: TacticalPosition; playerId: string }>
  simulation: {
    nTrials: number
    winProb: number
    drawProb: number
    lossProb: number
    winCi95HalfWidth: number
    expectedXg: number
    expectedXga: number
  }
}

interface SolveResponse {
  solver: string
  solverLatencyMs: number
  formation: Formation
  strategy: Strategy
  dataProvenance: string
  solutions: SolveSolution[]
  counterfactualNotice: string
}

const OPPOSITION_MARKERS: Array<{ id: string; label: string; x: number; y: number }> = [
  { id: 'opp-gk', label: 'GK', x: 98, y: 34 },
  { id: 'opp-rb', label: 'RB', x: 81, y: 11 },
  { id: 'opp-rcb', label: 'CB', x: 84, y: 26 },
  { id: 'opp-lcb', label: 'CB', x: 84, y: 42 },
  { id: 'opp-lb', label: 'LB', x: 81, y: 57 },
  { id: 'opp-dm', label: 'DM', x: 65, y: 34 },
  { id: 'opp-rcm', label: 'CM', x: 56, y: 19 },
  { id: 'opp-lcm', label: 'CM', x: 56, y: 49 },
  { id: 'opp-rw', label: 'RW', x: 35, y: 13 },
  { id: 'opp-st', label: 'ST', x: 28, y: 34 },
  { id: 'opp-lw', label: 'LW', x: 35, y: 55 },
]

const PLAYER_BY_ID = new Map<string, LabSquadPlayer>(SYNTHETIC_LAB_SQUAD.map((p) => [p.player_id, p]))

function buildDefaultXi(formation: Formation): string[] {
  const slots = FORMATION_SLOTS_UI[formation]
  const used = new Set<string>()
  const ids: string[] = []
  for (const slot of slots) {
    const pick =
      SYNTHETIC_LAB_SQUAD.find((p) => !used.has(p.player_id) && p.positions.includes(slot.pos)) ??
      SYNTHETIC_LAB_SQUAD.find((p) => !used.has(p.player_id))!
    used.add(pick.player_id)
    ids.push(pick.player_id)
  }
  return ids
}

function computeLineupIndices(xiIds: string[], activePlayersCount: number) {
  const activePlayers = xiIds
    .slice(0, activePlayersCount)
    .map((id) => PLAYER_BY_ID.get(id))
    .filter((p): p is LabSquadPlayer => Boolean(p))
  if (activePlayers.length === 0) {
    return { attack: 50, defense: 50, midfield: 50, pressing: 50, goalkeeping: 50, matchupEdge: 50, chemistry: 50 }
  }
  const avg = (fn: (p: LabSquadPlayer) => number) =>
    Number((activePlayers.reduce((sum, p) => sum + fn(p), 0) / activePlayers.length).toFixed(2))
  const gk = activePlayers.find((p) => p.positions.includes('GK')) ?? activePlayers[0]
  return {
    attack: avg((p) => p.attack),
    defense: avg((p) => p.defense),
    midfield: avg((p) => p.midfield),
    pressing: avg((p) => p.pressing),
    goalkeeping: gk.goalkeeping,
    matchupEdge: avg((p) => p.matchup_advantage),
    chemistry: avg((p) => p.collective_chemistry),
  }
}

const INITIAL_FORMATION: Formation = '4-3-3'
const INITIAL_SNAPSHOT: ScenarioSnapshot = {
  formation: INITIAL_FORMATION,
  xiIds: buildDefaultXi(INITIAL_FORMATION),
  venue: 'home',
  mode: 'pre_match',
  minuteRemaining: 90,
  scoreDiff: 0,
  activePlayersCount: 11,
  opponentStrength: 70,
}

export function CommandCentre() {
  const [state, setState] = useState<ScenarioSnapshot>(INITIAL_SNAPSHOT)
  const [history, setHistory] = useState<ScenarioSnapshot[]>([INITIAL_SNAPSHOT])
  const [historyIdx, setHistoryIdx] = useState(0)
  const [baselinePred, setBaselinePred] = useState<ScenarioPrediction | null>(null)
  const [prediction, setPrediction] = useState<ScenarioPrediction | null>(null)
  const [overlay, setOverlay] = useState<OverlayMode>('formation')
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null)
  const [scenarioError, setScenarioError] = useState<string | null>(null)
  const [isRecalculating, setIsRecalculating] = useState(false)

  const [strategy, setStrategy] = useState<Strategy>('high_pressing')
  const [solveResult, setSolveResult] = useState<SolveResponse | null>(null)
  const [solveError, setSolveError] = useState<string | null>(null)
  const [isSolving, setIsSolving] = useState(false)

  const [matchupData, setMatchupData] = useState<{
    playerDuels: Array<{
      slotIndex: number
      playerId: string
      name: string
      positions: string[]
      isGoalkeeper: boolean
      attacking: { oneVOneDribble: number; aerialDuel: number; shotGenerationPer90: number }
      defensive: { tackleSuccess: number; recoverySuccess: number; exposureRisk: number }
      goalkeeper: { postShotSaveProb: number | null }
      eventContext: string
    }>
  } | null>(null)

  const [saveLabel, setSaveLabel] = useState('Match Plan A')
  const [savedScenarios, setSavedScenarios] = useState<Array<{
    id: string
    label: string
    formation: string
    venue: string
    winProb: number
    projectedXg: number
    projectedXga: number
  }>>([])

  const revisionRef = useRef(0)
  const latestAppliedRef = useRef(0)
  const baselineRef = useRef<{
    winProb: number
    drawProb: number
    lossProb: number
    projectedXg: number
    projectedXga: number
  } | null>(null)

  const slots = FORMATION_SLOTS_UI[state.formation]
  const benchPlayers = useMemo(() => {
    const inXi = new Set(state.xiIds)
    return SYNTHETIC_LAB_SQUAD.filter((p) => !inXi.has(p.player_id))
  }, [state.xiIds])

  const evaluateScenario = useCallback(async (snap: ScenarioSnapshot, resetBaseline = false) => {
    revisionRef.current += 1
    const rev = revisionRef.current
    setIsRecalculating(true)
    setScenarioError(null)
    const indices = computeLineupIndices(snap.xiIds, snap.activePlayersCount)
    try {
      const res = await fetch('/api/v1/tacticalmind/scenario', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          scenarioId: 'scn-lab-1',
          revision: rev,
          latestAppliedRevision: latestAppliedRef.current,
          stage: 'provisional',
          venue: snap.venue,
          mode: snap.mode,
          minuteRemaining: snap.mode === 'pre_match' ? 90 : snap.minuteRemaining,
          scoreDiff: snap.mode === 'pre_match' ? 0 : snap.scoreDiff,
          activePlayersCount: snap.activePlayersCount,
          opponentStrength: snap.opponentStrength,
          lineupIndices: indices,
          baseline: !resetBaseline && baselineRef.current ? baselineRef.current : undefined,
        }),
      })
      const data = await res.json()
      if (rev < latestAppliedRef.current) return
      if (!res.ok) {
        setScenarioError(`${res.status}: ${data.error ?? data.reason ?? 'SCENARIO_ERROR'}`)
        return
      }
      latestAppliedRef.current = rev
      setPrediction(data as ScenarioPrediction)
      if (resetBaseline || !baselineRef.current) {
        baselineRef.current = {
          winProb: data.winProb,
          drawProb: data.drawProb,
          lossProb: data.lossProb,
          projectedXg: data.projectedXg,
          projectedXga: data.projectedXga,
        }
        setBaselinePred(data as ScenarioPrediction)
      }
    } catch (err) {
      setScenarioError(err instanceof Error ? err.message : 'Network error')
    } finally {
      if (rev === revisionRef.current) setIsRecalculating(false)
    }
  }, [])

  useEffect(() => {
    void evaluateScenario(INITIAL_SNAPSHOT, true)
    fetch('/api/v1/tacticalmind/scenarios')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.scenarios)) setSavedScenarios(d.scenarios)
      })
      .catch(() => {})
  }, [evaluateScenario])

  useEffect(() => {
    fetch('/api/v1/tacticalmind/matchups', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        formation: state.formation,
        venue: state.venue,
        opponentStrength: state.opponentStrength,
        xiIds: state.xiIds,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && Array.isArray(d.playerDuels)) setMatchupData(d)
      })
      .catch(() => {})
  }, [state.formation, state.venue, state.opponentStrength, state.xiIds])

  const handleSaveScenario = async () => {
    if (!prediction || !saveLabel.trim()) return
    const res = await fetch('/api/v1/tacticalmind/scenarios', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        label: saveLabel.trim(),
        formation: state.formation,
        venue: state.venue,
        mode: state.mode,
        activePlayersCount: state.activePlayersCount,
        opponentStrength: state.opponentStrength,
        xiIds: state.xiIds,
        winProb: prediction.winProb,
        drawProb: prediction.drawProb,
        lossProb: prediction.lossProb,
        projectedXg: prediction.projectedXg,
        projectedXga: prediction.projectedXga,
      }),
    })
    const data = await res.json()
    if (res.ok && Array.isArray(data.scenarios)) {
      setSavedScenarios(data.scenarios)
    }
  }

  const commitChange = useCallback(
    (next: ScenarioSnapshot) => {
      setState(next)
      setHistory((prev) => [...prev.slice(0, historyIdx + 1), next])
      setHistoryIdx((prev) => prev + 1)
      void evaluateScenario(next, false)
    },
    [evaluateScenario, historyIdx],
  )

  const handleUndo = () => {
    if (historyIdx <= 0) return
    const nextIdx = historyIdx - 1
    const snap = history[nextIdx]
    setHistoryIdx(nextIdx)
    setState(snap)
    void evaluateScenario(snap, false)
  }

  const handleRedo = () => {
    if (historyIdx >= history.length - 1) return
    const nextIdx = historyIdx + 1
    const snap = history[nextIdx]
    setHistoryIdx(nextIdx)
    setState(snap)
    void evaluateScenario(snap, false)
  }

  const handleResetBaseline = () => {
    setSelectedSlot(null)
    setHistory([state])
    setHistoryIdx(0)
    baselineRef.current = null
    void evaluateScenario(state, true)
  }

  const handleFormationChange = (formation: Formation) => {
    setSelectedSlot(null)
    commitChange({ ...state, formation, xiIds: buildDefaultXi(formation) })
  }

  const handleSwapWithBench = (benchId: string) => {
    if (selectedSlot === null) return
    const nextXi = [...state.xiIds]
    nextXi[selectedSlot] = benchId
    setSelectedSlot(null)
    commitChange({ ...state, xiIds: nextXi })
  }

  const handleRunOptimizer = async () => {
    setIsSolving(true)
    setSolveError(null)
    try {
      const res = await fetch('/api/v1/tacticalmind/solve', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          formation: state.formation,
          strategy,
          topK: 3,
          opponentStrength: state.opponentStrength,
          seed: 42,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setSolveError(`${res.status}: ${data.error ?? 'SOLVER_FAILED'}`)
        return
      }
      setSolveResult(data as SolveResponse)
    } catch (err) {
      setSolveError(err instanceof Error ? err.message : 'Solver network error')
    } finally {
      setIsSolving(false)
    }
  }

  const handleApplySolution = (sol: SolveSolution) => {
    const ordered = [...sol.assignments]
      .sort((a, b) => a.slotIndex - b.slotIndex)
      .map((a) => a.playerId)
    setSelectedSlot(null)
    commitChange({ ...state, formation: sol.formation, xiIds: ordered })
  }

  const fmtPct = (v: number) => `${(v * 100).toFixed(1)}%`
  const fmtDelta = (v: number | undefined, suffix: string) => {
    if (v === undefined) return '0.00'
    return `${v >= 0 ? '+' : ''}${v}${suffix}`
  }

  const activeIndices = useMemo(
    () => computeLineupIndices(state.xiIds, state.activePlayersCount),
    [state.xiIds, state.activePlayersCount],
  )

  return (
    <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6">
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
        <strong>SYNTHETIC LAB FIXTURE · TACTICAL_SIMULATION:</strong> 19-player lab squad and opposition profile are
        deterministic synthetic inputs for verifying live API and SciPy HiGHS MILP calculations. All outputs are
        counterfactual model estimates — not guarantees or observed match results. M2.2 native parity gate remains{' '}
        <span className="font-mono font-semibold">UNRESOLVED</span>.
      </div>

      {/* Controls Bar */}
      <section className="grid gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4 md:grid-cols-2 xl:grid-cols-6">
        <label className="space-y-1 text-xs">
          <span className="font-mono uppercase text-slate-400">Formation</span>
          <select
            aria-label="Formation"
            value={state.formation}
            onChange={(e) => handleFormationChange(e.target.value as Formation)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
          >
            {(['4-3-3', '4-2-3-1', '3-5-2', '4-4-2'] as Formation[]).map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
        </label>

        <div className="space-y-1 text-xs">
          <span className="font-mono uppercase text-slate-400">Venue</span>
          <div className="grid grid-cols-3 gap-1">
            {(['home', 'away', 'neutral'] as Venue[]).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => commitChange({ ...state, venue: v })}
                className={
                  state.venue === v
                    ? 'rounded bg-cyan-500 px-2 py-1.5 font-mono text-[11px] font-semibold uppercase text-slate-950'
                    : 'rounded border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-[11px] uppercase text-slate-300 hover:border-slate-500'
                }
              >
                {v}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1 text-xs">
          <span className="font-mono uppercase text-slate-400">Mode</span>
          <div className="grid grid-cols-2 gap-1">
            {(['pre_match', 'in_play'] as MatchMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => commitChange({ ...state, mode: m })}
                className={
                  state.mode === m
                    ? 'rounded bg-emerald-500 px-2 py-1.5 font-mono text-[11px] font-semibold uppercase text-slate-950'
                    : 'rounded border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-[11px] uppercase text-slate-300 hover:border-slate-500'
                }
              >
                {m === 'pre_match' ? 'Pre-Match' : 'In-Play'}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1 text-xs">
          <span className="font-mono uppercase text-slate-400">Active Players (Red Card)</span>
          <div className="grid grid-cols-3 gap-1">
            {[11, 10, 9].map((cnt) => (
              <button
                key={cnt}
                type="button"
                data-testid={`players-${cnt}`}
                onClick={() => commitChange({ ...state, activePlayersCount: cnt })}
                className={
                  state.activePlayersCount === cnt
                    ? cnt < 11
                      ? 'rounded bg-rose-500 px-2 py-1.5 font-mono text-[11px] font-semibold text-white'
                      : 'rounded bg-cyan-500 px-2 py-1.5 font-mono text-[11px] font-semibold text-slate-950'
                    : 'rounded border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-[11px] text-slate-300 hover:border-slate-500'
                }
              >
                {cnt}{cnt < 11 ? ' RC' : ''}
              </button>
            ))}
          </div>
        </div>

        <label className="space-y-1 text-xs">
          <span className="flex justify-between font-mono uppercase text-slate-400">
            <span>Opp Strength</span>
            <span className="text-slate-100">{state.opponentStrength}</span>
          </span>
          <input
            type="range"
            min={20}
            max={100}
            value={state.opponentStrength}
            onChange={(e) => commitChange({ ...state, opponentStrength: Number(e.target.value) })}
            className="w-full accent-cyan-400"
          />
        </label>

        <div className="flex items-end gap-1.5">
          <button
            type="button"
            disabled={historyIdx <= 0}
            onClick={handleUndo}
            className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] uppercase text-slate-200 disabled:opacity-40"
          >
            Undo
          </button>
          <button
            type="button"
            disabled={historyIdx >= history.length - 1}
            onClick={handleRedo}
            className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] uppercase text-slate-200 disabled:opacity-40"
          >
            Redo
          </button>
          <button
            type="button"
            onClick={handleResetBaseline}
            className="rounded border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 font-mono text-[11px] uppercase text-cyan-300"
          >
            Reset Base
          </button>
        </div>

        {state.mode === 'in_play' && (
          <div className="flex flex-wrap items-center gap-6 border-t border-slate-800 pt-3 md:col-span-2 xl:col-span-6">
            <label className="flex items-center gap-3 text-xs">
              <span className="font-mono uppercase text-slate-400">Minutes Left</span>
              <input
                type="range"
                min={5}
                max={90}
                value={state.minuteRemaining}
                onChange={(e) => commitChange({ ...state, minuteRemaining: Number(e.target.value) })}
                className="w-40 accent-emerald-400"
              />
              <span className="font-mono font-semibold text-emerald-300">{state.minuteRemaining}&apos;</span>
            </label>
            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono uppercase text-slate-400">Score Diff</span>
              <button
                type="button"
                onClick={() => commitChange({ ...state, scoreDiff: Math.max(-5, state.scoreDiff - 1) })}
                className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono"
              >
                -
              </button>
              <span className="w-8 text-center font-mono font-semibold text-slate-100">
                {state.scoreDiff > 0 ? `+${state.scoreDiff}` : state.scoreDiff}
              </span>
              <button
                type="button"
                onClick={() => commitChange({ ...state, scoreDiff: Math.min(5, state.scoreDiff + 1) })}
                className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono"
              >
                +
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Main Split: Interactive Pitch + Right Analytics */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Pitch + Bench */}
        <section className="space-y-4 lg:col-span-7">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-100">FIFA 105m × 68m Tactical Pitch</h2>
                <span className="font-mono text-[11px] text-slate-400">
                  {selectedSlot !== null
                    ? `Selected slot: ${slots[selectedSlot]?.label} — pick bench player below`
                    : 'Click any starter to swap'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ['formation', 'Formation'],
                    ['matchups', 'Matchups'],
                    ['pitch_control', 'Pitch Control'],
                    ['defensive_exposure', 'Def Exposure'],
                  ] as Array<[OverlayMode, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setOverlay(key)}
                    className={
                      overlay === key
                        ? 'rounded bg-cyan-500/20 px-2 py-1 font-mono text-[10px] uppercase text-cyan-300 ring-1 ring-cyan-500/40'
                        : 'rounded px-2 py-1 font-mono text-[10px] uppercase text-slate-400 hover:bg-slate-800'
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <svg
              viewBox="-2 -2 109 72"
              className="h-auto w-full rounded-lg border border-emerald-900/70 bg-emerald-950"
              role="img"
              aria-label="Interactive 105m by 68m football pitch"
            >
              {/* Striped turf */}
              {Array.from({ length: 14 }, (_, i) => (
                <rect
                  key={i}
                  x={i * (105 / 14)}
                  y={0}
                  width={105 / 14}
                  height={68}
                  fill={i % 2 === 0 ? '#0d3d28' : '#0b3523'}
                />
              ))}

              {/* Overlay: Pitch Control Voronoi tint */}
              {overlay === 'pitch_control' && (
                <g opacity={0.35}>
                  <rect x={0} y={0} width={52.5} height={68} fill="#0ea5e9" />
                  <rect x={52.5} y={0} width={52.5} height={68} fill="#f43f5e" opacity={0.45} />
                  {slots.map((slot, idx) => {
                    const p = PLAYER_BY_ID.get(state.xiIds[idx])
                    const radius = idx >= state.activePlayersCount ? 0 : 8 + ((p?.midfield ?? 70) - 55) * 0.12
                    return <circle key={slot.slotIndex} cx={slot.x} cy={slot.y} r={Math.max(4, radius)} fill="#38bdf8" opacity={0.5} />
                  })}
                </g>
              )}

              {/* Overlay: Defensive Exposure */}
              {overlay === 'defensive_exposure' && (
                <g>
                  <rect x={0} y={4} width={30} height={60} fill="#ef4444" opacity={0.08 + (11 - state.activePlayersCount) * 0.12} />
                  <ellipse cx={26} cy={14} rx={12} ry={8} fill="#f97316" opacity={0.28} />
                  <ellipse cx={26} cy={54} rx={12} ry={8} fill="#f97316" opacity={0.28} />
                  {state.activePlayersCount < 11 && (
                    <ellipse cx={52} cy={34} rx={15} ry={18} fill="#ef4444" opacity={0.28} />
                  )}
                </g>
              )}

              {/* Pitch markings */}
              <g fill="none" stroke="rgba(226,232,240,0.45)" strokeWidth={0.35}>
                <rect x={0} y={0} width={105} height={68} />
                <line x1={52.5} y1={0} x2={52.5} y2={68} />
                <circle cx={52.5} cy={34} r={9.15} />
                <circle cx={52.5} cy={34} r={0.5} fill="rgba(226,232,240,0.65)" />
                <rect x={0} y={13.84} width={16.5} height={40.32} />
                <rect x={88.5} y={13.84} width={16.5} height={40.32} />
                <rect x={0} y={24.84} width={5.5} height={18.32} />
                <rect x={99.5} y={24.84} width={5.5} height={18.32} />
              </g>

              {/* Overlay: Matchups dashed connectors */}
              {overlay === 'matchups' && (
                <g>
                  {slots.map((slot, idx) => {
                    if (idx >= state.activePlayersCount) return null
                    const opp = OPPOSITION_MARKERS[idx]
                    if (!opp) return null
                    return (
                      <line
                        key={`mu-${slot.slotIndex}`}
                        x1={slot.x}
                        y1={slot.y}
                        x2={opp.x}
                        y2={opp.y}
                        stroke="#fbbf24"
                        strokeWidth={0.35}
                        strokeDasharray="1.2 1.0"
                        opacity={0.75}
                      />
                    )
                  })}
                  {OPPOSITION_MARKERS.map((opp) => (
                    <g key={opp.id} transform={`translate(${opp.x}, ${opp.y})`}>
                      <circle r={2.2} fill="#881337" stroke="#fb7185" strokeWidth={0.35} />
                      <text y={0.85} textAnchor="middle" fontSize={1.8} fill="#ffe4e6" fontFamily="monospace">
                        {opp.label}
                      </text>
                    </g>
                  ))}
                </g>
              )}

              {/* Home XI Nodes */}
              {slots.map((slot, idx) => {
                const player = PLAYER_BY_ID.get(state.xiIds[idx])
                const sentOff = idx >= state.activePlayersCount
                const isSelected = selectedSlot === idx
                const outOfPosition = player ? !player.positions.includes(slot.pos) : false
                return (
                  <g
                    key={slot.slotIndex}
                    data-testid={`pitch-slot-${idx}`}
                    transform={`translate(${slot.x}, ${slot.y})`}
                    className="cursor-pointer"
                    onClick={() => setSelectedSlot(isSelected ? null : idx)}
                  >
                    <circle
                      r={isSelected ? 3.5 : 2.9}
                      fill={sentOff ? '#450a0a' : isSelected ? '#06b6d4' : outOfPosition ? '#92400e' : '#0f172a'}
                      stroke={sentOff ? '#f43f5e' : isSelected ? '#e0f2fe' : '#38bdf8'}
                      strokeWidth={isSelected ? 0.65 : 0.45}
                    />
                    <text y={0.95} textAnchor="middle" fontSize={2.3} fontWeight="bold" fill={sentOff ? '#fda4af' : '#f8fafc'} fontFamily="monospace">
                      {sentOff ? 'RC' : player?.shirt ?? '?'}
                    </text>
                    <rect x={-5.8} y={3.4} width={11.6} height={2.8} rx={0.6} fill="rgba(2,6,23,0.85)" />
                    <text y={5.3} textAnchor="middle" fontSize={1.85} fill="#e2e8f0" fontFamily="sans-serif">
                      {slot.label} {player?.name.split(' ')[1] ?? ''}
                    </text>
                  </g>
                )
              })}
            </svg>
          </div>

          {/* Bench Swap Tray */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wide text-slate-300">
                Bench ({benchPlayers.length} available — synthetic lab squad)
              </h3>
              {selectedSlot !== null && (
                <span className="rounded bg-cyan-500/20 px-2 py-0.5 font-mono text-[11px] text-cyan-300">
                  Swapping slot #{selectedSlot} ({slots[selectedSlot]?.label})
                </span>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {benchPlayers.map((p) => {
                const fitsSelected = selectedSlot !== null && p.positions.includes(slots[selectedSlot].pos)
                return (
                  <button
                    key={p.player_id}
                    type="button"
                    data-testid={`bench-${p.player_id}`}
                    disabled={selectedSlot === null}
                    onClick={() => handleSwapWithBench(p.player_id)}
                    className={
                      selectedSlot !== null
                        ? fitsSelected
                          ? 'rounded-lg border border-emerald-500/60 bg-emerald-500/10 p-2.5 text-left transition hover:bg-emerald-500/20'
                          : 'rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-left transition hover:border-cyan-500'
                        : 'cursor-not-allowed rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-left opacity-70'
                    }
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-100">
                        #{p.shirt} {p.name}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">Age {p.age}</span>
                    </div>
                    <div className="mt-1 flex flex-col gap-0.5 font-mono text-[10px]">
                      <span className="text-cyan-300">{p.positions.join('/')}</span>
                      <span className="text-slate-400">ATK {p.attack} · DEF {p.defense}</span>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        </section>

        {/* Right: Predictions, Baseline Diff, Optimizer */}
        <section className="space-y-4 lg:col-span-5">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Live Outcome Forecast</h2>
              <div className="flex items-center gap-2">
                <span className="rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] uppercase text-cyan-300">
                  {prediction?.stage ?? 'loading'}
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  rev #{prediction?.revision ?? 0} {isRecalculating ? '…' : ''}
                </span>
              </div>
            </div>

            {scenarioError && (
              <div className="mb-3 rounded border border-rose-500/50 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {scenarioError}
              </div>
            )}

            {prediction && (
              <div className="space-y-4">
                {/* W/D/L Stacked Bar */}
                <div>
                  <div className="mb-1.5 flex justify-between font-mono text-xs">
                    <span className="text-emerald-300">Win {fmtPct(prediction.winProb)}</span>
                    <span className="text-slate-300">Draw {fmtPct(prediction.drawProb)}</span>
                    <span className="text-rose-300">Loss {fmtPct(prediction.lossProb)}</span>
                  </div>
                  <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div className="bg-emerald-500 transition-all" style={{ width: `${prediction.winProb * 100}%` }} />
                    <div className="bg-slate-400 transition-all" style={{ width: `${prediction.drawProb * 100}%` }} />
                    <div className="bg-rose-500 transition-all" style={{ width: `${prediction.lossProb * 100}%` }} />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg border border-slate-800 bg-slate-950 p-2.5">
                    <div className="font-mono text-[10px] uppercase text-slate-400">Proj xG</div>
                    <div data-testid="projected-xg" className="font-mono text-lg font-bold text-cyan-300">
                      {prediction.projectedXg.toFixed(3)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-950 p-2.5">
                    <div className="font-mono text-[10px] uppercase text-slate-400">Proj xGA</div>
                    <div data-testid="projected-xga" className="font-mono text-lg font-bold text-rose-300">
                      {prediction.projectedXga.toFixed(3)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-950 p-2.5">
                    <div className="font-mono text-[10px] uppercase text-slate-400">Clean Sheet</div>
                    <div className="font-mono text-lg font-bold text-emerald-300">
                      {fmtPct(prediction.cleanSheetProb)}
                    </div>
                  </div>
                </div>

                {/* Before vs After Baseline Comparison Table */}
                {baselinePred && (
                  <div>
                    <h3 className="mb-1.5 font-mono text-[11px] font-semibold uppercase text-slate-400">
                      Before vs. After Baseline Comparison
                    </h3>
                    <table className="w-full text-xs" data-testid="baseline-diff-table">
                      <thead>
                        <tr className="border-b border-slate-800 font-mono text-[10px] uppercase text-slate-400">
                          <th className="py-1.5 text-left">Metric</th>
                          <th className="py-1.5 text-right">Original XI</th>
                          <th className="py-1.5 text-right">Modified XI</th>
                          <th className="py-1.5 text-right">Impact</th>
                        </tr>
                      </thead>
                      <tbody className="font-mono">
                        {[
                          { label: 'Win %', base: fmtPct(baselinePred.winProb), mod: fmtPct(prediction.winProb), d: prediction.baselineDiff?.deltaWinPp, suf: ' pp', goodPos: true },
                          { label: 'Draw %', base: fmtPct(baselinePred.drawProb), mod: fmtPct(prediction.drawProb), d: prediction.baselineDiff?.deltaDrawPp, suf: ' pp', goodPos: false },
                          { label: 'Loss %', base: fmtPct(baselinePred.lossProb), mod: fmtPct(prediction.lossProb), d: prediction.baselineDiff?.deltaLossPp, suf: ' pp', goodPos: false },
                          { label: 'Proj xG', base: baselinePred.projectedXg.toFixed(3), mod: prediction.projectedXg.toFixed(3), d: prediction.baselineDiff?.deltaXg, suf: '', goodPos: true },
                          { label: 'Proj xGA', base: baselinePred.projectedXga.toFixed(3), mod: prediction.projectedXga.toFixed(3), d: prediction.baselineDiff?.deltaXga, suf: '', goodPos: false },
                        ].map((row) => {
                          const positive = (row.d ?? 0) > 0
                          const negative = (row.d ?? 0) < 0
                          const color =
                            row.d === undefined || row.d === 0
                              ? 'text-slate-400'
                              : (row.goodPos ? positive : negative)
                                ? 'text-emerald-300'
                                : 'text-rose-300'
                          return (
                            <tr key={row.label} className="border-b border-slate-800/60">
                              <td className="py-1.5 text-slate-300">{row.label}</td>
                              <td className="py-1.5 text-right text-slate-400">{row.base}</td>
                              <td className="py-1.5 text-right text-slate-100">{row.mod}</td>
                              <td className={`py-1.5 text-right font-semibold ${color}`}>
                                {fmtDelta(row.d, row.suf)}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 font-mono text-[10px] text-slate-400">
                  <span>ATK {activeIndices.attack.toFixed(1)}</span>
                  <span>· MID {activeIndices.midfield.toFixed(1)}</span>
                  <span>· DEF {activeIndices.defense.toFixed(1)}</span>
                  <span>· PRS {activeIndices.pressing.toFixed(1)}</span>
                  <span>· GK {activeIndices.goalkeeping.toFixed(1)}</span>
                </div>
              </div>
            )}
          </div>

          {/* SciPy HiGHS MILP Optimizer Panel */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <h2 className="mb-1 text-sm font-semibold text-slate-100">SciPy HiGHS MILP Optimizer</h2>
            <p className="mb-3 text-xs text-slate-400">
              Live Python backend (<code className="font-mono text-slate-300">POST /api/v1/tacticalmind/solve</code>) returning Top-3 distinct
              feasible XIs + 2,000-trial Monte Carlo CI95.
            </p>
            <div className="flex gap-2">
              <select
                aria-label="Optimization strategy"
                value={strategy}
                onChange={(e) => setStrategy(e.target.value as Strategy)}
                className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-100"
              >
                {STRATEGIES.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
              <button
                type="button"
                data-testid="run-milp-btn"
                disabled={isSolving}
                onClick={() => void handleRunOptimizer()}
                className="rounded bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
              >
                {isSolving ? 'Solving…' : 'Run HiGHS MILP Optimizer'}
              </button>
            </div>

            {solveError && (
              <div className="mt-3 rounded border border-rose-500/50 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {solveError}
              </div>
            )}

            {solveResult && (
              <div className="mt-3 space-y-2.5" data-testid="milp-results">
                <div className="flex items-center justify-between font-mono text-[11px] text-slate-400">
                  <span>{solveResult.solver} · {solveResult.formation}</span>
                  <span className="text-emerald-300">{solveResult.solverLatencyMs} ms</span>
                </div>
                {solveResult.solutions.map((sol) => (
                  <div key={sol.rank} className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs font-semibold text-cyan-300">Rank #{sol.rank}</span>
                        <span className="ml-2 font-mono text-[11px] text-slate-400">
                          J = {sol.objectiveScore.toFixed(2)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleApplySolution(sol)}
                        className="rounded border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase text-cyan-300 hover:bg-cyan-500/20"
                      >
                        Apply to Pitch
                      </button>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-2 font-mono text-[10px] text-slate-300">
                      <span>T {sol.breakdown.T}</span>
                      <span>M {sol.breakdown.M}</span>
                      <span>C {sol.breakdown.C}</span>
                      <span>F {sol.breakdown.F}</span>
                      <span className="text-amber-300">R {sol.breakdown.R}</span>
                    </div>
                    <div className="mt-1.5 font-mono text-[10px] text-slate-400">
                      MC ({sol.simulation.nTrials}):{' '}
                      <span className="text-emerald-300">W {fmtPct(sol.simulation.winProb)}</span>
                      {' '}(±{(sol.simulation.winCi95HalfWidth * 100).toFixed(1)}%) ·{' '}
                      D {fmtPct(sol.simulation.drawProb)} ·{' '}
                      L {fmtPct(sol.simulation.lossProb)} ·{' '}
                      xG {sol.simulation.expectedXg.toFixed(2)} / xGA {sol.simulation.expectedXga.toFixed(2)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Click-Player PvP Matchup Inspector */}
          {selectedSlot !== null && matchupData?.playerDuels[selectedSlot] && (
            <div className="rounded-xl border border-indigo-500/40 bg-slate-900/70 p-4" data-testid="pvp-matchup-inspector">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">
                  PvP Matchup: {matchupData.playerDuels[selectedSlot].name}
                </h2>
                <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[9px] uppercase text-indigo-300">
                  ESTIMATED_RECONSTRUCTION
                </span>
              </div>
              <p className="mb-2 font-mono text-[10px] text-slate-400">
                {matchupData.playerDuels[selectedSlot].eventContext}
              </p>
              <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                <div className="rounded bg-slate-950 p-2">
                  <div className="text-[10px] text-slate-400">1v1 Dribble</div>
                  <div className="text-cyan-300">{fmtPct(matchupData.playerDuels[selectedSlot].attacking.oneVOneDribble)}</div>
                </div>
                <div className="rounded bg-slate-950 p-2">
                  <div className="text-[10px] text-slate-400">Aerial Duel</div>
                  <div className="text-cyan-300">{fmtPct(matchupData.playerDuels[selectedSlot].attacking.aerialDuel)}</div>
                </div>
                <div className="rounded bg-slate-950 p-2">
                  <div className="text-[10px] text-slate-400">Tackle Win</div>
                  <div className="text-emerald-300">{fmtPct(matchupData.playerDuels[selectedSlot].defensive.tackleSuccess)}</div>
                </div>
                <div className="rounded bg-slate-950 p-2">
                  <div className="text-[10px] text-slate-400">Recovery</div>
                  <div className="text-emerald-300">{fmtPct(matchupData.playerDuels[selectedSlot].defensive.recoverySuccess)}</div>
                </div>
                <div className="rounded bg-slate-950 p-2">
                  <div className="text-[10px] text-slate-400">Exposure</div>
                  <div className="text-rose-300">{fmtPct(matchupData.playerDuels[selectedSlot].defensive.exposureRisk)}</div>
                </div>
                <div className="rounded bg-slate-950 p-2">
                  <div className="text-[10px] text-slate-400">
                    {matchupData.playerDuels[selectedSlot].isGoalkeeper ? 'Save Prob' : 'Shots/90'}
                  </div>
                  <div className="text-amber-300">
                    {matchupData.playerDuels[selectedSlot].isGoalkeeper && matchupData.playerDuels[selectedSlot].goalkeeper.postShotSaveProb !== null
                      ? fmtPct(matchupData.playerDuels[selectedSlot].goalkeeper.postShotSaveProb)
                      : matchupData.playerDuels[selectedSlot].attacking.shotGenerationPer90.toFixed(2)}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Save & Compare Scenarios */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <h2 className="mb-2 text-sm font-semibold text-slate-100">Save &amp; Compare Scenarios</h2>
            <div className="flex gap-2">
              <input
                type="text"
                data-testid="scenario-label-input"
                value={saveLabel}
                onChange={(e) => setSaveLabel(e.target.value)}
                placeholder="Scenario label…"
                className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
              />
              <button
                type="button"
                data-testid="save-scenario-btn"
                onClick={() => void handleSaveScenario()}
                className="rounded border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 font-mono text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
              >
                Save XI
              </button>
            </div>
            {savedScenarios.length > 0 && (
              <div className="mt-2.5 space-y-1.5" data-testid="saved-scenarios-list">
                {savedScenarios.slice(0, 5).map((sc) => (
                  <div key={sc.id} className="flex items-center justify-between rounded bg-slate-950 px-2.5 py-1.5 font-mono text-[11px]">
                    <span className="truncate text-slate-200">{sc.label} ({sc.formation} {sc.venue})</span>
                    <span className="ml-2 shrink-0 text-cyan-300">W {fmtPct(sc.winProb)} · {sc.projectedXg.toFixed(2)}/{sc.projectedXga.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}

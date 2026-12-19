'use client'

import { useCallback, useEffect, useState } from 'react'

interface ValuationBand {
  valuationType: string
  lowGbp: number
  midGbp: number
  highGbp: number
  uncertaintySpreadPct: number
}

interface Candidate {
  playerId: string
  name: string
  club: string
  position: string
  age: number
  leagueCode: string
  rating: number
  uncertaintyHalfWidth: number
  insufficientEvidence: boolean
  reportedLabEstimateGbp: number
  valuationBand: ValuationBand
  supportingClipIds: string[]
}

interface ShadowRow {
  position: string
  currentDepth: number
  averageAge: number
  oldestAge: number
  successionUrgency: 'LOW' | 'MEDIUM' | 'HIGH'
  currentPlayers: Array<{ playerId: string; name: string; age: number }>
  topReplacement: Candidate | null
}

interface DirectorModelResponse {
  shadowSquad: ShadowRow[]
  candidates: Candidate[]
  acquisitionModel: {
    target: Candidate
    valuationType: string
    transferFeeGbp: number
    agentFeeGbp: number
    annualWagesGbp: number
    contractYears: number
    totalCommitmentGbp: number
    annualAmortizationGbp: number
    annualBookCostGbp: number
    withinTransferBudget: boolean
    withinWageCap: boolean
    withinBudget: boolean
    feeVsModelMidPct: number
  }
  disclaimer: string
}

interface CommitteeDecision {
  id: string
  playerId: string
  name: string
  position: string
  proposedFeeGbp: number
  annualBookCostGbp: number
  status: 'SHORTLISTED' | 'SCOUT_ASSIGNED' | 'COMMITTEE_APPROVED' | 'REJECTED'
  auditTrail: Array<{ at: string; actor: string; status: string; note: string }>
}

const fmtM = (gbp: number) => `£${(gbp / 1_000_000).toFixed(2)}M`

export function DirectorCommand() {
  const [targetPlayerId, setTargetPlayerId] = useState('sr-sc-cb-1')
  const [feeM, setFeeM] = useState(4.2)
  const [weeklyWageK, setWeeklyWageK] = useState(28)
  const [contractYears, setContractYears] = useState(4)
  const [agentFeePct, setAgentFeePct] = useState(8)
  const [budgetM, setBudgetM] = useState(8.0)
  const [wageCapM, setWageCapM] = useState(2.2)

  const [model, setModel] = useState<DirectorModelResponse | null>(null)
  const [modelErr, setModelErr] = useState<string | null>(null)
  const [decisions, setDecisions] = useState<CommitteeDecision[]>([])
  const [note, setNote] = useState('Fits high-line progression profile.')

  const runModel = useCallback(async () => {
    setModelErr(null)
    try {
      const res = await fetch('/api/v1/director/model', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          targetPlayerId,
          proposedFeeGbp: feeM * 1_000_000,
          weeklyWageGbp: weeklyWageK * 1_000,
          contractYears,
          agentFeePct,
          transferBudgetGbp: budgetM * 1_000_000,
          annualWageCapGbp: wageCapM * 1_000_000,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setModelErr(`${res.status}: ${data.error ?? 'MODEL_FAILED'}`)
        return
      }
      setModel(data as DirectorModelResponse)
    } catch (err) {
      setModelErr(err instanceof Error ? err.message : 'Network error')
    }
  }, [targetPlayerId, feeM, weeklyWageK, contractYears, agentFeePct, budgetM, wageCapM])

  useEffect(() => {
    void runModel()
  }, [runModel])

  useEffect(() => {
    fetch('/api/v1/director/decisions')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.decisions)) setDecisions(d.decisions as CommitteeDecision[])
      })
      .catch(() => {})
  }, [])

  const handleAddDecision = async () => {
    if (!model) return
    const t = model.acquisitionModel.target
    const res = await fetch('/api/v1/director/decisions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        playerId: t.playerId,
        name: t.name,
        position: t.position,
        proposedFeeGbp: model.acquisitionModel.transferFeeGbp,
        annualBookCostGbp: model.acquisitionModel.annualBookCostGbp,
        note: note.trim() || 'Shortlisted via Director Command Centre.',
        evidenceClipIds: t.supportingClipIds,
      }),
    })
    const data = await res.json()
    if (res.ok && Array.isArray(data.decisions)) setDecisions(data.decisions as CommitteeDecision[])
  }

  const handleTransition = async (id: string, status: CommitteeDecision['status']) => {
    const res = await fetch('/api/v1/director/decisions', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, status, actor: 'director-committee-lab' }),
    })
    const data = await res.json()
    if (res.ok && Array.isArray(data.decisions)) setDecisions(data.decisions as CommitteeDecision[])
  }

  const acq = model?.acquisitionModel

  return (
    <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6">
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
        <strong>SYNTHETIC LAB FIXTURE · MODELLED VALUATION &amp; SUCCESSION:</strong> All valuation bands are strictly{' '}
        <code className="font-mono">MODEL_DERIVED_ESTIMATE_NOT_OBSERVED_MARKET_FACT</code> — never real transfer-market fees
        or observed club accounting records.
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: 8-Role Shadow Squad Matrix */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Shadow Squad Succession Matrix (8 Roles)</h2>
            <span className="font-mono text-[10px] text-slate-400">19-player lab squad</span>
          </div>
          <div className="overflow-x-auto" data-testid="shadow-squad-table">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-800 font-mono text-[10px] uppercase text-slate-400">
                  <th className="py-1.5 text-left">Role</th>
                  <th className="py-1.5 text-center">Depth</th>
                  <th className="py-1.5 text-center">Avg Age</th>
                  <th className="py-1.5 text-center">Urgency</th>
                  <th className="py-1.5 text-left">Top Replacement</th>
                </tr>
              </thead>
              <tbody>
                {model?.shadowSquad.map((row) => (
                  <tr key={row.position} className="border-b border-slate-800/60">
                    <td className="py-2 font-mono font-semibold text-cyan-300">{row.position}</td>
                    <td className="py-2 text-center font-mono text-slate-200">{row.currentDepth}</td>
                    <td className="py-2 text-center font-mono text-slate-300">{row.averageAge}</td>
                    <td className="py-2 text-center">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                          row.successionUrgency === 'HIGH'
                            ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40'
                            : row.successionUrgency === 'MEDIUM'
                              ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                              : 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                        }`}
                      >
                        {row.successionUrgency}
                      </span>
                    </td>
                    <td className="py-2">
                      {row.topReplacement ? (
                        <button
                          type="button"
                          onClick={() => setTargetPlayerId(row.topReplacement!.playerId)}
                          className="text-left text-slate-200 hover:text-cyan-300"
                        >
                          <div className="font-medium">{row.topReplacement.name}</div>
                          <div className="font-mono text-[10px] text-slate-400">
                            {row.topReplacement.leagueCode} · {row.topReplacement.rating.toFixed(1)} ±{row.topReplacement.uncertaintyHalfWidth}
                          </div>
                        </button>
                      ) : (
                        <span className="text-slate-500">None</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right: Financial Acquisition Modeller + Committee Audit */}
        <section className="space-y-4 lg:col-span-6">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Acquisition Cost &amp; Valuation Uncertainty</h2>
              {acq && (
                <span
                  data-testid="budget-badge"
                  className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                    acq.withinBudget
                      ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                      : 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40'
                  }`}
                >
                  {acq.withinBudget ? 'WITHIN BUDGET' : 'OVER BUDGET'}
                </span>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs sm:col-span-2">
                <span className="font-mono uppercase text-slate-400">Target Candidate</span>
                <select
                  aria-label="Target candidate"
                  value={targetPlayerId}
                  onChange={(e) => setTargetPlayerId(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                >
                  {model?.candidates.map((c) => (
                    <option key={c.playerId} value={c.playerId}>
                      {c.name} ({c.position}, {c.leagueCode}, Age {c.age})
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-[11px]">
                <span className="flex justify-between font-mono text-slate-400"><span>Transfer Fee</span><span>£{feeM.toFixed(1)}M</span></span>
                <input type="range" min={0.5} max={15} step={0.1} value={feeM} onChange={(e) => setFeeM(Number(e.target.value))} className="w-full accent-cyan-400" />
              </label>
              <label className="space-y-1 text-[11px]">
                <span className="flex justify-between font-mono text-slate-400"><span>Weekly Wage</span><span>£{weeklyWageK}k</span></span>
                <input type="range" min={5} max={100} step={1} value={weeklyWageK} onChange={(e) => setWeeklyWageK(Number(e.target.value))} className="w-full accent-cyan-400" />
              </label>
              <label className="space-y-1 text-[11px]">
                <span className="flex justify-between font-mono text-slate-400"><span>Contract Years</span><span>{contractYears}y</span></span>
                <input type="range" min={2} max={5} step={1} value={contractYears} onChange={(e) => setContractYears(Number(e.target.value))} className="w-full accent-emerald-400" />
              </label>
              <label className="space-y-1 text-[11px]">
                <span className="flex justify-between font-mono text-slate-400"><span>Agent Fee</span><span>{agentFeePct}%</span></span>
                <input type="range" min={0} max={15} step={1} value={agentFeePct} onChange={(e) => setAgentFeePct(Number(e.target.value))} className="w-full accent-amber-400" />
              </label>
              <label className="space-y-1 text-[11px]">
                <span className="flex justify-between font-mono text-slate-400"><span>Transfer Budget</span><span>£{budgetM.toFixed(1)}M</span></span>
                <input type="range" min={2} max={25} step={0.5} value={budgetM} onChange={(e) => setBudgetM(Number(e.target.value))} className="w-full accent-indigo-400" />
              </label>
              <label className="space-y-1 text-[11px]">
                <span className="flex justify-between font-mono text-slate-400"><span>Annual Wage Cap</span><span>£{wageCapM.toFixed(1)}M</span></span>
                <input type="range" min={0.8} max={6} step={0.1} value={wageCapM} onChange={(e) => setWageCapM(Number(e.target.value))} className="w-full accent-indigo-400" />
              </label>
            </div>

            {modelErr && <div className="mt-3 rounded border border-rose-500/50 bg-rose-500/10 p-2 text-xs text-rose-200">{modelErr}</div>}

            {acq && (
              <div className="mt-4 space-y-3" data-testid="acquisition-model">
                <div className="rounded-lg border border-cyan-500/30 bg-slate-950 p-3">
                  <div className="mb-1 flex justify-between font-mono text-[10px] uppercase text-slate-400">
                    <span>Model-Derived Valuation Band</span>
                    <span className="text-amber-300">±{acq.target.valuationBand.uncertaintySpreadPct}%</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center font-mono text-xs">
                    <div>
                      <div className="text-[10px] text-slate-500">Low</div>
                      <div className="text-slate-200">{fmtM(acq.target.valuationBand.lowGbp)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-cyan-400">Mid Estimate</div>
                      <div className="font-bold text-cyan-300">{fmtM(acq.target.valuationBand.midGbp)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">High</div>
                      <div className="text-slate-200">{fmtM(acq.target.valuationBand.highGbp)}</div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center font-mono text-xs">
                  <div className="rounded border border-slate-800 bg-slate-950 p-2">
                    <div className="text-[10px] text-slate-400">Total Commit</div>
                    <div className="font-semibold text-slate-100">{fmtM(acq.totalCommitmentGbp)}</div>
                  </div>
                  <div className="rounded border border-slate-800 bg-slate-950 p-2">
                    <div className="text-[10px] text-slate-400">Amortization/yr</div>
                    <div className="font-semibold text-cyan-300">{fmtM(acq.annualAmortizationGbp)}</div>
                  </div>
                  <div className="rounded border border-slate-800 bg-slate-950 p-2">
                    <div className="text-[10px] text-slate-400">Book Cost/yr</div>
                    <div className="font-semibold text-emerald-300">{fmtM(acq.annualBookCostGbp)}</div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Recruitment Committee Queue */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <h2 className="mb-2 text-sm font-semibold text-slate-100">Recruitment Committee Queue &amp; Audit Log</h2>
            <div className="flex gap-2">
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Committee rationale note…"
                className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
              />
              <button
                type="button"
                data-testid="add-committee-btn"
                onClick={() => void handleAddDecision()}
                className="rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
              >
                Add to Queue
              </button>
            </div>
            <div className="mt-3 space-y-2" data-testid="committee-list">
              {decisions.length === 0 && <p className="text-xs text-slate-500">No targets queued yet.</p>}
              {decisions.slice(0, 5).map((d) => (
                <div key={d.id} className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-slate-100">{d.name}</span>
                      <span className="ml-2 font-mono text-[10px] text-slate-400">
                        {d.position} · Fee {fmtM(d.proposedFeeGbp)} · Book {fmtM(d.annualBookCostGbp)}/yr
                      </span>
                    </div>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">{d.status}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => void handleTransition(d.id, 'SCOUT_ASSIGNED')} className="rounded border border-slate-700 px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:border-cyan-400">
                      Assign Scout
                    </button>
                    <button type="button" data-testid={`approve-${d.id}`} onClick={() => void handleTransition(d.id, 'COMMITTEE_APPROVED')} className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                      Approve
                    </button>
                    <button type="button" onClick={() => void handleTransition(d.id, 'REJECTED')} className="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 font-mono text-[10px] text-rose-300">
                      Reject
                    </button>
                    <span className="ml-auto font-mono text-[10px] text-slate-500">audit entries: {d.auditTrail.length}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}


import { NextResponse } from 'next/server'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const scenarioSchema = z.object({
  scenarioId: z.string().min(1),
  revision: z.number().int().min(1),
  latestAppliedRevision: z.number().int().min(0).default(0),
  stage: z.enum(['provisional', 'refined']).default('provisional'),
  venue: z.enum(['home', 'away', 'neutral']),
  mode: z.enum(['pre_match', 'in_play']).default('pre_match'),
  minuteRemaining: z.number().min(0).max(90).default(90),
  scoreDiff: z.number().int().min(-15).max(15).default(0),
  activePlayersCount: z.number().int().min(7).max(11).default(11),
  opponentStrength: z.number().min(20).max(100).default(70),
  lineupIndices: z.object({
    attack: z.number().min(0).max(100),
    defense: z.number().min(0).max(100),
    midfield: z.number().min(0).max(100),
    pressing: z.number().min(0).max(100),
    goalkeeping: z.number().min(0).max(100).default(70),
    matchupEdge: z.number().min(0).max(100).default(50),
    chemistry: z.number().min(0).max(100).default(75),
  }),
  baseline: z.object({
    winProb: z.number().min(0).max(1),
    drawProb: z.number().min(0).max(1),
    lossProb: z.number().min(0).max(1),
    projectedXg: z.number().min(0),
    projectedXga: z.number().min(0),
  }).optional(),
})

function factorial(n: number): number {
  let r = 1
  for (let i = 2; i <= n; i += 1) r *= i
  return r
}

function dixonColesTau(h: number, a: number, lamH: number, lamA: number, rho: number): number {
  if (h === 0 && a === 0) return 1 - lamH * lamA * rho
  if (h === 0 && a === 1) return 1 + lamH * rho
  if (h === 1 && a === 0) return 1 + lamA * rho
  if (h === 1 && a === 1) return 1 - rho
  return 1
}

function poisson1x2(lamH: number, lamA: number, scoreDiff: number, useDixonColes: boolean) {
  const rho = useDixonColes ? -0.04 : 0
  let pH = 0
  let pD = 0
  let pA = 0
  for (let h = 0; h <= 8; h += 1) {
    const ph = Math.exp(-lamH) * Math.pow(lamH, h) / factorial(h)
    for (let a = 0; a <= 8; a += 1) {
      const pa = Math.exp(-lamA) * Math.pow(lamA, a) / factorial(a)
      const w = Math.max(0, ph * pa * (rho !== 0 ? dixonColesTau(h, a, lamH, lamA, rho) : 1))
      const diff = scoreDiff + h - a
      if (diff > 0) pH += w
      else if (diff === 0) pD += w
      else pA += w
    }
  }
  const tot = pH + pD + pA
  const winProb = Number((pH / tot).toFixed(6))
  const lossProb = Number((pA / tot).toFixed(6))
  const drawProb = Number(Math.max(0, 1 - winProb - lossProb).toFixed(6))
  return { winProb, drawProb, lossProb }
}

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const parsed = scenarioSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_SCENARIO', issues: parsed.error.issues }, { status: 400 })
  }
  const s = parsed.data

  // Stale asynchronous overwrite guard: fail closed with 409.
  if (s.revision < s.latestAppliedRevision) {
    return NextResponse.json({
      accepted: false,
      reason: 'STALE_SCENARIO_REVISION',
      revision: s.revision,
      latestAppliedRevision: s.latestAppliedRevision,
    }, { status: 409 })
  }

  const venueMult = s.venue === 'home' ? 1.12 : s.venue === 'away' ? 0.90 : 1.00
  const missing = 11 - s.activePlayersCount
  const timeScale = s.mode === 'pre_match' ? 1.0 : Math.max(0.01, s.minuteRemaining / 90.0)
  const shots = Math.max(3.0, 9.0 + (s.lineupIndices.attack - 70) * 0.14 + (s.lineupIndices.midfield - 70) * 0.08 + (s.lineupIndices.pressing - 70) * 0.06)
  const shotQ = Math.max(0.04, Math.min(0.28, 0.105 + (s.lineupIndices.matchupEdge - 50) * 0.0012 + (s.lineupIndices.chemistry - 70) * 0.0006))
  const oppFactor = Math.exp((70 - s.opponentStrength) / 85)
  const projectedXg = Number(Math.max(0.05, shots * shotQ * venueMult * (1 - 0.11 * missing) * oppFactor * timeScale).toFixed(3))

  const defRes = (s.lineupIndices.defense - 70) * 0.012 + (s.lineupIndices.goalkeeping - 70) * 0.008 + (s.lineupIndices.midfield - 70) * 0.005
  const projectedXga = Number(Math.max(0.05, (1.25 * Math.exp((s.opponentStrength - 70) / 55 - defRes) / Math.max(0.75, venueMult)) * (1 + 0.18 * missing) * timeScale).toFixed(3))

  const probs = poisson1x2(projectedXg, projectedXga, s.mode === 'in_play' ? s.scoreDiff : 0, s.mode === 'pre_match' || s.scoreDiff === 0)
  const baselineDiff = s.baseline ? {
    deltaWinPp: Number(((probs.winProb - s.baseline.winProb) * 100).toFixed(2)),
    deltaDrawPp: Number(((probs.drawProb - s.baseline.drawProb) * 100).toFixed(2)),
    deltaLossPp: Number(((probs.lossProb - s.baseline.lossProb) * 100).toFixed(2)),
    deltaXg: Number((projectedXg - s.baseline.projectedXg).toFixed(3)),
    deltaXga: Number((projectedXga - s.baseline.projectedXga).toFixed(3)),
  } : null

  return NextResponse.json({
    accepted: true,
    scenarioId: s.scenarioId,
    revision: s.revision,
    requestedStage: s.stage,
    stage: 'provisional',
    stageNote: s.stage === 'refined' ? 'Analytical provisional returned synchronously; dispatch Python Monte Carlo worker for refined CI95.' : undefined,
    revisionAuthority: 'caller-supplied-stateless-contract',
    mode: s.mode,
    venue: s.venue,
    visualizationMode: 'TACTICAL_SIMULATION',
    modelVersion: 'standread-tacticalmind-dynamic-v1',
    ...probs,
    cleanSheetProb: Number(Math.exp(-projectedXga).toFixed(4)),
    projectedXg,
    projectedXga,
    baselineDiff,
    counterfactualNotice: 'Model-based counterfactual estimate — NOT a guarantee or causal historical proof.',
  })
}


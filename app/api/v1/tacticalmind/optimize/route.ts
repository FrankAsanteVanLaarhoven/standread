import { NextResponse } from 'next/server'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const STRATEGIES = [
  'best_overall', 'opposition_specific', 'high_pressing', 'counterattacking',
  'possession', 'defensive', 'physical', 'rotation', 'youth_development', 'second_leg',
] as const

const optimizeSchema = z.object({
  formation: z.enum(['4-3-3', '4-2-3-1', '3-5-2', '4-4-2']),
  strategy: z.enum(STRATEGIES),
  topK: z.number().int().min(1).max(5).default(3),
  squad: z.array(z.object({
    playerId: z.string().min(1),
    available: z.boolean(),
    eligible: z.boolean(),
    positions: z.array(z.enum(['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'WINGER', 'STRIKER'])).min(1),
  })).min(11),
})

export async function GET() {
  return NextResponse.json({
    engine: 'STANDREAD TacticalMind',
    objective: 'J = w1*T + w2*M + w3*C + w4*F - w5*R',
    solver: 'scipy-highs-milp',
    visualizationModes: ['ORIGINAL_FOOTAGE', 'OBSERVED_RECONSTRUCTION', 'ESTIMATED_RECONSTRUCTION', 'TACTICAL_SIMULATION'],
    strategies: STRATEGIES,
    formations: ['4-3-3', '4-2-3-1', '3-5-2', '4-4-2'],
    m22NativeParityGate: 'UNRESOLVED',
  })
}

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }
  const parsed = optimizeSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_OPTIMIZE_REQUEST', issues: parsed.error.issues }, { status: 400 })
  }
  const eligibleCount = parsed.data.squad.filter((p) => p.available && p.eligible).length
  if (eligibleCount < 11) {
    return NextResponse.json({ error: 'INFEASIBLE_AVAILABLE_SQUAD', eligibleCount, required: 11 }, { status: 422 })
  }
  return NextResponse.json({
    status: 'CONTRACT_ACCEPTED_DISPATCH_TO_PYTHON_MILP',
    visualizationMode: 'TACTICAL_SIMULATION',
    formation: parsed.data.formation,
    strategy: parsed.data.strategy,
    eligibleCount,
    counterfactualNotice: 'Counterfactual simulation — NOT a guaranteed match outcome.',
  })
}


import { NextResponse } from 'next/server'
import { M13_RULES, M21_RULES, SIMULATION_RULES, STATE_PRECISION, TICK_HZ } from '@/lib/league/simulation'

export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({
    proto: 'standread.simproto/1',
    wsEndpoint: process.env.SIM_HOST_WS_URL ?? 'ws://127.0.0.1:8787/sim',
    tickHz: TICK_HZ,
    statePrecision: STATE_PRECISION,
    authority: 'standread-deterministic-simulation',
    unrealClient: { version: '5.8.3', changelist: 58210709, mode: 'presentation-only' },
    supportedRulesVersions: [SIMULATION_RULES, M13_RULES, M21_RULES],
    m22NativeParityGate: 'UNRESOLVED',
  })
}


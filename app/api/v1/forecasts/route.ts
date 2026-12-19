import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const fixtureId = url.searchParams.get('fixtureId')
  return NextResponse.json({
    provenance: 'MODELLED',
    fixtureId,
    modelsAvailable: ['elo-baseline', 'poisson-1x2', 'dixon-coles-1x2'],
    metricsReported: ['brier_score', 'log_loss', 'ranked_probability_score', 'calibration'],
    forecasts: [],
    note: 'No live commercial historical dataset configured. Predictions are never presented as guaranteed outcomes.',
  })
}


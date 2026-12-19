import { NextResponse } from 'next/server'
import { createProviderRegistry } from '@/packages/provider-sdk'

export const dynamic = 'force-dynamic'

export async function GET() {
  const providers = await Promise.all(
    createProviderRegistry().map(async (p) => ({ id: p.id, tier: p.tier, ...(await p.healthCheck()) })),
  )
  return NextResponse.json({
    platform: 'Standread Next',
    version: '1.0.0',
    provenance: 'DERIVED',
    surfaces: ['web', 'ios-swiftui', 'android-compose', 'unreal-5.8.3'],
    navigation: [
      'home', 'matches', 'match-centre', 'intelligence', 'players',
      'watch', 'community', 'play', 'competitions', 'notifications',
      'profile', 'membership', 'settings',
    ],
    providers,
    links: {
      fixtures: '/api/fixtures',
      forecasts: '/api/v1/forecasts',
      streams: '/api/v1/media/streams',
      rooms: '/api/v1/rooms',
      simSession: '/api/v1/sim/session',
      entitlements: '/api/v1/entitlements',
    },
  })
}


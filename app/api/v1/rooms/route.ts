import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({
    syncTargetP95Ms: 500,
    wsEndpoint: process.env.WATCH_PARTY_WS_URL ?? 'ws://127.0.0.1:8788/watch-party',
    moderationEnabled: true,
    rooms: [
      { roomId: 'room-tactical-1', title: 'Standread Tactical Desk', mode: 'virtual-pitch-and-chat', visibility: 'public' },
    ],
  })
}


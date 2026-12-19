import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({
    channels: ['apns', 'fcm', 'web-push'],
    categories: ['goals', 'kickoff', 'room-invitations', 'forecasts', 'system-security'],
    notifications: [],
  })
}


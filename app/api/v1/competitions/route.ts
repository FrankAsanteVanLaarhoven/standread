import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({
    pillar: 'Standread Arena',
    provenance: 'DERIVED',
    status: 'planned-g9-authoritative-multiplayer',
    competitions: [],
  })
}


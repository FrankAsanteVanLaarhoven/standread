import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({
    module: 'STANDREAD Scout / Director',
    provenance: 'DERIVED',
    passportCategories: 14,
    positionsSupported: ['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'WINGER', 'STRIKER'],
    formulaVersion: 'standread-pos-eval-v1',
    medicalDomainIncluded: false,
    shortlist: [],
    note: 'No licensed commercial scouting feed configured. Zero fabricated player evaluations returned.',
  })
}


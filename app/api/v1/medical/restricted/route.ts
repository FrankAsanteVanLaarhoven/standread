import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

/**
 * Separate, restricted clinical medical domain endpoint.
 * Always fails closed (403) unless an explicit lawful basis AND restricted club-medical-officer role are verified.
 */
export async function GET(request: Request) {
  const lawfulBasis = request.headers.get('x-standread-lawful-basis')
  const role = request.headers.get('x-standread-role')
  if (lawfulBasis !== 'explicit-consent' && lawfulBasis !== 'club-medical-duty') {
    return NextResponse.json({ allowed: false, reason: 'MEDICAL_LAWFUL_BASIS_REQUIRED' }, { status: 403 })
  }
  if (role !== 'club-medical-officer') {
    return NextResponse.json({ allowed: false, reason: 'MEDICAL_ROLE_RESTRICTED' }, { status: 403 })
  }
  return NextResponse.json({
    allowed: false,
    reason: 'RESTRICTED_MEDICAL_STORE_NOT_PROVISIONED',
    notice: 'Clinical medical records require separate encrypted storage and full audit-session verification.',
  }, { status: 403 })
}


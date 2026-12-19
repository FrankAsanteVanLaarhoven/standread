import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({
    tier: 'free',
    selfServiceUpgradeAllowed: false,
    billingEnabled: false,
    gateStatus: 'FROZEN_PENDING_G10_G11_APPROVAL',
  })
}

export async function POST() {
  return NextResponse.json(
    {
      error: 'BILLING_DISABLED',
      message: 'Payment processing, StoreKit 2, and Play Billing remain disabled until separate G10/G11 security and compliance gates are approved.',
    },
    { status: 501 },
  )
}


import { NextResponse } from "next/server"
import { providerStatuses, forceSynthetic } from "@/lib/server/config"

/**
 * System status. Reports which upstream providers are live vs. synthetic so
 * the UI can render an honest "data provenance" panel. Never leaks secret
 * values — only presence booleans.
 */
export async function GET() {
  const providers = providerStatuses()
  const anyLive = providers.some((p) => p.live) && !forceSynthetic()
  const res = NextResponse.json({
    data: {
      mode: forceSynthetic() ? "SYNTHETIC_FORCED" : anyLive ? "MIXED_OR_LIVE" : "SYNTHETIC_DEMO",
      providers,
    },
    meta: { asOf: new Date().toISOString(), source: "config" },
  })
  res.headers.set("Cache-Control", "no-store")
  return res
}

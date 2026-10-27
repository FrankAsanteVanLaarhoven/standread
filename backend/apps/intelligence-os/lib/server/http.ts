import "server-only"

import { NextResponse } from "next/server"
import type { Envelope } from "@/lib/contracts"

/**
 * Standardised JSON responder. Adds cache headers appropriate for the
 * volatility of the domain and echoes the data-state into a response header
 * so infra/observability can see provenance without parsing the body.
 */
export function json<T>(env: Envelope<T>, maxAge = 5): NextResponse {
  const res = NextResponse.json(env, { status: 200 })
  res.headers.set("Cache-Control", `public, s-maxage=${maxAge}, stale-while-revalidate=${maxAge * 4}`)
  res.headers.set("X-Data-State", env.meta.dataState)
  res.headers.set("X-Data-Source", env.meta.source)
  return res
}

export function badRequest(message: string): NextResponse {
  return NextResponse.json({ error: message }, { status: 400 })
}

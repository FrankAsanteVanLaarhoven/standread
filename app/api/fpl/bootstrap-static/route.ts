import { NextResponse } from "next/server"

/** Public Fantasy Premier League list. Photos stay on the league CDN. No other upstream. */
export async function GET() {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    const upstream = await fetch("https://fantasy.premierleague.com/api/bootstrap-static/", {
      signal: controller.signal,
      headers: { accept: "application/json", "user-agent": "Standread/1.0" },
    })
    const body = await upstream.arrayBuffer()
    return new NextResponse(body, {
      status: upstream.status,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "public, max-age=120",
        "x-content-type-options": "nosniff",
      },
    })
  } catch {
    return new NextResponse("The Premier League feed did not answer.", {
      status: 502,
      headers: { "content-type": "text/plain; charset=utf-8" },
    })
  } finally {
    clearTimeout(timer)
  }
}

import { NextResponse } from "next/server"

/** Public fixture list only. An event filter must be a short number. */
export async function GET(request: Request) {
  const event = new URL(request.url).searchParams.get("event")
  if (event != null && event !== "" && !/^\d{1,3}$/.test(event)) {
    return new NextResponse("Bad event", { status: 400, headers: { "content-type": "text/plain; charset=utf-8" } })
  }
  const upstreamUrl = event
    ? `https://fantasy.premierleague.com/api/fixtures/?event=${event}`
    : "https://fantasy.premierleague.com/api/fixtures/"
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    const upstream = await fetch(upstreamUrl, {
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

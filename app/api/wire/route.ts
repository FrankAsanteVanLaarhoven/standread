import { json } from "@/lib/server/http"
import { loadFactWire } from "@/lib/server/wire/fact-wire"

/** Fact-file correspondents. Posts come from X when the server token is set. */
export async function GET() {
  const data = await loadFactWire()
  const age = Date.now() - Date.parse(data.fetchedAt)
  const dataState = data.posts.length === 0 ? "UNAVAILABLE" : age > 90_000 ? "STALE_REAL_DATA" : "REAL_DATA"
  return json(
    {
      data,
      meta: {
        dataState,
        asOf: data.fetchedAt,
        source: data.connections.x === "connected" ? "live:x-fact-file" : "fact-file",
        notes: data.note,
      },
    },
    15,
  )
}

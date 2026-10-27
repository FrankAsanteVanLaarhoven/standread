import { json, badRequest } from "@/lib/server/http"
import { EMPTY_CONTEXT } from "@/lib/server/providers/lineup-read"
import { getRealityReading } from "@/lib/server/providers/thesportsdb"

const DEMO = {
  events: [],
  stats: [],
  players: [],
  context: EMPTY_CONTEXT,
  note: "This match is a demonstration. There is no published lineup, no pitch coordinate, and no count to export.",
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!id) return badRequest("fixture id required")
  if (!id.startsWith("tsdb-")) {
    return json(
      {
        data: DEMO,
        meta: { dataState: "SYNTHETIC_DEMO", asOf: new Date().toISOString(), source: "demonstration" },
      },
      15,
    )
  }
  try {
    const data = await getRealityReading(id.slice("tsdb-".length))
    return json(
      {
        data,
        meta: { dataState: "REAL_DATA", asOf: new Date().toISOString(), source: "live:reading" },
      },
      15,
    )
  } catch {
    return json(
      {
        data: {
          ...DEMO,
          note: "The lineup did not answer. The score on the match is unchanged. This feed does not send a pitch coordinate.",
        },
        meta: { dataState: "UNAVAILABLE", asOf: new Date().toISOString(), source: "unavailable:reading" },
      },
      15,
    )
  }
}

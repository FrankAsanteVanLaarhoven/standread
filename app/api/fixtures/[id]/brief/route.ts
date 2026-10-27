import { json, badRequest } from "@/lib/server/http"
import { getPublishedBrief } from "@/lib/server/providers/thesportsdb"

const DEMO = {
  events: [],
  stats: [],
  note: "This node is a demonstration. The score and the minute are not a live match. There is no published player, no event list, and no movement.",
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
    const data = await getPublishedBrief(id.slice("tsdb-".length))
    return json(
      {
        data,
        meta: { dataState: "REAL_DATA", asOf: new Date().toISOString(), source: "live:timeline" },
      },
      15,
    )
  } catch {
    return json(
      {
        data: {
          events: [],
          stats: [],
          note: "The timeline did not answer. The score on the node is unchanged. This feed does not send where a player ran, or a ball path.",
        },
        meta: { dataState: "UNAVAILABLE", asOf: new Date().toISOString(), source: "unavailable:timeline" },
      },
      15,
    )
  }
}

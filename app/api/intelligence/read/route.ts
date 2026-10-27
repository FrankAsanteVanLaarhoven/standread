import { readingPacket, requestModelReading, resolveModel } from "@/lib/intelligence/openrouter"
import { getSessionInfo } from "@/lib/session"
import { can } from "@/lib/tiers"

/** One model reading of the hypothesis packet. No key is written into the response. */
export async function POST(req: Request) {
  const session = await getSessionInfo()
  if (session.unavailable) {
    return Response.json({ error: "The session could not be read. Try again." }, { status: 503 })
  }
  if (!session.authed) {
    return Response.json({ error: "Sign in to use the model link." }, { status: 401 })
  }
  if (!can(session.tier, "intel.generate")) {
    return Response.json({ error: "The model link is on the Professional seat." }, { status: 403 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: "The reading packet was not valid JSON." }, { status: 400 })
  }
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {}
  const packet = readingPacket({
    lens: record.lens,
    hypothesis: record.hypothesis,
    context: record.context as Parameters<typeof readingPacket>[0]["context"],
  })
  if (!packet) {
    return Response.json({ error: "The reading needs both club names from the board." }, { status: 400 })
  }

  const key = process.env.OPENROUTER_API_KEY?.trim() ?? ""
  const model = resolveModel(typeof record.model === "string" ? record.model : undefined, process.env.OPENROUTER_MODEL)
  if (!key) {
    return Response.json({
      state: "UNAVAILABLE",
      model: null,
      text: "Add OPENROUTER_API_KEY to .env.local and restart the server. This brief stays the reasoning scaffold.",
    })
  }

  const siteUrl = process.env.OPENROUTER_SITE_URL?.trim() || process.env.BETTER_AUTH_URL?.trim() || "http://127.0.0.1:3210"
  const reading = await requestModelReading({ apiKey: key, model, packet, siteUrl })
  if (!reading.ok) {
    return Response.json({ state: "UNAVAILABLE", model, text: reading.note })
  }
  return Response.json({ state: "MODEL_READING", model: reading.model, text: reading.text })
}

import { defaultModel, modelChoices } from "@/lib/intelligence/openrouter"
import { getSessionInfo } from "@/lib/session"
import { can } from "@/lib/tiers"

/** Whether the server has an OpenRouter key. The key itself is not returned. */
export async function GET() {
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
  const envModel = process.env.OPENROUTER_MODEL
  const configured = Boolean(process.env.OPENROUTER_API_KEY?.trim())
  return Response.json({
    configured,
    model: defaultModel(envModel),
    models: modelChoices(envModel),
    note: configured
      ? "OpenRouter is linked. A reading uses only the packet on this board."
      : "Add OPENROUTER_API_KEY to .env.local and restart the server.",
  })
}

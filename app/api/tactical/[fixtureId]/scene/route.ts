import { repository } from "@/lib/server/repository"
import { json, badRequest } from "@/lib/server/http"

export async function GET(_req: Request, { params }: { params: Promise<{ fixtureId: string }> }) {
  const { fixtureId } = await params
  if (!fixtureId) return badRequest("fixtureId required")
  const env = await repository.scene(fixtureId)
  // Tracking is realtime; do not cache the positional frame.
  return json(env, 0)
}

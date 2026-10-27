import { repository } from "@/lib/server/repository"
import { json, badRequest } from "@/lib/server/http"

// The in-app live "watch" window payload: real scoreboard + score-derived
// pulse, plus honestly-labelled model estimates for the pundit panels.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!id) return badRequest("fixture id required")
  const env = await repository.matchTheatre(id)
  return json(env, 8)
}

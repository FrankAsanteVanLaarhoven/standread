import { repository } from "@/lib/server/repository"
import { json } from "@/lib/server/http"

// Registry search across clubs & people (TheSportsDB, live by default).
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q") ?? undefined
  const env = await repository.registry(q)
  return json(env, 120)
}

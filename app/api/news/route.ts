import { repository } from "@/lib/server/repository"
import { json } from "@/lib/server/http"

// Real football headlines from open RSS feeds. Optional ?q= filters by team
// or competition; empty query returns the general wire.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q") ?? undefined
  const env = await repository.news(q)
  return json(env, 60)
}

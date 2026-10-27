import { repository } from "@/lib/server/repository"
import { json } from "@/lib/server/http"

// Decision Engine feed. Volatile.
export async function GET() {
  const env = await repository.decisions()
  return json(env, 5)
}

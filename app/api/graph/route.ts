import { repository } from "@/lib/server/repository"
import { json } from "@/lib/server/http"

// Ecosystem graph for God View. Relationships change slowly → 60s cache.
export async function GET() {
  const env = await repository.graph()
  return json(env, 60)
}

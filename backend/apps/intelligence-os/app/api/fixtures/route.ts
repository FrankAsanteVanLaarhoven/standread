import { repository } from "@/lib/server/repository"
import { json } from "@/lib/server/http"

// Live fixture list. Volatile → short cache with SWR.
export async function GET() {
  const env = await repository.fixtures()
  return json(env, 10)
}

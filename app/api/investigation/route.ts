import { repository } from "@/lib/server/repository"
import { json } from "@/lib/server/http"

export async function GET() {
  const env = await repository.investigation()
  return json(env, 15)
}

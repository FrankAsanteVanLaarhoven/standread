import { repository } from "@/lib/server/repository"
import { json, badRequest } from "@/lib/server/http"

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!id) return badRequest("fixture id required")
  const env = await repository.fixture(id)
  return json(env, 10)
}

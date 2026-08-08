import { EntityKind } from "@/lib/contracts"
import { repository } from "@/lib/server/repository"
import { badRequest, json } from "@/lib/server/http"

// Entity relationship graph focused on one club or person. Every edge carries
// its own provenance so the inspector can answer "why does this exist?".
export async function GET(_req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params
  const parsed = EntityKind.safeParse(kind)
  if (!parsed.success) return badRequest(`Unknown entity kind: ${kind}`)
  const env = await repository.entityGraph(parsed.data, id)
  return json(env, 300)
}

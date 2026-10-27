import { EntityKind } from "@/lib/contracts"
import { repository } from "@/lib/server/repository"
import { badRequest, json } from "@/lib/server/http"

// Real club/person dossier. Kind is validated against the EntityKind enum;
// identity/roster/bio are real, private commercial/legal facets are labelled.
export async function GET(_req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params
  const parsed = EntityKind.safeParse(kind)
  if (!parsed.success) return badRequest(`Unknown entity kind: ${kind}`)
  const env = await repository.entity(parsed.data, id)
  return json(env, 300)
}

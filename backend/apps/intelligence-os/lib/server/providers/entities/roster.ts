/**
 * RosterProvider — the club's squad, split into on-pitch players and backroom
 * staff (managers/coaches/physios/scouts). REAL, from the squad record.
 */
import type { EntityRef } from "@/lib/contracts"
import { type FacetContext, type FacetResult, type RawPlayer, realLineage, roleToKind, STAFF_KINDS } from "./context"

export function personRef(p: RawPlayer): EntityRef {
  return {
    kind: roleToKind(p.strPosition ?? ""),
    id: p.idPlayer,
    name: p.strPlayer,
    subtitle: p.strPosition ?? "",
    image: p.strCutout || p.strThumb || null,
    nationality: p.strNationality ?? null,
  }
}

export interface Roster {
  players: EntityRef[]
  staff: EntityRef[]
}

export function buildRoster(ctx: FacetContext): FacetResult<Roster> {
  const players: EntityRef[] = []
  const staff: EntityRef[] = []
  for (const p of ctx.squad) {
    const ref = personRef(p)
    if (STAFF_KINDS.includes(ref.kind)) staff.push(ref)
    else players.push(ref)
  }
  const lineage = [
    realLineage("roster.players", "Squad players", `${players.length} players`, "team", {
      family: "PUBLIC_RECORDS",
      method: "Squad list from the source, filtered to on-pitch roles.",
    }),
    realLineage("roster.staff", "Backroom staff", `${staff.length} staff`, "team", {
      family: "PUBLIC_RECORDS",
      method: "Squad list from the source, filtered to non-playing roles.",
    }),
  ]
  return { data: { players, staff }, lineage }
}

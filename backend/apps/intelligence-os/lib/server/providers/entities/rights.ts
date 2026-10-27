/**
 * RightsProvider — data/broadcast/image-rights posture for an entity. This is
 * the epistemic honesty layer: NQ·FIN holds data rights, not broadcast rights,
 * and image rights for individuals are restricted. We surface that explicitly.
 */
import type { OwnershipInfo } from "@/lib/contracts"
import { type FacetContext, type FacetResult, modelLineage, pick, realLineage, seeded } from "./context"

/** Rights posture is expressed purely as lineage entries (no data payload). */
export function buildClubRights(ctx: FacetContext): FacetResult<null> {
  const t = ctx.team!
  const lineage = [
    realLineage("rights.data", "Data rights", "Licensed (open metadata)", "team", {
      family: "LICENSED_DATA",
      confidence: "OFFICIALLY_CONFIRMED",
      method: "Club metadata sourced from an openly licensed catalogue.",
    }),
    modelLineage(
      "rights.broadcast",
      "Broadcast rights",
      "Not held",
      "NQ·FIN holds data rights only — no live video/broadcast rights. Match intelligence is derived, never streamed.",
      ["Rights posture policy"],
      { family: "LICENSED_DATA", confidence: "OFFICIALLY_CONFIRMED" },
    ),
  ]
  void seeded(t.idTeam, 0)
  return { data: null, lineage }
}

export function buildPersonRights(ctx: FacetContext): FacetResult<null> {
  const p = ctx.person!
  const lineage = [
    realLineage("rights.image.public", "Public profile", "Licensed metadata", "player", {
      family: "LICENSED_DATA",
      method: "Biographical metadata from an openly licensed catalogue.",
    }),
    modelLineage(
      "rights.image.commercial",
      "Commercial image rights",
      pick(p.idPlayer, 60, ["Player-held", "Club-shared", "Restricted"]),
      "Image-rights ownership is modelled — commercial usage requires explicit licensing.",
      ["Rights posture policy"],
      { family: "LICENSED_DATA", confidence: "UNVERIFIABLE" },
    ),
  ]
  return { data: null, lineage }
}

/** OwnershipProvider companion — club ownership (modelled). */
export function buildOwnership(ctx: FacetContext): FacetResult<OwnershipInfo> {
  const t = ctx.team!
  const groups = ["Private ownership group", "Holding company", "Member-owned (socios)", "Sovereign-linked fund", "Family ownership"]
  const structures = ["private", "public", "member-owned", "state-linked"] as const
  const group = pick(t.idTeam, 50, groups)
  const structure = pick(t.idTeam, 51, [...structures])
  const since = `${1990 + Math.floor(seeded(t.idTeam, 52) * 34)}`
  const data: OwnershipInfo = {
    owner: `${group} (modelled)`,
    ownershipGroup: group,
    structure,
    since,
    dataState: "SYNTHETIC_DEMO",
  }
  const lineage = [
    modelLineage(
      "ownership.owner",
      "Ownership",
      `${group} · since ${since}`,
      "Modelled ownership — no free ownership-registry source. Structure and owner are illustrative.",
      [`Structure: ${structure}`, `Since: ${since}`],
      { family: "PUBLIC_RECORDS" },
    ),
  ]
  return { data, lineage }
}

/**
 * RepresentationProvider — a player's agent/agency, and (for an agent dossier)
 * the players they represent plus the deal graph. Fully MODELLED: no free
 * source exposes representation.
 */
import type { DealGraphEdge, EntityRef } from "@/lib/contracts"
import { type FacetContext, type FacetResult, isPlayerRole, modelLineage, pick } from "./context"

const AGENCIES = ["CAA Base", "Wasserman", "ROOF", "Stellar Group", "Unique Sports Mgmt"]

export interface Representation {
  agent: { name: string; agency: string | null; dataState: "SYNTHETIC_DEMO" } | null
}

export function buildRepresentation(ctx: FacetContext): FacetResult<Representation> {
  const p = ctx.person!
  if (!isPlayerRole(p.strPosition)) return { data: { agent: null }, lineage: [] }
  const agency = pick(p.idPlayer, 20, AGENCIES)
  const data: Representation = { agent: { name: agency, agency: "modelled representation", dataState: "SYNTHETIC_DEMO" } }
  const lineage = [
    modelLineage(
      "representation.agent",
      "Agent / representation",
      agency,
      "Modelled representation — no free source exposes agent relationships.",
      [`Agency pool: ${AGENCIES.join(", ")}`],
      { family: "ENTITY_RELATIONSHIPS" },
    ),
  ]
  return { data, lineage }
}

/** For an agent dossier: represented players + a small deal graph (modelled). */
export function buildAgentBook(agentId: string, agentName: string): {
  representedPlayers: EntityRef[]
  dealGraph: DealGraphEdge[]
  lineage: FacetResult<unknown>["lineage"]
} {
  const players: EntityRef[] = Array.from({ length: 3 }).map((_, i) => ({
    kind: "player" as const,
    id: `${agentId}-client${i}`,
    name: `Client ${i + 1} (modelled)`,
    subtitle: "Represented player",
    image: null,
    nationality: null,
  }))
  const dealGraph: DealGraphEdge[] = players.map((pl, i) => ({
    id: `${agentId}-edge${i}`,
    from: agentName,
    to: pl.name,
    relation: "represents" as const,
    label: "Represents",
    dataState: "SYNTHETIC_DEMO" as const,
  }))
  const lineage = [
    modelLineage(
      "representation.book",
      "Represented players",
      `${players.length} clients (modelled)`,
      "Modelled client book — illustrative deal graph pending a licensed representation source.",
      ["Deterministic per-agent seed"],
      { family: "ENTITY_RELATIONSHIPS" },
    ),
  ]
  return { representedPlayers: players, dealGraph, lineage }
}

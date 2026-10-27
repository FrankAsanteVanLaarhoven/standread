/**
 * Entity relationship graph builder.
 * ----------------------------------
 * Builds the club↔player↔agent↔sponsor↔competition↔contract graph around a
 * focus entity. Every edge carries provenance so the UI can answer "why does
 * this relationship exist?". Real edges (a player IS in a club's squad) are
 * REAL; modelled edges (representation, sponsorship, contract term) are labelled
 * SYNTHETIC_DEMO. Derived from the same dossiers, so it stays consistent.
 */
import type { EntityGraph, EntityGraphEdge, EntityGraphNode, EntityRef, Provenance } from "@/lib/contracts"
import { getEntityDossier } from "./index"

const tsdb = (kind: "team" | "player"): Provenance => ({
  sourceId: "thesportsdb",
  sourceName: `TheSportsDB (${kind} record)`,
  assertedAt: new Date().toISOString(),
  independentLineages: 1,
  protected: false,
  warnings: [],
})

const model = (): Provenance => ({
  sourceId: "nqfin-model",
  sourceName: "NQ·FIN relationship model",
  assertedAt: new Date().toISOString(),
  independentLineages: 0,
  protected: false,
  warnings: ["Modelled relationship — not an observed link."],
})

/** Lay N satellites evenly on a circle around the centre. */
function ring(n: number, radius: number): { x: number; y: number }[] {
  return Array.from({ length: n }).map((_, i) => {
    const a = (i / Math.max(1, n)) * Math.PI * 2 - Math.PI / 2
    return { x: 0.5 + Math.cos(a) * radius, y: 0.5 + Math.sin(a) * radius }
  })
}

export async function getEntityGraph(kind: string, id: string): Promise<EntityGraph> {
  const dossier = await getEntityDossier(kind as EntityRef["kind"], id)
  const nodes: EntityGraphNode[] = []
  const edges: EntityGraphEdge[] = []

  if (dossier.kind === "club") {
    const focus: EntityRef = { kind: "club", id: dossier.id, name: dossier.name, subtitle: dossier.competition ?? "", image: dossier.badge, nationality: dossier.country }
    nodes.push({ id: `club:${dossier.id}`, kind: "club", label: dossier.name, sublabel: dossier.country ?? "", x: 0.5, y: 0.5, dossier: focus, primary: true, dataState: "REAL_DATA" })

    const players = dossier.players.slice(0, 6)
    const sponsors = dossier.deals.slice(0, 2)
    const hasComp = Boolean(dossier.competition)
    const satellites = players.length + sponsors.length + (hasComp ? 1 : 0)
    const pos = ring(satellites, 0.36)
    let k = 0

    if (hasComp) {
      const p = pos[k++]
      nodes.push({ id: `comp:${dossier.id}`, kind: "competition", label: dossier.competition!, sublabel: "Competition", x: p.x, y: p.y, dossier: null, primary: false, dataState: "REAL_DATA" })
      edges.push({ id: `e-comp-${dossier.id}`, from: `club:${dossier.id}`, to: `comp:${dossier.id}`, type: "competes-in", label: "competes in", confidence: "PARTIALLY_CORROBORATED", observability: "PROVIDER_REPORTED", dataState: "REAL_DATA", provenance: [tsdb("team")], method: "League listed on the club record." })
    }
    for (const s of sponsors) {
      const p = pos[k++]
      nodes.push({ id: `sponsor:${s.id}`, kind: "sponsor", label: s.partner, sublabel: s.kind.replace("-", " "), x: p.x, y: p.y, dossier: null, primary: false, dataState: "SYNTHETIC_DEMO" })
      edges.push({ id: `e-sp-${s.id}`, from: `sponsor:${s.id}`, to: `club:${dossier.id}`, type: "sponsors", label: s.kind.replace("-", " "), confidence: "UNVERIFIABLE", observability: "MODEL_INFERRED", dataState: "SYNTHETIC_DEMO", provenance: [model()], method: "Modelled commercial relationship." })
    }
    for (const pl of players) {
      const p = pos[k++]
      nodes.push({ id: `player:${pl.id}`, kind: "player", label: pl.name, sublabel: pl.subtitle, x: p.x, y: p.y, dossier: pl, primary: false, dataState: "REAL_DATA" })
      edges.push({ id: `e-pl-${pl.id}`, from: `player:${pl.id}`, to: `club:${dossier.id}`, type: "plays-for", label: "plays for", confidence: "PARTIALLY_CORROBORATED", observability: "PROVIDER_REPORTED", dataState: "REAL_DATA", provenance: [tsdb("team")], method: "Player appears in the club's squad list." })
    }
    return { focus, nodes, edges, dataState: "REAL_DATA" }
  }

  // Person focus (player / staff / agent)
  const focus: EntityRef = { kind: dossier.kind, id: dossier.id, name: dossier.name, subtitle: dossier.role, image: dossier.image, nationality: dossier.eligibility.nationality }
  nodes.push({ id: `person:${dossier.id}`, kind: dossier.kind === "player" ? "player" : dossier.kind === "agent" ? "agent" : "staff", label: dossier.name, sublabel: dossier.role, x: 0.5, y: 0.5, dossier: focus, primary: true, dataState: dossier.dataState })

  const satellites: { build: (p: { x: number; y: number }) => void }[] = []

  if (dossier.clubId && dossier.club) {
    satellites.push({
      build: (p) => {
        const ref: EntityRef = { kind: "club", id: dossier.clubId!, name: dossier.club!, subtitle: "Club", image: null, nationality: null }
        nodes.push({ id: `club:${dossier.clubId}`, kind: "club", label: dossier.club!, sublabel: "Club", x: p.x, y: p.y, dossier: ref, primary: false, dataState: "REAL_DATA" })
        edges.push({ id: `e-club-${dossier.id}`, from: `person:${dossier.id}`, to: `club:${dossier.clubId}`, type: "plays-for", label: dossier.kind === "player" ? "plays for" : "employed by", confidence: "PARTIALLY_CORROBORATED", observability: "PROVIDER_REPORTED", dataState: "REAL_DATA", provenance: [tsdb("player")], method: "Club listed on the person's record." })
        // Contract node hangs off the club relationship (modelled term).
        edges.push({ id: `e-contract-${dossier.id}`, from: `person:${dossier.id}`, to: `club:${dossier.clubId}`, type: "contracted", label: `contracted until ${dossier.contract.until ?? "?"}`, confidence: "UNVERIFIABLE", observability: "MODEL_INFERRED", dataState: "SYNTHETIC_DEMO", provenance: [model()], method: "Contract horizon is modelled." })
      },
    })
  }
  if (dossier.agent) {
    satellites.push({
      build: (p) => {
        const agentId = dossier.agent!.name.toLowerCase().replace(/\s+/g, "-")
        const ref: EntityRef = { kind: "agent", id: agentId, name: dossier.agent!.name, subtitle: "Representation", image: null, nationality: null }
        nodes.push({ id: `agent:${agentId}`, kind: "agent", label: dossier.agent!.name, sublabel: "Agent", x: p.x, y: p.y, dossier: ref, primary: false, dataState: "SYNTHETIC_DEMO" })
        edges.push({ id: `e-agent-${dossier.id}`, from: `person:${dossier.id}`, to: `agent:${agentId}`, type: "represented-by", label: "represented by", confidence: "UNVERIFIABLE", observability: "MODEL_INFERRED", dataState: "SYNTHETIC_DEMO", provenance: [model()], method: "Modelled representation." })
      },
    })
  }
  for (const client of dossier.representedPlayers.slice(0, 4)) {
    satellites.push({
      build: (p) => {
        nodes.push({ id: `player:${client.id}`, kind: "player", label: client.name, sublabel: client.subtitle, x: p.x, y: p.y, dossier: client, primary: false, dataState: "SYNTHETIC_DEMO" })
        edges.push({ id: `e-rep-${client.id}`, from: `person:${dossier.id}`, to: `player:${client.id}`, type: "represented-by", label: "represents", confidence: "UNVERIFIABLE", observability: "MODEL_INFERRED", dataState: "SYNTHETIC_DEMO", provenance: [model()], method: "Modelled client relationship." })
      },
    })
  }

  const pos = ring(satellites.length, 0.34)
  satellites.forEach((s, i) => s.build(pos[i]))

  return { focus, nodes, edges, dataState: dossier.dataState }
}

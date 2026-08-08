/**
 * Entities provider — orchestrator.
 * ---------------------------------
 * Fetches raw records ONCE, runs the nine pure facet builders, assembles the
 * ClubProfile / PersonProfile, and merges every facet's field lineage into one
 * LineageMap. The facet split is where provenance discipline lives: no value
 * reaches the UI without a FieldLineage explaining it.
 */
import type {
  ClubProfile,
  EntityDossier,
  EntityKind,
  FieldLineage,
  LineageMap,
  PersonProfile,
  RegistryResults,
} from "@/lib/contracts"
import { providerFetch } from "../../provider-http"
import { BASE, type FacetContext, type RawPlayer, type RawTeam } from "./context"
import { buildClubIdentity, buildPersonIdentity } from "./identity"
import { buildRoster, personRef } from "./roster"
import { buildClubValuation, buildPlayerValuation } from "./valuation"
import { buildContract } from "./contract"
import { buildImmigration } from "./immigration"
import { buildClubCommercial, buildPersonCommercial } from "./commercial"
import { buildPerformance } from "./performance"
import { buildRepresentation, buildAgentBook } from "./representation"
import { buildClubRights, buildOwnership, buildPersonRights } from "./rights"

export { getEntityGraph } from "./graph"
export { roleToKind } from "./context"

/** Merge facet lineage arrays into a fieldId-keyed map. */
function mergeLineage(...arrays: FieldLineage[][]): LineageMap {
  const map: LineageMap = {}
  for (const arr of arrays) for (const l of arr) map[l.fieldId] = l
  return map
}

/* ------------------------------------------------------------------ */
/* Club dossier                                                        */
/* ------------------------------------------------------------------ */

export async function getClubDossier(id: string): Promise<EntityDossier> {
  const teamJson = await providerFetch<{ teams?: RawTeam[] }>(
    `${BASE}/lookupteam.php?id=${encodeURIComponent(id)}`,
    { revalidate: 3600 },
  )
  const team = teamJson.teams?.[0]
  if (!team) throw new Error(`Club ${id} not found`)

  let squad: RawPlayer[] = []
  try {
    const sj = await providerFetch<{ player?: RawPlayer[] }>(
      `${BASE}/lookup_all_players.php?id=${encodeURIComponent(id)}`,
      { revalidate: 3600 },
    )
    squad = sj.player ?? []
  } catch {
    /* squad optional */
  }

  const ctx: FacetContext = { team, squad, clubCountry: team.strCountry ?? null }
  const identity = buildClubIdentity(ctx)
  const roster = buildRoster(ctx)
  const valuation = buildClubValuation(ctx)
  const ownership = buildOwnership(ctx)
  const commercial = buildClubCommercial(ctx)
  const rights = buildClubRights(ctx)

  const profile: ClubProfile = {
    kind: "club",
    id: team.idTeam,
    name: identity.data.name,
    badge: identity.data.badge,
    jersey: identity.data.jersey,
    country: identity.data.country,
    competition: identity.data.competition,
    formedYear: identity.data.formedYear,
    stadium: identity.data.stadium,
    stadiumCapacity: identity.data.stadiumCapacity,
    bio: identity.data.bio,
    clubValue: valuation.data.clubValue,
    squadValue: valuation.data.squadValue,
    ownership: ownership.data,
    players: roster.data.players,
    staff: roster.data.staff,
    transfers: [],
    deals: commercial.data,
    brand: identity.data.brand,
    lineage: mergeLineage(
      identity.lineage,
      roster.lineage,
      valuation.lineage,
      ownership.lineage,
      commercial.lineage,
      rights.lineage,
    ),
    dataState: "REAL_DATA",
  }
  return profile
}

/* ------------------------------------------------------------------ */
/* Person dossier (player / staff)                                     */
/* ------------------------------------------------------------------ */

export async function getPersonDossier(id: string): Promise<EntityDossier> {
  const json = await providerFetch<{ players?: RawPlayer[] }>(
    `${BASE}/lookupplayer.php?id=${encodeURIComponent(id)}`,
    { revalidate: 3600 },
  )
  const p = json.players?.[0]
  if (!p) throw new Error(`Person ${id} not found`)

  let clubCountry: string | null = null
  if (p.idTeam) {
    try {
      const tj = await providerFetch<{ teams?: RawTeam[] }>(`${BASE}/lookupteam.php?id=${p.idTeam}`, {
        revalidate: 86400,
      })
      clubCountry = tj.teams?.[0]?.strCountry ?? null
    } catch {
      /* optional */
    }
  }

  const ctx: FacetContext = { person: p, squad: [], clubCountry }
  const identity = buildPersonIdentity(ctx)
  const valuation = buildPlayerValuation(ctx)
  const contract = buildContract(ctx)
  const immigration = buildImmigration(ctx)
  const performance = buildPerformance(ctx)
  const commercial = buildPersonCommercial(ctx)
  const representation = buildRepresentation(ctx)
  const rights = buildPersonRights(ctx)

  const kind = identity.data.kind as Exclude<EntityKind, "club">
  const profile: PersonProfile = {
    kind,
    id: p.idPlayer,
    name: identity.data.name,
    image: identity.data.image,
    club: identity.data.club,
    clubId: identity.data.clubId,
    role: identity.data.role,
    dateOfBirth: identity.data.dateOfBirth,
    age: identity.data.age,
    height: identity.data.height,
    weight: identity.data.weight,
    bio: identity.data.bio,
    positioning: identity.data.positioning,
    marketValue: valuation.data,
    contract: contract.data,
    eligibility: immigration.data,
    performance: performance.data.performance,
    transferHistory: performance.data.transferHistory,
    honours: performance.data.honours,
    deals: commercial.data,
    brand: identity.data.brand,
    agent: representation.data.agent,
    representedPlayers: [],
    dealGraph: [],
    lineage: mergeLineage(
      identity.lineage,
      valuation.lineage,
      contract.lineage,
      immigration.lineage,
      performance.lineage,
      commercial.lineage,
      representation.lineage,
      rights.lineage,
    ),
    dataState: "REAL_DATA",
  }
  return profile as EntityDossier
}

/* ------------------------------------------------------------------ */
/* Agent dossier (fully modelled)                                      */
/* ------------------------------------------------------------------ */

export function getAgentDossier(id: string): EntityDossier {
  const name = decodeURIComponent(id).replace(/-/g, " ")
  const book = buildAgentBook(id, name)
  const profile: PersonProfile = {
    kind: "agent",
    id,
    name,
    image: null,
    club: null,
    clubId: null,
    role: "Player agent",
    dateOfBirth: null,
    age: null,
    height: null,
    weight: null,
    bio: `${name} is a football representation entity. Client relationships and deal graph are modelled — NQ·FIN holds no licensed representation source.`,
    positioning: null,
    marketValue: null,
    contract: { club: null, since: null, until: null, wage: null, releaseClause: null, status: "unknown", dataState: "SYNTHETIC_DEMO" },
    eligibility: {
      nationality: null,
      birthLocation: null,
      citizenships: [],
      workAuthorisation: { status: "unknown", note: "Not applicable to a representation entity.", observability: "UNAVAILABLE", dataState: "UNAVAILABLE" },
    },
    performance: null,
    transferHistory: [],
    honours: [],
    deals: [],
    brand: [],
    agent: null,
    representedPlayers: book.representedPlayers,
    dealGraph: book.dealGraph,
    lineage: mergeLineage(book.lineage),
    dataState: "SYNTHETIC_DEMO",
  }
  return profile as EntityDossier
}

/* ------------------------------------------------------------------ */
/* Public resolvers                                                    */
/* ------------------------------------------------------------------ */

export async function getEntityDossier(kind: EntityKind, id: string): Promise<EntityDossier> {
  if (kind === "club") return getClubDossier(id)
  if (kind === "agent") return getAgentDossier(id)
  return getPersonDossier(id)
}

export async function searchRegistry(query: string): Promise<RegistryResults> {
  const q = query.trim()
  if (!q) return { query, clubs: [], people: [], dataState: "REAL_DATA" }

  const [teamsJson, playersJson] = await Promise.all([
    providerFetch<{ teams?: RawTeam[] }>(`${BASE}/searchteams.php?t=${encodeURIComponent(q)}`, { revalidate: 600 }).catch(
      () => ({ teams: [] }),
    ),
    providerFetch<{ player?: RawPlayer[] }>(`${BASE}/searchplayers.php?p=${encodeURIComponent(q)}`, {
      revalidate: 600,
    }).catch(() => ({ player: [] })),
  ])

  const clubs = (teamsJson.teams ?? [])
    .filter((t) => /soccer|football/i.test(t.strLeague ?? "") || t.strBadge)
    .slice(0, 8)
    .map((t) => ({
      kind: "club" as const,
      id: t.idTeam,
      name: t.strTeam,
      subtitle: [t.strLeague, t.strCountry].filter(Boolean).join(" · "),
      image: t.strBadge || t.strLogo || null,
      nationality: t.strCountry ?? null,
    }))

  const people = (playersJson.player ?? []).slice(0, 12).map(personRef)

  return { query, clubs, people, dataState: "REAL_DATA" }
}

/**
 * IdentityProvider — who/what the entity is. Almost entirely REAL, read
 * directly from TheSportsDB.
 */
import type { EntityKind, Positioning } from "@/lib/contracts"
import {
  ageFrom,
  brandChannels,
  type FacetContext,
  type FacetResult,
  footFrom,
  positionMarker,
  realLineage,
  roleToKind,
} from "./context"

export interface ClubIdentity {
  name: string
  badge: string | null
  jersey: string | null
  country: string | null
  competition: string | null
  formedYear: string | null
  stadium: string | null
  stadiumCapacity: number | null
  bio: string | null
  brand: ReturnType<typeof brandChannels>
}

export function buildClubIdentity(ctx: FacetContext): FacetResult<ClubIdentity> {
  const t = ctx.team!
  const data: ClubIdentity = {
    name: t.strTeam,
    badge: t.strBadge || t.strLogo || null,
    jersey: t.strEquipment || null,
    country: t.strCountry ?? null,
    competition: t.strLeague ?? null,
    formedYear: t.intFormedYear ?? null,
    stadium: t.strStadium ?? null,
    stadiumCapacity: Number.parseInt(t.intStadiumCapacity ?? "", 10) || null,
    bio: t.strDescriptionEN ?? null,
    brand: brandChannels(t),
  }
  const lineage = [
    realLineage("identity.name", "Club name", data.name, "team"),
    data.country ? realLineage("identity.country", "Country", data.country, "team") : null,
    data.competition ? realLineage("identity.competition", "Competition", data.competition, "team") : null,
    data.formedYear ? realLineage("identity.formedYear", "Founded", data.formedYear, "team") : null,
    data.stadium ? realLineage("identity.stadium", "Stadium", data.stadium, "team") : null,
    data.stadiumCapacity
      ? realLineage("identity.stadiumCapacity", "Capacity", data.stadiumCapacity.toLocaleString(), "team")
      : null,
    ...data.brand.map((b) =>
      realLineage(`identity.brand.${b.platform}`, `Official ${b.platform}`, b.handle, "team", {
        family: "SOCIAL_PUBLIC_SOURCE",
        method: "Official channel listed on the club record.",
      }),
    ),
  ].filter(Boolean) as FacetResult<ClubIdentity>["lineage"]
  return { data, lineage }
}

export interface PersonIdentity {
  kind: EntityKind
  name: string
  image: string | null
  club: string | null
  clubId: string | null
  role: string
  dateOfBirth: string | null
  age: number | null
  height: string | null
  weight: string | null
  bio: string | null
  positioning: Positioning | null
  brand: ReturnType<typeof brandChannels>
}

export function buildPersonIdentity(ctx: FacetContext): FacetResult<PersonIdentity> {
  const p = ctx.person!
  const role = p.strPosition ?? "Player"
  const kind = roleToKind(role)
  const isPlayer = kind === "player"
  const positioning: Positioning | null = isPlayer
    ? {
        position: role,
        ...positionMarker(role),
        foot: footFrom(p.strSide),
        shirtNumber: null,
        observability: "PROVIDER_REPORTED",
        dataState: "REAL_DATA",
      }
    : null
  const data: PersonIdentity = {
    kind,
    name: p.strPlayer,
    image: p.strCutout || p.strThumb || null,
    club: p.strTeam ?? null,
    clubId: p.idTeam ?? null,
    role,
    dateOfBirth: p.dateBorn ?? null,
    age: ageFrom(p.dateBorn),
    height: p.strHeight && p.strHeight.trim() ? p.strHeight.trim() : null,
    weight: p.strWeight && p.strWeight.trim() ? p.strWeight.trim() : null,
    bio: p.strDescriptionEN ?? null,
    positioning,
    brand: brandChannels(p),
  }
  const lineage = [
    realLineage("identity.name", "Name", data.name, "player"),
    realLineage("identity.role", "Role", data.role, "player"),
    data.club ? realLineage("identity.club", "Club", data.club, "player") : null,
    data.dateOfBirth ? realLineage("identity.dateOfBirth", "Date of birth", data.dateOfBirth, "player") : null,
    data.age != null
      ? realLineage("identity.age", "Age", `${data.age}`, "player", {
          method: "Computed from the source date of birth.",
        })
      : null,
    data.height ? realLineage("identity.height", "Height", data.height, "player") : null,
    positioning
      ? realLineage("positioning.position", "Position", positioning.position, "player", {
          family: "MATCH_EVIDENCE",
          method: "Listed position from the source; pitch marker derived from role.",
        })
      : null,
    positioning && positioning.foot !== "unknown"
      ? realLineage("positioning.foot", "Preferred foot", positioning.foot, "player")
      : null,
    ...data.brand.map((b) =>
      realLineage(`identity.brand.${b.platform}`, `${b.platform} handle`, b.handle, "player", {
        family: "SOCIAL_PUBLIC_SOURCE",
        method: "Handle listed on the player record.",
      }),
    ),
  ].filter(Boolean) as FacetResult<PersonIdentity>["lineage"]
  return { data, lineage }
}

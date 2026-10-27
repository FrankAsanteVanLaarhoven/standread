/**
 * ImmigrationProvider — citizenship & work authorisation. Nationality and
 * birthplace are REAL; additional citizenships and the visa/work-permit posture
 * are MODELLED from nationality vs the club's country. Never an official ruling.
 */
import type { EligibilityInfo } from "@/lib/contracts"
import { type FacetContext, type FacetResult, modelLineage, pick, realLineage, seeded } from "./context"

const EU_EFTA = new Set([
  "spain","france","germany","italy","netherlands","the netherlands","portugal","belgium","austria","denmark","sweden","norway","finland","ireland","poland","croatia","czech republic","greece","hungary","romania","switzerland","iceland","luxembourg","slovakia","slovenia","bulgaria","estonia","latvia","lithuania","malta","cyprus",
])

export function buildImmigration(ctx: FacetContext): FacetResult<EligibilityInfo> {
  const p = ctx.person!
  const nationality = p.strNationality ?? null
  const birth = p.strBirthLocation ?? null
  const nat = (nationality ?? "").toLowerCase()
  const club = (ctx.clubCountry ?? "").toLowerCase()

  let status: EligibilityInfo["workAuthorisation"]["status"] = "unknown"
  let note = "Work-authorisation status is modelled from nationality vs club country. Not an official immigration record."
  if (nat && club) {
    if (nat === club) {
      status = "domestic"
      note = "Domestic player — no work permit required (modelled from nationality)."
    } else if (club === "england" || club === "scotland" || club === "wales") {
      status = "visa-required"
      note = "Post-Brexit: overseas players need a Governing Body Endorsement (GBE). Modelled — not an official ruling."
    } else if (EU_EFTA.has(nat) && EU_EFTA.has(club)) {
      status = "eu-freedom"
      note = "EU/EFTA freedom of movement — no permit required (modelled)."
    } else {
      status = "permit-granted"
      note = "Non-domestic player assumed to hold a valid work permit (modelled)."
    }
  }

  const citizenships = nationality ? [nationality] : []
  const dualModelled = nationality && seeded(nationality + (birth ?? ""), 8) > 0.7
  if (dualModelled) {
    citizenships.push(pick(nationality!, 9, ["EU passport (modelled)", "dual citizenship (modelled)"]))
  }

  const data: EligibilityInfo = {
    nationality,
    birthLocation: birth,
    citizenships,
    workAuthorisation: { status, note, observability: "DERIVED", dataState: "SYNTHETIC_DEMO" },
  }

  const lineage = [
    nationality
      ? realLineage("eligibility.nationality", "Nationality", nationality, "player", {
          method: "Nationality from the source player record.",
        })
      : null,
    birth
      ? realLineage("eligibility.birthLocation", "Birthplace", birth, "player", {
          method: "Birth location from the source player record.",
        })
      : null,
    modelLineage(
      "eligibility.citizenships",
      "Citizenships",
      citizenships.join(", ") || "—",
      dualModelled
        ? "Primary nationality is real; additional citizenship is a modelled placeholder."
        : "Derived from the real nationality; no additional citizenship modelled.",
      [`Nationality: ${nationality ?? "unknown"}`],
      { family: "PUBLIC_RECORDS" },
    ),
    modelLineage(
      "eligibility.workAuthorisation",
      "Work authorisation",
      status,
      note,
      [`Nationality: ${nationality ?? "unknown"}`, `Club country: ${ctx.clubCountry ?? "unknown"}`],
      { family: "PUBLIC_RECORDS", confidence: "UNVERIFIABLE" },
    ),
  ].filter(Boolean) as FacetResult<EligibilityInfo>["lineage"]

  return { data, lineage }
}

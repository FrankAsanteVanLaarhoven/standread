/**
 * CommercialProvider — sponsors, kit deals, naming rights, endorsements and
 * royalty streams. Fully MODELLED (no free commercial-deals source).
 */
import type { CommercialDeal } from "@/lib/contracts"
import {
  type FacetContext,
  type FacetResult,
  fmtMoney,
  isPlayerRole,
  modelLineage,
  pick,
  seeded,
} from "./context"

function deal(
  id: string,
  kind: CommercialDeal["kind"],
  partner: string,
  amount: number,
  term: string | null,
  perYear = true,
): CommercialDeal {
  return {
    id,
    kind,
    partner,
    value: {
      amount,
      currency: "EUR",
      display: fmtMoney(amount) + (perYear ? "/yr" : ""),
      asOf: null,
      method: "Modelled commercial deal.",
      observability: "DERIVED",
      dataState: "SYNTHETIC_DEMO",
    },
    term,
    dataState: "SYNTHETIC_DEMO",
  }
}

export function buildClubCommercial(ctx: FacetContext): FacetResult<CommercialDeal[]> {
  const t = ctx.team!
  const kits = ["Nike", "adidas", "Puma", "Castore", "New Balance", "Umbro"]
  const sponsors = ["Emirates", "Etihad", "Standard Chartered", "Fly Better", "Qatar Airways", "Riyadh Air", "Betano", "Rakuten"]
  const kitVal = 15_000_000 + Math.floor(seeded(t.idTeam, 5) * 90_000_000)
  const shirtVal = 20_000_000 + Math.floor(seeded(t.idTeam, 6) * 100_000_000)
  const yr = new Date().getFullYear()
  const data: CommercialDeal[] = [
    deal(`${t.idTeam}-shirt`, "shirt-sponsor", pick(t.idTeam, 7, sponsors), shirtVal, `${yr}–${yr + 4}`),
    deal(`${t.idTeam}-kit`, "kit-supplier", pick(t.idTeam, 8, kits), kitVal, `${yr}–${yr + 5}`),
    deal(`${t.idTeam}-stadium`, "naming-rights", `${t.strStadium ?? "Stadium"} partner`, Math.floor(shirtVal * 0.6), "long-term"),
  ]
  const lineage = data.map((d) =>
    modelLineage(
      `commercial.${d.kind}`,
      d.kind === "shirt-sponsor" ? "Shirt sponsor" : d.kind === "kit-supplier" ? "Kit supplier" : "Naming rights",
      `${d.partner} · ${d.value?.display ?? "—"}`,
      "Partner drawn from a plausible sponsor set; value modelled from club scale.",
      [`Club scale seed: ${t.idTeam}`],
      { family: "EDITORIAL_OBSERVATIONS" },
    ),
  )
  return { data, lineage }
}

export function buildPersonCommercial(ctx: FacetContext): FacetResult<CommercialDeal[]> {
  const p = ctx.person!
  if (!isPlayerRole(p.strPosition)) return { data: [], lineage: [] }
  const brands = ["Nike", "adidas", "Puma", "New Balance", "Under Armour"]
  const val = 1_500_000 + Math.floor(seeded(p.idPlayer, 12) * 9_000_000)
  const roy = 400_000 + Math.floor(seeded(p.idPlayer, 13) * 2_600_000)
  const yr = new Date().getFullYear()
  const data: CommercialDeal[] = [
    deal(`${p.idPlayer}-boot`, "endorsement", `${pick(p.idPlayer, 14, brands)} (boot deal)`, val, `${yr}–${yr + 3}`),
    deal(`${p.idPlayer}-roy`, "royalty", "Image-rights & merchandising royalties", roy, "rolling"),
  ]
  const lineage = [
    modelLineage(
      "commercial.endorsement",
      "Boot / endorsement deal",
      `${data[0].partner} · ${data[0].value?.display ?? "—"}`,
      "Endorsement partner and value modelled from position and profile.",
      [`Position: ${p.strPosition ?? "unknown"}`],
    ),
    modelLineage(
      "commercial.royalty",
      "Image-rights royalties",
      data[1].value?.display ?? "—",
      "Modelled royalty stream from image rights and merchandising.",
      ["Deterministic per-player seed"],
    ),
  ]
  return { data, lineage }
}

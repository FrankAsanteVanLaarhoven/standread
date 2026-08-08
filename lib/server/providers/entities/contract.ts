/**
 * ContractProvider — deal terms. Signing date and wage are REAL where the
 * source supplies them; contract length and release clause are MODELLED.
 */
import type { ContractInfo } from "@/lib/contracts"
import {
  estimatePlayerValueAmount,
  type FacetContext,
  type FacetResult,
  fmtMoney,
  isPlayerRole,
  modelLineage,
  realLineage,
  seeded,
} from "./context"

export function buildContract(ctx: FacetContext): FacetResult<ContractInfo> {
  const p = ctx.person!
  const player = isPlayerRole(p.strPosition)
  const yearsLeft = 1 + Math.floor(seeded(p.idPlayer, 2) * 4)
  const until = `${new Date().getFullYear() + yearsLeft}-06-30`
  const realWage = p.strWage && p.strWage.trim() ? p.strWage.trim() : null
  const realSince = p.strSigning && p.strSigning.trim() ? p.strSigning.trim() : null

  let releaseClause: ContractInfo["releaseClause"] = null
  if (player) {
    const mv = estimatePlayerValueAmount(p)
    const amt = Math.round((mv * (1.8 + seeded(p.idPlayer, 3))) / 1_000_000) * 1_000_000
    releaseClause = {
      amount: amt,
      currency: "EUR",
      display: fmtMoney(amt),
      asOf: null,
      method: "Modelled release clause (≈2–3× value estimate).",
      observability: "DERIVED",
      dataState: "SYNTHETIC_DEMO",
    }
  }

  const data: ContractInfo = {
    club: p.strTeam ?? null,
    since: realSince,
    until,
    wage: realWage,
    releaseClause,
    status: yearsLeft <= 1 ? "expiring" : "active",
    dataState: "SYNTHETIC_DEMO",
  }

  const lineage = [
    realSince
      ? realLineage("contract.since", "Signed", realSince, "player", {
          family: "PUBLIC_RECORDS",
          method: "Signing detail from the source record.",
        })
      : null,
    realWage
      ? realLineage("contract.wage", "Wage", realWage, "player", {
          family: "PUBLIC_RECORDS",
          confidence: "PARTIALLY_CORROBORATED",
          method: "Wage string from the source record (may be press-reported).",
        })
      : null,
    modelLineage(
      "contract.until",
      "Contract until",
      until,
      "Modelled contract horizon — deterministic 1–5 seasons from today.",
      ["Seed: player id", `Years left: ${yearsLeft}`],
    ),
    releaseClause
      ? modelLineage(
          "contract.releaseClause",
          "Release clause",
          releaseClause.display,
          "Modelled as ≈1.8–2.8× the value estimate.",
          [`Value estimate basis`, "Multiplier: 1.8–2.8×"],
        )
      : null,
    modelLineage("contract.status", "Status", data.status, "Derived from the modelled contract horizon.", [
      `Years left: ${yearsLeft}`,
    ]),
  ].filter(Boolean) as FacetResult<ContractInfo>["lineage"]

  return { data, lineage }
}

/**
 * ValuationProvider — club enterprise/squad value and player market value.
 * Fully MODELLED: no free market-valuation source exists, so every figure is a
 * transparent estimate with declared inputs. Wire a Transfermarkt-class
 * provider to replace these with observed values — the UI does not change.
 */
import type { MoneyEstimate } from "@/lib/contracts"
import {
  ageFrom,
  estimatePlayerValueAmount,
  type FacetContext,
  type FacetResult,
  fmtMoney,
  isPlayerRole,
  modelLineage,
  moneyEstimate,
  seeded,
} from "./context"

export interface ClubValuation {
  clubValue: MoneyEstimate
  squadValue: MoneyEstimate
}

export function buildClubValuation(ctx: FacetContext): FacetResult<ClubValuation> {
  const t = ctx.team!
  const cap = Number.parseInt(t.intStadiumCapacity ?? "0", 10) || 20_000
  const tier = /premier|la liga|serie a|bundesliga|ligue 1|champions/i.test(t.strLeague ?? "") ? 1.7 : 1
  const clubAmt = Math.round((cap * 12_000 * tier + seeded(t.idTeam, 1) * 200_000_000) / 5_000_000) * 5_000_000
  const squadAmt = Math.round((clubAmt * (0.4 + seeded(t.idTeam, 2) * 0.3)) / 1_000_000) * 1_000_000
  const data: ClubValuation = {
    // DERIVED: built from a real observed input (stadium capacity) via a
    // documented, reproducible method.
    clubValue: moneyEstimate(clubAmt, "Modelled enterprise value (stadium capacity · league tier).", "", "DERIVED"),
    // MODEL_INFERRED: a fraction of another estimate — no observed input of its own.
    squadValue: moneyEstimate(squadAmt, "Modelled squad value (fraction of enterprise value)."),
  }
  const lineage = [
    modelLineage(
      "valuation.clubValue",
      "Enterprise value",
      data.clubValue.display,
      "Heuristic: stadium capacity × per-seat multiplier × league-tier factor, plus a deterministic club offset.",
      [`Stadium capacity: ${cap.toLocaleString()}`, `League tier factor: ${tier}`, "Per-seat multiplier: €12,000"],
      { family: "EDITORIAL_OBSERVATIONS", confidence: "UNVERIFIABLE", observability: "DERIVED" },
    ),
    modelLineage(
      "valuation.squadValue",
      "Squad value",
      data.squadValue.display,
      "Modelled as a fraction (0.4–0.7) of the estimated enterprise value.",
      [`Enterprise value: ${data.clubValue.display}`, "Fraction: deterministic 0.4–0.7"],
    ),
  ]
  return { data, lineage }
}

export function buildPlayerValuation(ctx: FacetContext): FacetResult<MoneyEstimate | null> {
  const p = ctx.person!
  if (!isPlayerRole(p.strPosition)) {
    return { data: null, lineage: [] }
  }
  const amount = estimatePlayerValueAmount(p)
  // DERIVED: computed from real observed inputs (age from date of birth,
  // position) via a documented method — still an estimate, not a market price.
  const data = moneyEstimate(
    amount,
    "Heuristic estimate (age · position). Not a market valuation — wire Transfermarkt-class data for observed values.",
    "",
    "DERIVED",
  )
  const age = ageFrom(p.dateBorn) ?? 26
  const lineage = [
    modelLineage(
      "valuation.marketValue",
      "Market value",
      data.display,
      "Heuristic: age-curve prime factor × positional multiplier × deterministic base.",
      [`Age: ${age}`, `Position: ${p.strPosition ?? "unknown"}`, `Base: ${fmtMoney(6_000_000)}–${fmtMoney(61_000_000)}`],
      { family: "EDITORIAL_OBSERVATIONS", confidence: "UNVERIFIABLE", observability: "DERIVED" },
    ),
  ]
  return { data, lineage }
}

/**
 * PerformanceProvider — availability, appearance/goal counts, injuries,
 * transfer history and honours. Availability + counts are MODELLED (no free
 * appearance feed); the shape matches a licensed feed so wiring one is a swap.
 */
import type { Honour, InjuryRecord, PerformanceInfo, TransferRecord } from "@/lib/contracts"
import { type FacetContext, type FacetResult, isPlayerRole, modelLineage, pick, seeded } from "./context"

export interface PlayerPerformance {
  performance: PerformanceInfo | null
  transferHistory: TransferRecord[]
  honours: Honour[]
}

export function buildPerformance(ctx: FacetContext): FacetResult<PlayerPerformance> {
  const p = ctx.person!
  if (!isPlayerRole(p.strPosition)) {
    return { data: { performance: null, transferHistory: [], honours: [] }, lineage: [] }
  }

  const apps = 8 + Math.floor(seeded(p.idPlayer, 30) * 30)
  const scoring = /forward|striker|winger|attacking/i.test(p.strPosition ?? "")
  const goals = Math.floor(seeded(p.idPlayer, 31) * (scoring ? 18 : 6))
  const assists = Math.floor(seeded(p.idPlayer, 32) * (scoring ? 12 : 7))
  const minutes = apps * (55 + Math.floor(seeded(p.idPlayer, 33) * 35))

  const injuredNow = seeded(p.idPlayer, 34) > 0.82
  const injuries: InjuryRecord[] = injuredNow
    ? [
        {
          id: `${p.idPlayer}-inj`,
          description: pick(p.idPlayer, 35, ["Hamstring strain", "Ankle sprain", "Knee (minor)", "Calf tightness"]),
          since: `${new Date().getFullYear()}-${String(1 + Math.floor(seeded(p.idPlayer, 36) * 12)).padStart(2, "0")}-01`,
          expectedReturn: pick(p.idPlayer, 37, ["2–3 weeks", "4–6 weeks", "day-to-day"]),
          dataState: "SYNTHETIC_DEMO",
        },
      ]
    : []

  const availability: PerformanceInfo["availability"] = injuredNow
    ? "injured"
    : seeded(p.idPlayer, 38) > 0.9
      ? "doubt"
      : "available"

  const performance: PerformanceInfo = {
    season: `${new Date().getFullYear() - 1}/${String(new Date().getFullYear()).slice(2)}`,
    appearances: apps,
    goals,
    assists,
    minutes,
    availability,
    injuries,
    observability: "DERIVED",
    dataState: "SYNTHETIC_DEMO",
  }

  // Transfer history — modelled former clubs. Shape matches a real career feed.
  const clubPool = ["Academy", "Loan spell", "Former club"]
  const transferHistory: TransferRecord[] = Array.from({ length: 1 + Math.floor(seeded(p.idPlayer, 40) * 2) }).map(
    (_, i) => ({
      id: `${p.idPlayer}-tr${i}`,
      direction: "in" as const,
      counterparty: `${pick(p.idPlayer, 41 + i, clubPool)} ${i + 1}`,
      counterpartyRef: null,
      season: `${new Date().getFullYear() - (i + 2)}`,
      fee: null,
      dataState: "SYNTHETIC_DEMO",
    }),
  )

  const honours: Honour[] = []

  const lineage = [
    modelLineage(
      "performance.summary",
      "Season output",
      `${apps} apps · ${goals} G · ${assists} A`,
      "Modelled season output — appearances/goals/assists estimated from role. Wire a licensed feed for observed counts.",
      [`Position: ${p.strPosition ?? "unknown"}`, `Scoring role: ${scoring}`],
      { family: "LICENSED_DATA", confidence: "UNVERIFIABLE" },
    ),
    modelLineage(
      "performance.availability",
      "Availability",
      availability,
      injuredNow
        ? "Modelled injury status — not a medical record."
        : "Modelled availability — no active injury in the estimate.",
      ["Deterministic per-player seed"],
      { family: "LICENSED_DATA" },
    ),
    ...(injuries.length
      ? [
          modelLineage(
            "performance.injury",
            "Injury",
            `${injuries[0].description} (${injuries[0].expectedReturn})`,
            "Modelled injury episode — illustrative, not a medical source.",
            ["Deterministic per-player seed"],
            { family: "LICENSED_DATA" },
          ),
        ]
      : []),
    modelLineage(
      "performance.transferHistory",
      "Transfer history",
      `${transferHistory.length} moves (modelled)`,
      "Modelled career moves — shape matches a real transfer feed for later wiring.",
      ["Deterministic per-player seed"],
      { family: "PUBLIC_RECORDS" },
    ),
  ]

  return { data: { performance, transferHistory, honours }, lineage }
}

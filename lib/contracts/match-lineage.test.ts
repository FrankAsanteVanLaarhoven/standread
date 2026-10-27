import assert from "node:assert/strict"
import { test } from "node:test"

import type { Fixture, InPlayStat, MatchPulseEvent, WinProbability } from "./index.ts"
import { computeCoverage, facetOf } from "./coverage.ts"
import {
  buildMatchLineage,
  pulseFactLineage,
  pulseMinuteLineage,
  scoreLineage,
  SCORE_FIELD_ID,
  statLineage,
  winProbabilityLineage,
  WINPROB_FIELD_ID,
} from "./match-lineage.ts"

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

function fixture(over: Partial<Fixture> = {}): Fixture {
  return {
    fixtureId: "f1",
    competition: "Premier League",
    home: { id: "h", name: "Arsenal", short: "ARS", clubId: "133604", badge: null },
    away: { id: "a", name: "Chelsea", short: "CHE", clubId: "133610", badge: null },
    state: "live",
    clock: 63,
    scoreProjection: { home: 2, away: 1, confidence: "OFFICIALLY_CONFIRMED" },
    coverageState: "PARTIALLY_CORROBORATED",
    providerCount: 1,
    rightsState: "UNLICENSED",
    alerts: [],
    signals: { momentum: 0.3, threat: 0.5, observability: "DERIVED" },
    layout: { x: 0.5, y: 0.5 },
    dataState: "REAL_DATA",
    ...over,
  }
}

const goal: MatchPulseEvent = {
  id: "f1-g-home-0",
  minute: null,
  type: "GOAL",
  side: "home",
  label: "Goal · ARS",
  observability: "PROVIDER_REPORTED",
  dataState: "REAL_DATA",
}

const kickoff: MatchPulseEvent = {
  id: "f1-ko",
  minute: 0,
  type: "KICKOFF",
  side: "neutral",
  label: "Kick-off",
  observability: "PROVIDER_REPORTED",
  dataState: "REAL_DATA",
}

const stat: InPlayStat = {
  key: "possession",
  label: "Possession",
  home: 58,
  away: 42,
  unit: "%",
  observability: "MODEL_INFERRED",
  dataState: "SYNTHETIC_DEMO",
}

const winProb: WinProbability = {
  home: 0.6,
  draw: 0.25,
  away: 0.15,
  impliedOdds: { home: 1.67, draw: 4, away: 6.67 },
  method: "Test estimate.",
  observability: "DERIVED",
  dataState: "SYNTHETIC_DEMO",
}

/* ------------------------------------------------------------------ */
/* The goal fact / minute split — the core honesty move                */
/* ------------------------------------------------------------------ */

test("a real goal's FACT is provider-reported real data", () => {
  const l = pulseFactLineage(goal, fixture(), true)
  assert.equal(l.observability, "PROVIDER_REPORTED")
  assert.equal(l.dataState, "REAL_DATA")
  assert.equal(l.commercialUse, "PERMITTED")
})

test("a real goal's MINUTE is a separate UNAVAILABLE field", () => {
  const l = pulseMinuteLineage(goal, fixture(), true)
  assert.equal(l.fieldId, "pulse.f1-g-home-0.minute")
  assert.equal(l.observability, "UNAVAILABLE")
  assert.equal(l.dataState, "UNAVAILABLE")
  assert.equal(l.provenance.length, 0)
  assert.match(l.warnings.join(" "), /minute unavailable/i)
})

test("a structural beat (kick-off) DOES carry a real provider minute", () => {
  const l = pulseMinuteLineage(kickoff, fixture(), true)
  assert.equal(l.observability, "PROVIDER_REPORTED")
  assert.equal(l.valueDisplay, "0'")
})

test("no match lineage ever tags DERIVED as REAL_DATA (the old defect)", () => {
  const { lineage } = buildMatchLineage(
    { fixture: fixture(), pulse: [kickoff, goal], stats: [stat], winProbability: winProb },
    true,
  )
  for (const l of Object.values(lineage)) {
    const contradiction = l.observability === "DERIVED" && l.dataState === "REAL_DATA"
    assert.equal(contradiction, false, `${l.fieldId} conflates DERIVED with REAL_DATA`)
  }
})

/* ------------------------------------------------------------------ */
/* Confidence cap + commercial posture                                 */
/* ------------------------------------------------------------------ */

test("a single provider lineage cannot exceed PARTIALLY_CORROBORATED", () => {
  // Score asks for OFFICIALLY_CONFIRMED but has one lineage — must clamp down.
  const l = scoreLineage(fixture(), true)
  assert.notEqual(l.confidence, "CORROBORATED")
  assert.notEqual(l.confidence, "OFFICIALLY_CONFIRMED")
})

test("win probability is always demonstration-only, never commercial", () => {
  const real = winProbabilityLineage(winProb, true)
  assert.equal(real.dataState, "SYNTHETIC_DEMO")
  assert.equal(real.observability, "DERIVED") // computed in a real match
  assert.equal(real.commercialUse, "PROHIBITED")
  assert.equal(real.methodState, "DEMONSTRATION_ONLY")

  const synth = winProbabilityLineage(winProb, false)
  assert.equal(synth.observability, "MODEL_INFERRED")
})

test("real in-play stats are honest model estimates, not observed", () => {
  const l = statLineage(stat, true)
  assert.equal(l.observability, "MODEL_INFERRED")
  assert.equal(l.commercialUse, "PROHIBITED")
  assert.match(l.method, /free tier exposes no live match stats/i)
})

test("a synthetic scoreline is prohibited from commercial export", () => {
  const l = scoreLineage(fixture({ dataState: "SYNTHETIC_DEMO" }), false)
  assert.equal(l.dataState, "SYNTHETIC_DEMO")
  assert.equal(l.commercialUse, "PROHIBITED")
})

/* ------------------------------------------------------------------ */
/* Integration point reconciliation                                    */
/* ------------------------------------------------------------------ */

test("buildMatchLineage reconciles flat tags and fieldIds from lineage", () => {
  const res = buildMatchLineage(
    { fixture: fixture(), pulse: [goal], stats: [stat], winProbability: winProb },
    true,
  )
  // Score + winprob keys present.
  assert.ok(res.lineage[SCORE_FIELD_ID])
  assert.ok(res.lineage[WINPROB_FIELD_ID])
  // Each pulse event has a fact key AND a minute key.
  assert.ok(res.lineage["pulse.f1-g-home-0"])
  assert.ok(res.lineage["pulse.f1-g-home-0.minute"])
  // Flat tags on the returned objects mirror the lineage.
  assert.equal(res.pulse[0].fieldId, "pulse.f1-g-home-0")
  assert.equal(res.pulse[0].observability, "PROVIDER_REPORTED")
  assert.equal(res.stats[0].fieldId, "stats.possession")
  assert.equal(res.stats[0].observability, "MODEL_INFERRED")
  assert.equal(res.winProbability.observability, "DERIVED")
})

/* ------------------------------------------------------------------ */
/* Coverage grouping over match facets                                 */
/* ------------------------------------------------------------------ */

test("match lineage rolls up into distinct coverage facets", () => {
  const { lineage } = buildMatchLineage(
    { fixture: fixture(), pulse: [goal], stats: [stat], winProbability: winProb },
    true,
  )
  const rows = computeCoverage(lineage)
  const facets = rows.map((r) => r.facet)
  assert.ok(facets.includes("score"))
  assert.ok(facets.includes("pulse"))
  assert.ok(facets.includes("stats"))
  assert.ok(facets.includes("winprob"))

  // The pulse facet mixes a real fact with an unavailable minute, so its
  // weakest-wins origin is UNAVAILABLE.
  const pulse = rows.find((r) => r.facet === "pulse")!
  assert.equal(pulse.observability, "UNAVAILABLE")
})

test("facetOf derives the match facet from the dotted fieldId", () => {
  assert.equal(facetOf("pulse.f1-g-home-0.minute"), "pulse")
  assert.equal(facetOf(SCORE_FIELD_ID), "score")
  assert.equal(facetOf(WINPROB_FIELD_ID), "winprob")
})

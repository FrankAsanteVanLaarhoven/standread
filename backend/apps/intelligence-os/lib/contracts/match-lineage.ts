/**
 * Match-object lineage.
 * ---------------------
 * Brings the Reality Engine's match-domain objects (scoreline, pulse events,
 * in-play stats, win probability) into the SAME epistemic system the dossiers
 * use — FieldLineage + invariants + coverage — so every value in the Match
 * Theatre is inspectable in the evidence drawer and rolls up into a Match
 * Evidence Coverage panel.
 *
 * The central honesty move is the GOAL split: a real goal's FACT (that it was
 * scored) is PROVIDER_REPORTED / REAL_DATA because the scoreline is official,
 * while its MINUTE is a SEPARATE field marked UNAVAILABLE (the free tier does
 * not expose it). This replaces the old contradictory `DERIVED` + `REAL_DATA`
 * tag that conflated a real fact with its unavailable detail.
 *
 * Pure and dependency-free apart from the canonical `buildLineage` (imported
 * with a `.ts` specifier so `node --test` can run it without a bundler).
 */
import type { DataState, Fixture, InPlayStat, LineageMap, MatchPulseEvent, Observability, WinProbability } from "@/lib/contracts"
import type { FieldLineage, Provenance } from "@/lib/contracts"
import { assertContainerNonStrengthening, buildLineage, safeContainerPosture } from "./invariants.ts"

/** Stable fieldId for the scoreline. */
export const SCORE_FIELD_ID = "score.line"
/** Stable fieldId for the win-probability estimate. */
export const WINPROB_FIELD_ID = "winprob.line"

/* ------------------------------------------------------------------ */
/* Provenance (pure, local — no server context import)                 */
/* ------------------------------------------------------------------ */

/** The match feed provenance (a real third-party fixture feed). */
function feedProvenance(): Provenance {
  return {
    sourceId: "thesportsdb",
    sourceName: "TheSportsDB (fixture feed)",
    assertedAt: new Date().toISOString(),
    independentLineages: 1,
    protected: false,
    warnings: [],
  }
}

/** The model stand-in provenance (declares 0 independent lineages). */
function modelProvenance(name = "NQ·FIN match model"): Provenance {
  return {
    sourceId: "nqfin-model",
    sourceName: name,
    assertedAt: new Date().toISOString(),
    independentLineages: 0,
    protected: false,
    warnings: ["Model estimate — not an observed value."],
  }
}

/* ------------------------------------------------------------------ */
/* Field-level builders                                                */
/* ------------------------------------------------------------------ */

/** Lineage for the current scoreline. */
export function scoreLineage(f: Fixture, real: boolean): FieldLineage {
  const display = `${f.home.short} ${f.scoreProjection.home}–${f.scoreProjection.away} ${f.away.short}`
  if (real) {
    const planned = f.state === "pre"
    return buildLineage({
      fieldId: SCORE_FIELD_ID,
      label: "Scoreline",
      valueDisplay: planned ? `${f.home.short} vs ${f.away.short} (not started)` : display,
      observability: "PROVIDER_REPORTED",
      confidence: f.scoreProjection.confidence,
      dataState: planned ? "PLANNED" : "REAL_DATA",
      family: "PUBLIC_RECORDS",
      method: planned
        ? "Scheduled fixture from the provider — no score yet."
        : "Official scoreline read from the fixture feed.",
      provenance: [feedProvenance()],
    })
  }
  return buildLineage({
    fieldId: SCORE_FIELD_ID,
    label: "Scoreline",
    valueDisplay: display,
    observability: "MODEL_INFERRED",
    confidence: "UNVERIFIABLE",
    dataState: "SYNTHETIC_DEMO",
    family: "EDITORIAL_OBSERVATIONS",
    method: "Synthetic demonstration scoreline.",
    provenance: [modelProvenance()],
    warnings: ["Synthetic fixture — scoreline is illustrative, not a real result."],
  })
}

/** Lineage for a pulse event's FACT (that the beat occurred). */
export function pulseFactLineage(e: MatchPulseEvent, f: Fixture, real: boolean): FieldLineage {
  const fieldId = `pulse.${e.id}`
  if (real) {
    const planned = f.state === "pre"
    return buildLineage({
      fieldId,
      label: e.label,
      valueDisplay: e.label,
      observability: "PROVIDER_REPORTED",
      confidence: "PARTIALLY_CORROBORATED",
      dataState: planned ? "PLANNED" : "REAL_DATA",
      family: "PUBLIC_RECORDS",
      method:
        e.type === "GOAL"
          ? "The goal is implied by the official scoreline (the fact is real; see the minute field for timing)."
          : "Beat derived from the official fixture state / scoreline.",
      provenance: [feedProvenance()],
    })
  }
  return buildLineage({
    fieldId,
    label: e.label,
    valueDisplay: e.label,
    observability: "MODEL_INFERRED",
    confidence: "UNVERIFIABLE",
    dataState: "SYNTHETIC_DEMO",
    family: "EDITORIAL_OBSERVATIONS",
    method: "Synthetic demonstration beat.",
    provenance: [modelProvenance()],
    warnings: ["Synthetic fixture — beat is illustrative."],
  })
}

/**
 * Lineage for a pulse event's MINUTE — a SEPARATE field from the fact. On the
 * real free tier the exact minute of a goal is not exposed, so it is honestly
 * UNAVAILABLE; structural beats (kick-off, half-time, full-time) do carry a
 * known provider-reported minute.
 */
export function pulseMinuteLineage(e: MatchPulseEvent, f: Fixture, real: boolean): FieldLineage {
  const fieldId = `pulse.${e.id}.minute`
  const label = `${e.label} · minute`
  const known = e.minute !== null

  if (real && known) {
    return buildLineage({
      fieldId,
      label,
      valueDisplay: `${e.minute}'`,
      observability: "PROVIDER_REPORTED",
      confidence: "PARTIALLY_CORROBORATED",
      dataState: f.state === "pre" ? "PLANNED" : "REAL_DATA",
      family: "PUBLIC_RECORDS",
      method: "Clock minute supplied by the fixture feed for this structural beat.",
      provenance: [feedProvenance()],
    })
  }
  if (real && !known) {
    return buildLineage({
      fieldId,
      label,
      valueDisplay: "Unavailable",
      observability: "UNAVAILABLE",
      confidence: "UNVERIFIABLE",
      dataState: "UNAVAILABLE",
      family: "EDITORIAL_OBSERVATIONS",
      method: "The free tier does not expose the exact minute for this event.",
      provenance: [],
      warnings: [
        "Exact minute unavailable on the free tier — wire a premium timeline (Opta / Sportradar) for observed minutes.",
      ],
    })
  }
  // Synthetic: the minute is fabricated for the demo.
  return buildLineage({
    fieldId,
    label,
    valueDisplay: known ? `${e.minute}'` : "—",
    observability: "MODEL_INFERRED",
    confidence: "UNVERIFIABLE",
    dataState: "SYNTHETIC_DEMO",
    family: "EDITORIAL_OBSERVATIONS",
    method: "Synthetic demonstration minute.",
    provenance: [modelProvenance()],
    warnings: ["Synthetic fixture — minute is illustrative."],
  })
}

/**
 * Lineage for an in-play stat. Even in a real match the free tier does NOT
 * expose possession/shots/corners/cards, so these are model estimates with no
 * observed input for the field itself — MODEL_INFERRED, demonstration-only.
 */
export function statLineage(s: InPlayStat, real: boolean): FieldLineage {
  return buildLineage({
    fieldId: `stats.${s.key}`,
    label: s.label,
    valueDisplay: `${s.home}${s.unit} – ${s.away}${s.unit}`,
    observability: "MODEL_INFERRED",
    confidence: "UNVERIFIABLE",
    dataState: "SYNTHETIC_DEMO",
    family: "EDITORIAL_OBSERVATIONS",
    method: real
      ? "Modelled in-play stat — the free tier exposes no live match stats. Wire Opta / Sportradar for observed values."
      : "Synthetic demonstration stat.",
    provenance: [modelProvenance()],
    inputs: real ? ["Fixture id", "Official scoreline"] : ["Synthetic fixture"],
    warnings: [
      real
        ? "No free source exposes in-play stats — value is a transparent estimate."
        : "Synthetic fixture — stat is illustrative.",
    ],
  })
}

/**
 * Lineage for the three-way win probability. A probability is never an
 * observed fact, so it is always demonstration-only (SYNTHETIC_DEMO). In a
 * real match it is DERIVED (computed from the real scoreline + clock); in a
 * synthetic match it is MODEL_INFERRED.
 */
export function winProbabilityLineage(w: WinProbability, real: boolean): FieldLineage {
  return buildLineage({
    fieldId: WINPROB_FIELD_ID,
    label: "Win probability",
    valueDisplay: `H ${(w.home * 100).toFixed(0)}% · D ${(w.draw * 100).toFixed(0)}% · A ${(w.away * 100).toFixed(0)}%`,
    observability: real ? "DERIVED" : "MODEL_INFERRED",
    confidence: "UNVERIFIABLE",
    dataState: "SYNTHETIC_DEMO",
    family: "EDITORIAL_OBSERVATIONS",
    method: w.method,
    provenance: [modelProvenance("NQ·FIN win-probability model")],
    inputs: real ? ["Real scoreline", "Match clock"] : ["Synthetic fixture"],
    warnings: ["Model estimate — never a bookmaker price."],
  })
}

/* ------------------------------------------------------------------ */
/* Single integration point                                            */
/* ------------------------------------------------------------------ */

type TheatreCore = {
  fixture: Fixture
  pulse: MatchPulseEvent[]
  stats: InPlayStat[]
  winProbability: WinProbability
}

export interface MatchLineageResult {
  lineage: LineageMap
  pulse: MatchPulseEvent[]
  stats: InPlayStat[]
  winProbability: WinProbability
  /** Weakest-wins aggregate posture the match may honestly advertise (never
   *  stronger than any constituent field). */
  posture: { observability: Observability; dataState: DataState }
}

/**
 * Assemble the full per-match LineageMap and reconcile each object's flat
 * `observability`/`dataState`/`fieldId` FROM its lineage, so the rendered tags
 * and the evidence drawer can never disagree. This is the ONLY place match
 * epistemic state is decided — both providers route through it.
 */
export function buildMatchLineage(theatre: TheatreCore, real: boolean): MatchLineageResult {
  const lineage: LineageMap = {}
  const add = (l: FieldLineage) => {
    lineage[l.fieldId] = l
  }

  add(scoreLineage(theatre.fixture, real))

  const pulse = theatre.pulse.map((e) => {
    const fact = pulseFactLineage(e, theatre.fixture, real)
    add(fact)
    add(pulseMinuteLineage(e, theatre.fixture, real))
    return { ...e, fieldId: fact.fieldId, observability: fact.observability, dataState: fact.dataState }
  })

  const stats = theatre.stats.map((s) => {
    const l = statLineage(s, real)
    add(l)
    return { ...s, fieldId: l.fieldId, observability: l.observability, dataState: l.dataState }
  })

  const wp = winProbabilityLineage(theatre.winProbability, real)
  add(wp)
  const winProbability = { ...theatre.winProbability, observability: wp.observability, dataState: wp.dataState }

  // Container non-strengthening (frozen invariant): the aggregate posture a
  // match may advertise about itself is weakest-wins over its fields — it can
  // NEVER present as more observed/live than its least-observed field. We
  // compute the safe posture and assert it in dev so the composition path is
  // guarded against a regression that lets a "live" match strengthen a field.
  const fields = Object.values(lineage)
  const posture = safeContainerPosture(fields)
  if (process.env.NODE_ENV !== "production") {
    assertContainerNonStrengthening({ label: `match:${theatre.fixture.fixtureId}`, ...posture }, fields)
  }

  return { lineage, pulse, stats, winProbability, posture }
}

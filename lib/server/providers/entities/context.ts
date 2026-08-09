/**
 * Facet-provider shared context & utilities.
 * -----------------------------------------
 * The entities provider is split into nine pure "facet" builders (identity,
 * roster, performance, contract, valuation, representation, rights,
 * immigration, commercial). Each receives the same {@link FacetContext} of raw
 * upstream records and returns a {@link FacetResult}: the typed data slice PLUS
 * the field-level lineage that makes every value defensible.
 *
 * This is where provenance discipline is enforced: a facet cannot emit a value
 * without also emitting the FieldLineage that explains it.
 */
import type {
  ConfidenceState,
  DataState,
  EntityKind,
  EvidenceFamily,
  FieldLineage,
  MoneyEstimate,
  Observability,
  Positioning,
  Provenance,
} from "@/lib/contracts"
import { buildLineage } from "@/lib/contracts/invariants"

// Same resolution as lib/server/providers/thesportsdb.ts: a configured key when
// one is present, the free community key otherwise. Previously the key was
// hardcoded here, so a deployment that set THESPORTSDB_API_KEY still issued
// every dossier lookup against the shared free tier and its rate limit.
const API_KEY = process.env.THESPORTSDB_API_KEY?.trim() || "3" // "3" = free community key
export const BASE = `https://www.thesportsdb.com/api/v1/json/${API_KEY}`

/* ------------------------------------------------------------------ */
/* Raw upstream shapes (TheSportsDB free tier)                         */
/* ------------------------------------------------------------------ */

export interface RawTeam {
  idTeam: string
  strTeam: string
  strBadge?: string | null
  strLogo?: string | null
  strEquipment?: string | null
  strCountry?: string | null
  strLeague?: string | null
  intFormedYear?: string | null
  strStadium?: string | null
  intStadiumCapacity?: string | null
  strDescriptionEN?: string | null
  strWebsite?: string | null
  strFacebook?: string | null
  strTwitter?: string | null
  strInstagram?: string | null
}

export interface RawPlayer {
  idPlayer: string
  idTeam?: string | null
  strPlayer: string
  strTeam?: string | null
  strThumb?: string | null
  strCutout?: string | null
  strNationality?: string | null
  strPosition?: string | null
  strSide?: string | null
  dateBorn?: string | null
  strBirthLocation?: string | null
  strHeight?: string | null
  strWeight?: string | null
  strSigning?: string | null
  strWage?: string | null
  strDescriptionEN?: string | null
  strFacebook?: string | null
  strTwitter?: string | null
  strInstagram?: string | null
  strWebsite?: string | null
}

/** Everything a facet builder needs, fetched once by the orchestrator. */
export interface FacetContext {
  team?: RawTeam
  person?: RawPlayer
  squad: RawPlayer[]
  /** Country of the person's club — needed for immigration modelling. */
  clubCountry: string | null
}

/** A facet's output: the data slice plus the lineage that explains it. */
export interface FacetResult<T> {
  data: T
  lineage: FieldLineage[]
}

/* ------------------------------------------------------------------ */
/* Deterministic modelling helpers                                     */
/* ------------------------------------------------------------------ */

export function seeded(seed: string, salt: number): number {
  let h = 2166136261 ^ salt
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 100000) / 100000
}

export function fmtMoney(amount: number, currency = "EUR"): string {
  const sym = currency === "EUR" ? "€" : currency === "GBP" ? "£" : currency === "USD" ? "$" : ""
  if (amount >= 1_000_000_000) return `${sym}${(amount / 1_000_000_000).toFixed(2)}B`
  if (amount >= 1_000_000) return `${sym}${(amount / 1_000_000).toFixed(1)}M`
  if (amount >= 1_000) return `${sym}${(amount / 1_000).toFixed(0)}K`
  return `${sym}${amount.toFixed(0)}`
}

export function ageFrom(dob: string | null | undefined): number | null {
  if (!dob) return null
  const t = Date.parse(dob)
  if (!Number.isFinite(t)) return null
  return Math.floor((Date.now() - t) / (365.25 * 24 * 3600 * 1000))
}

export function pick<T>(seed: string, salt: number, arr: T[]): T {
  return arr[Math.floor(seeded(seed, salt) * arr.length) % arr.length]
}

export const STAFF_KINDS: EntityKind[] = ["manager", "coach", "physio", "scout", "agent"]

/** Classify a role string into an entity kind. Staff vs player is real. */
export function roleToKind(role: string): EntityKind {
  const r = role.toLowerCase()
  if (/manager|head coach/.test(r)) return "manager"
  if (/physio|physiotherap|medical|doctor/.test(r)) return "physio"
  if (/scout|recruit/.test(r)) return "scout"
  if (/coach|analyst|trainer|fitness|director|assistant|goalkeeping/.test(r)) return "coach"
  return "player"
}

export function isPlayerRole(role: string | null | undefined): boolean {
  return roleToKind(role ?? "") === "player"
}

/** Normalised pitch marker for a position (attacking to the right). */
export function positionMarker(role: string): { x: number; y: number } {
  const r = role.toLowerCase()
  const w = (base: number, spread: number, seed: number) => 0.5 + (seeded(role, seed) - 0.5) * spread + base
  if (/goalkeep|goalie/.test(r)) return { x: 0.07, y: 0.5 }
  if (/right-back|right back|rb\b/.test(r)) return { x: 0.28, y: 0.85 }
  if (/left-back|left back|lb\b/.test(r)) return { x: 0.28, y: 0.15 }
  if (/wing-back|wingback/.test(r)) return { x: 0.34, y: /left/.test(r) ? 0.13 : 0.87 }
  if (/centre-back|center-back|central defender|defender|cb\b/.test(r)) return { x: 0.24, y: w(0, 0.34, 3) }
  if (/defensive midfield|holding/.test(r)) return { x: 0.42, y: w(0, 0.3, 5) }
  if (/attacking midfield/.test(r)) return { x: 0.64, y: w(0, 0.3, 7) }
  if (/central midfield|midfield|midfielder/.test(r)) return { x: 0.52, y: w(0, 0.34, 9) }
  if (/right winger|right wing/.test(r)) return { x: 0.74, y: 0.86 }
  if (/left winger|left wing/.test(r)) return { x: 0.74, y: 0.14 }
  if (/winger/.test(r)) return { x: 0.74, y: /left/.test(r) ? 0.16 : 0.84 }
  if (/forward|striker|centre-forward|center-forward|attacker/.test(r)) return { x: 0.84, y: w(0, 0.22, 11) }
  return { x: 0.5, y: 0.5 }
}

export function footFrom(side: string | null | undefined): Positioning["foot"] {
  const s = (side ?? "").toLowerCase()
  if (s.includes("left") && s.includes("right")) return "both"
  if (s.includes("left")) return "left"
  if (s.includes("right")) return "right"
  return "unknown"
}

/* ------------------------------------------------------------------ */
/* Provenance & lineage construction helpers                           */
/* ------------------------------------------------------------------ */

/** A provenance entry for the TheSportsDB free tier. */
export function tsdbProvenance(kind: "team" | "player", warnings: string[] = []): Provenance {
  return {
    sourceId: "thesportsdb",
    sourceName: `TheSportsDB (${kind} record)`,
    assertedAt: new Date().toISOString(),
    independentLineages: 1,
    protected: false,
    warnings,
  }
}

/** A provenance entry standing in for the model itself (modelled values). */
export function modelProvenance(name: string, warnings: string[] = []): Provenance {
  return {
    sourceId: "nqfin-model",
    sourceName: name,
    assertedAt: new Date().toISOString(),
    independentLineages: 0,
    protected: false,
    warnings: warnings.length ? warnings : ["Model estimate — not an observed value."],
  }
}

/** Compact FieldLineage builder. */
export function lineage(input: {
  fieldId: string
  label: string
  valueDisplay: string
  observability: Observability
  confidence: ConfidenceState
  dataState: DataState
  family: EvidenceFamily
  method: string
  provenance: Provenance[]
  inputs?: string[]
  warnings?: string[]
  redacted?: boolean
}): FieldLineage {
  // Delegates to the canonical constructor (posture derivation + confidence
  // clamping live in one place, shared with the match-object builders).
  return buildLineage(input)
}

/**
 * Shorthand for a REAL field sourced from TheSportsDB. TheSportsDB is a
 * third-party provider, so the origin is PROVIDER_REPORTED — NOT directly
 * observed by NQ·FIN — and a single provider record is at most
 * PARTIALLY_CORROBORATED (it cannot corroborate itself).
 */
export function realLineage(
  fieldId: string,
  label: string,
  valueDisplay: string,
  source: "team" | "player",
  extra?: Partial<Pick<FieldLineage, "family" | "confidence" | "method" | "warnings" | "observability">>,
): FieldLineage {
  return lineage({
    fieldId,
    label,
    valueDisplay,
    observability: extra?.observability ?? "PROVIDER_REPORTED",
    confidence: extra?.confidence ?? "PARTIALLY_CORROBORATED",
    dataState: "REAL_DATA",
    family: extra?.family ?? "PUBLIC_RECORDS",
    method: extra?.method ?? "Read directly from the provider record.",
    provenance: [tsdbProvenance(source)],
    warnings: extra?.warnings ?? [],
  })
}

/**
 * Shorthand for a modelled field with declared inputs. Pass observability
 * DERIVED when the estimate is computed from at least one real observed input
 * (e.g. a valuation from real stadium capacity); leave it MODEL_INFERRED (the
 * default) for a purely heuristic value with no observed input of its own.
 */
export function modelLineage(
  fieldId: string,
  label: string,
  valueDisplay: string,
  method: string,
  inputs: string[],
  extra?: Partial<Pick<FieldLineage, "family" | "confidence" | "warnings" | "observability">>,
): FieldLineage {
  return lineage({
    fieldId,
    label,
    valueDisplay,
    observability: extra?.observability ?? "MODEL_INFERRED",
    confidence: extra?.confidence ?? "UNVERIFIABLE",
    dataState: "SYNTHETIC_DEMO",
    family: extra?.family ?? "EDITORIAL_OBSERVATIONS",
    method,
    provenance: [modelProvenance("NQ·FIN estimation model")],
    inputs,
    warnings: extra?.warnings ?? ["No free source exposes this field — value is a transparent estimate."],
  })
}

/**
 * Shorthand for a field we cannot back with any connected source. Emitting an
 * UNAVAILABLE lineage (instead of silently omitting the field) keeps the
 * "Why do we believe this?" answer honest: there is no source yet.
 */
export function unavailableLineage(
  fieldId: string,
  label: string,
  reason: string,
): FieldLineage {
  return lineage({
    fieldId,
    label,
    valueDisplay: "Unavailable",
    observability: "UNAVAILABLE",
    confidence: "UNVERIFIABLE",
    dataState: "UNAVAILABLE",
    family: "EDITORIAL_OBSERVATIONS",
    method: reason,
    provenance: [],
    warnings: ["No reliable source currently connected for this field."],
  })
}

export function brandChannels(x: {
  strTwitter?: string | null
  strInstagram?: string | null
  strFacebook?: string | null
  strWebsite?: string | null
}) {
  const out: { platform: "x" | "instagram" | "facebook" | "website"; handle: string; url: string }[] = []
  const clean = (u: string) => (u.startsWith("http") ? u : `https://${u}`)
  const handle = (u: string) => u.replace(/\/$/, "").split("/").filter(Boolean).pop() ?? u
  if (x.strTwitter) out.push({ platform: "x", handle: handle(x.strTwitter), url: clean(x.strTwitter) })
  if (x.strInstagram) out.push({ platform: "instagram", handle: handle(x.strInstagram), url: clean(x.strInstagram) })
  if (x.strFacebook) out.push({ platform: "facebook", handle: handle(x.strFacebook), url: clean(x.strFacebook) })
  if (x.strWebsite) out.push({ platform: "website", handle: handle(x.strWebsite), url: clean(x.strWebsite) })
  return out
}

/** Personal market-value estimate reused across facets (contract clause etc.). */
export function estimatePlayerValueAmount(p: RawPlayer): number {
  const age = ageFrom(p.dateBorn) ?? 26
  const posBoost = /forward|striker|winger|attacking/i.test(p.strPosition ?? "")
    ? 1.35
    : /midfield/i.test(p.strPosition ?? "")
      ? 1.1
      : /back|defender/i.test(p.strPosition ?? "")
        ? 0.9
        : /goalkeep/i.test(p.strPosition ?? "")
          ? 0.7
          : 1
  const prime = age <= 20 ? 0.7 : age <= 24 ? 1.25 : age <= 28 ? 1.4 : age <= 31 ? 1.0 : 0.5
  const base = 6_000_000 + seeded(p.idPlayer, 1) * 55_000_000
  return Math.round((base * posBoost * prime) / 500_000) * 500_000
}

export function moneyEstimate(
  amount: number,
  method: string,
  suffix = "",
  observability: Observability = "MODEL_INFERRED",
): MoneyEstimate {
  return {
    amount,
    currency: "EUR",
    display: fmtMoney(amount) + suffix,
    asOf: new Date().toISOString().slice(0, 10),
    method,
    observability,
    dataState: "SYNTHETIC_DEMO",
  }
}

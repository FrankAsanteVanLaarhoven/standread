/**
 * NQ·FIN Reality Engine — Typed Contracts
 * ----------------------------------------
 * Single source of truth for every object the interface can render.
 *
 * CORE PRINCIPLE (see product brief):
 *   Nothing visible in the UI should be presented as factual unless it is
 *   tagged with a DataState. The UI must always know whether a datum is
 *   REAL_DATA, SYNTHETIC_DEMO, UNAVAILABLE or PLANNED.
 *
 * These schemas are the wire contract between `apps/public-web` (this app)
 * and the NQ·FIN backend. The synthetic repository fulfils them today; the
 * live repository will fulfil the exact same shapes tomorrow. No component
 * should need to change when the data source flips from demo to live.
 */

import { z } from "zod"

/* ------------------------------------------------------------------ */
/* Data provenance primitives                                          */
/* ------------------------------------------------------------------ */

/** Whether a rendered datum is real, demo, missing, or not yet built. */
/**
 * How real a value is.
 *
 * `STALE_REAL_DATA` is a real observation the provider is no longer confirming:
 * the last thing a live source actually said, served on after that source
 * stopped answering. It is weaker than `REAL_DATA` and stronger than
 * `SYNTHETIC_DEMO`, and the ordering is enforced — see `DATASTATE_RANK` in
 * `./invariants.ts`.
 *
 * It may only be built from a value that was previously real, carrying that
 * observation's own provenance and the time the provider last answered. It is
 * never constructible from synthetic data or from an empty cache: "stale" is a
 * claim about something that was once true, and manufacturing one from nothing
 * is precisely the fabrication this vocabulary exists to prevent.
 */
export const DataState = z.enum([
  "REAL_DATA",
  "STALE_REAL_DATA",
  "SYNTHETIC_DEMO",
  "UNAVAILABLE",
  "PLANNED",
])
export type DataState = z.infer<typeof DataState>

/**
 * Semantic corroboration state. We deliberately avoid raw probability
 * numbers unless the math is defensible (inputs, calibration, aggregation,
 * independence, uncertainty, evaluation). Until then, use these states.
 */
export const ConfidenceState = z.enum([
  "UNVERIFIABLE",
  "CONTESTED",
  "PARTIALLY_CORROBORATED",
  "CORROBORATED",
  "OFFICIALLY_CONFIRMED",
])
export type ConfidenceState = z.infer<typeof ConfidenceState>

/**
 * How defensible a value's origin is — a graded epistemic vocabulary ordered
 * strongest → weakest. The first four are the OBSERVED tier (a source stands
 * behind the value); the next two are the DERIVED tier (we computed or guessed
 * it); UNAVAILABLE means no source is connected at all.
 *
 *  - DIRECTLY_OBSERVED     — NQ·FIN itself measured it (own sensor/feed).
 *  - OFFICIAL_RECORD       — an authoritative registry/governing body states it.
 *  - PROVIDER_REPORTED     — a third-party data provider reports it (not us).
 *  - EDITORIALLY_CONFIRMED — confirmed by editorial review of public sources.
 *  - DERIVED               — calculated from observed data by a documented,
 *                            reproducible method (still an estimate, not fact).
 *  - MODEL_INFERRED        — produced by a model with no observed input for the
 *                            field itself (the weakest, purely heuristic).
 *  - UNAVAILABLE           — no reliable source currently connected.
 */
export const Observability = z.enum([
  "DIRECTLY_OBSERVED",
  "OFFICIAL_RECORD",
  "PROVIDER_REPORTED",
  "EDITORIALLY_CONFIRMED",
  "DERIVED",
  "MODEL_INFERRED",
  "UNAVAILABLE",
])
export type Observability = z.infer<typeof Observability>

/** The subset of observability states where a source stands behind the value. */
export const OBSERVED_TIER: readonly Observability[] = [
  "DIRECTLY_OBSERVED",
  "OFFICIAL_RECORD",
  "PROVIDER_REPORTED",
  "EDITORIALLY_CONFIRMED",
]
/** True when a source (not a model) stands behind the value. */
export function isObservedTier(o: Observability): boolean {
  return OBSERVED_TIER.includes(o)
}

/**
 * Machine-readable method posture. Lets exports/reports refuse to present a
 * demonstration value as if it were a measured or production-grade figure.
 */
export const MethodState = z.enum(["MEASURED", "DERIVED_ESTIMATE", "DEMONSTRATION_ONLY"])
export type MethodState = z.infer<typeof MethodState>

/** Whether a value may be used commercially / leave the app in a report. */
export const CommercialUse = z.enum(["PERMITTED", "PROHIBITED"])
export type CommercialUse = z.infer<typeof CommercialUse>

/** Broadcast / data rights posture for an object. */
export const RightsState = z.enum(["LICENSED", "RESTRICTED", "UNLICENSED", "UNKNOWN"])
export type RightsState = z.infer<typeof RightsState>

/** A single source's assertion trail — the atom of provenance. */
export const Provenance = z.object({
  sourceId: z.string(),
  sourceName: z.string(),
  assertedAt: z.string(), // ISO or match-clock string
  /** Count of independent lineages that arrived at the same assertion. */
  independentLineages: z.number().int().nonnegative(),
  /** [from, to] validity window; null `to` means still valid. */
  validityInterval: z.tuple([z.string(), z.string().nullable()]).optional(),
  /**
   * A protected source must never be made identifiable downstream (source
   * protection). Once true it can only stay true — see invariants.ts.
   * Optional (absent ⇒ not protected) so legacy provenance literals stay valid.
   */
  protected: z.boolean().optional(),
  warnings: z.array(z.string()).default([]),
})
export type Provenance = z.infer<typeof Provenance>

/**
 * Families of evidence we are allowed to reason from today. We deliberately
 * omit invasive classes (phone records, flight manifests, financial links)
 * until ingestion, permissions, retention and legal controls exist.
 * (Defined here — not lower down — because the field-lineage registry below
 * and the investigation contracts both consume it.)
 */
export const EvidenceFamily = z.enum([
  "DOCUMENTS",
  "PUBLIC_RECORDS",
  "LICENSED_DATA",
  "SOURCE_SUBMISSIONS",
  "MATCH_EVIDENCE",
  "SOCIAL_PUBLIC_SOURCE",
  "ENTITY_RELATIONSHIPS",
  "EDITORIAL_OBSERVATIONS",
])
export type EvidenceFamily = z.infer<typeof EvidenceFamily>

/**
 * Field Lineage — the atom the "Why do we believe this?" drawer renders.
 *
 * Every inspectable fact in a dossier (a valuation, a contract clause, an
 * injury status, a sponsorship, an ownership claim, a visa posture) has a
 * `FieldLineage` keyed by a stable `fieldId`. It makes each value DEFENSIBLE:
 * you can always see how it was derived, from which sources, how observable it
 * is, and how confident we are — instead of just a bare number.
 */
export const FieldLineage = z.object({
  /** Stable key, e.g. "valuation.marketValue", "contract.until". */
  fieldId: z.string(),
  label: z.string(),
  /** Human display of the value this lineage explains. */
  valueDisplay: z.string(),
  observability: Observability,
  confidence: ConfidenceState,
  dataState: DataState,
  family: EvidenceFamily,
  /** How the value was derived — measurement or model description. */
  method: z.string(),
  /**
   * Machine-readable method posture. A SYNTHETIC_DEMO value is
   * DEMONSTRATION_ONLY, so exports can refuse to present it as real.
   * Optional (absent ⇒ DEMONSTRATION_ONLY) so legacy literals stay valid.
   */
  methodState: MethodState.optional(),
  /** Whether this value may leave the app in a report (absent ⇒ PROHIBITED). */
  commercialUse: CommercialUse.optional(),
  /** When true, the value is withheld from exports (e.g. source protection). */
  redacted: z.boolean().optional(),
  /** The source trail behind the value. */
  provenance: z.array(Provenance).default([]),
  /** Model inputs used for DERIVED values (what the estimate is built from). */
  inputs: z.array(z.string()).default([]),
  warnings: z.array(z.string()).default([]),
})
export type FieldLineage = z.infer<typeof FieldLineage>

/** A dossier's full lineage, keyed by fieldId. Parallel to the flat profile. */
export const LineageMap = z.record(z.string(), FieldLineage)
export type LineageMap = z.infer<typeof LineageMap>

/**
 * Standard envelope wrapping every payload. The `meta.dataState` is the
 * contract that lets the UI badge every surface honestly.
 */
export function envelope<T extends z.ZodTypeAny>(data: T) {
  return z.object({
    data,
    meta: z.object({
      dataState: DataState,
      asOf: z.string(), // ISO timestamp the snapshot represents
      source: z.string(), // repository / provider identifier
      notes: z.string().optional(),
    }),
  })
}
export type Envelope<T> = {
  /**
   * `null` only when `dataState` is `UNAVAILABLE`, which is a real outcome in
   * production: a provider failed and nothing real has ever been cached for
   * this domain. Callers must handle it — rendering absence is the honest
   * response, and substituting a plausible empty value here would be the
   * fabrication this envelope exists to make impossible.
   */
  data: T | null
  meta: {
    dataState: DataState
    /** When this envelope was produced. */
    asOf: string
    source: string
    notes?: string
    /**
     * When a live provider last actually answered for this data.
     *
     * Set only for `STALE_REAL_DATA`, and never rewritten to "now" because the
     * value was served now — the whole point of a stale envelope is that the
     * observation is older than the response.
     */
    lastObservedAt?: string
  }
}

/* ------------------------------------------------------------------ */
/* Match domain                                                        */
/* ------------------------------------------------------------------ */

export const FixtureState = z.enum(["pre", "live", "ht", "ft", "susp"])
export type FixtureState = z.infer<typeof FixtureState>

export const ScoreProjection = z.object({
  home: z.number().int().nonnegative(),
  away: z.number().int().nonnegative(),
  /** Semantic trust in the current score line. */
  confidence: ConfidenceState,
})
export type ScoreProjection = z.infer<typeof ScoreProjection>

export const Alert = z.object({
  id: z.string(),
  severity: z.enum(["high", "medium", "low"]),
  label: z.string(),
})
export type Alert = z.infer<typeof Alert>

export const Fixture = z.object({
  fixtureId: z.string(),
  competition: z.string(),
  // `clubId` is the upstream provider club id (TheSportsDB), used to open the
  // club dossier. Null when the source did not supply one. Additive & safe.
  home: z.object({
    id: z.string(),
    name: z.string(),
    short: z.string(),
    clubId: z.string().nullable().default(null),
    /** Published https emblem. Null when the list did not send one. */
    badge: z.string().nullable().default(null),
  }),
  away: z.object({
    id: z.string(),
    name: z.string(),
    short: z.string(),
    clubId: z.string().nullable().default(null),
    badge: z.string().nullable().default(null),
  }),
  state: FixtureState,
  /** Match clock in whole minutes. */
  clock: z.number().int().nonnegative(),
  scoreProjection: ScoreProjection,
  coverageState: ConfidenceState,
  providerCount: z.number().int().nonnegative(),
  rightsState: RightsState,
  alerts: z.array(Alert).default([]),
  /** Derived analytical signals — all DERIVED, never presented as fact. */
  signals: z.object({
    momentum: z.number().min(-1).max(1), // -1 away .. 1 home
    threat: z.number().min(0).max(1),
    observability: Observability,
  }),
  /** Layout hint for the God View graph (0..1). Presentation-only. */
  layout: z.object({ x: z.number(), y: z.number() }),
  dataState: DataState,
})
export type Fixture = z.infer<typeof Fixture>

/* ------------------------------------------------------------------ */
/* Match Theatre — the in-app live "watch" window                      */
/* ------------------------------------------------------------------ */

/**
 * A single beat in the match narrative. Type drives the icon/colour; `side`
 * says which team; `dataState`/`observability` keep provenance explicit so we
 * never present an inferred beat as an officially timed event.
 */
export const MatchPulseType = z.enum([
  "KICKOFF",
  "GOAL",
  "YELLOW",
  "RED",
  "SUB",
  "CORNER",
  "CHANCE",
  "HALFTIME",
  "FULLTIME",
  "VAR",
])
export type MatchPulseType = z.infer<typeof MatchPulseType>

export const MatchPulseEvent = z.object({
  id: z.string(),
  /** Whole-minute clock; null when the exact minute is not known. */
  minute: z.number().int().nonnegative().nullable(),
  type: MatchPulseType,
  side: z.enum(["home", "away", "neutral"]),
  label: z.string(),
  observability: Observability,
  dataState: DataState,
  /**
   * Lineage key for the event's FACT (that it happened) in the theatre's
   * LineageMap. The event's minute has its own `${fieldId}.minute` entry, so a
   * real goal (fact known, minute unknown) is modelled honestly. Set by the
   * match-lineage builder; optional so intermediate construction stays simple.
   */
  fieldId: z.string().optional(),
})
export type MatchPulseEvent = z.infer<typeof MatchPulseEvent>

/** One in-play statistic rendered as a home-vs-away comparison bar. */
export const InPlayStat = z.object({
  key: z.string(),
  label: z.string(),
  home: z.number(),
  away: z.number(),
  /** e.g. "%", "" — presentation unit. */
  unit: z.string().default(""),
  observability: Observability,
  dataState: DataState,
  /** Lineage key in the theatre's LineageMap. Set by the match-lineage builder. */
  fieldId: z.string().optional(),
})
export type InPlayStat = z.infer<typeof InPlayStat>

/**
 * Three-way match probability. Deliberately labelled as a model estimate — we
 * do NOT have a free real odds source, so this is never presented as a
 * bookmaker price. Values are fractions that sum to ~1.
 */
export const WinProbability = z.object({
  home: z.number().min(0).max(1),
  draw: z.number().min(0).max(1),
  away: z.number().min(0).max(1),
  /** Optional implied decimal odds derived from the probabilities. */
  impliedOdds: z.object({ home: z.number(), draw: z.number(), away: z.number() }),
  method: z.string(),
  observability: Observability,
  dataState: DataState,
})
export type WinProbability = z.infer<typeof WinProbability>

/** A real headline from an open news feed (RSS). Rendered in-app. */
export const NewsItem = z.object({
  id: z.string(),
  title: z.string(),
  summary: z.string(),
  source: z.string(),
  /** Canonical article URL (used for attribution; opened in-app only). */
  url: z.string(),
  publishedAt: z.string().nullable(),
  dataState: DataState,
})
export type NewsItem = z.infer<typeof NewsItem>

/** An embeddable social channel (X/Twitter timeline) shown inside the app. */
export const SocialChannel = z.object({
  platform: z.literal("x"),
  /** Handle without the leading @. */
  handle: z.string(),
  label: z.string(),
  /** Scope of the timeline: a club, the competition, or a search theme. */
  kind: z.enum(["club", "competition", "theme"]),
})
export type SocialChannel = z.infer<typeof SocialChannel>

/**
 * The complete payload for the in-app live window. Self-contained: the window
 * can render entirely from this envelope plus the embedded social config.
 */
export const MatchTheatre = z.object({
  fixture: Fixture,
  /** Chronological match beats (most-recent last). */
  pulse: z.array(MatchPulseEvent),
  /** In-play statistics for the pundit panel. */
  stats: z.array(InPlayStat),
  winProbability: WinProbability,
  /** Embeddable X timelines relevant to this fixture. */
  social: z.array(SocialChannel),
  /** Whether the operator holds broadcast rights for a real video feed. */
  broadcast: z.object({
    hasVideoRights: z.boolean(),
    note: z.string(),
    dataState: DataState,
  }),
  /**
   * Per-match evidence trail: score, each pulse event's fact + minute, each
   * stat, and the win probability, keyed by fieldId. Powers the evidence
   * drawer and the Match Evidence Coverage panel — full parity with dossiers.
   */
  lineage: LineageMap.default({}),
})
export type MatchTheatre = z.infer<typeof MatchTheatre>

/* ------------------------------------------------------------------ */
/* Entity dossiers — clubs, players, staff, agents                     */
/* ------------------------------------------------------------------ */

/**
 * Every actor in the football ecosystem. Staff roles (manager/coach/physio/
 * scout) are real and derived from squad data; `agent` is modelled because no
 * free source exposes representation.
 */
export const EntityKind = z.enum(["club", "player", "manager", "coach", "physio", "scout", "agent"])
export type EntityKind = z.infer<typeof EntityKind>

/** A lightweight pointer to another dossier (for cross-navigation & search). */
export const EntityRef = z.object({
  kind: EntityKind,
  id: z.string(),
  name: z.string(),
  /** Secondary line — role, club, or competition. */
  subtitle: z.string().default(""),
  image: z.string().nullable().default(null),
  nationality: z.string().nullable().default(null),
})
export type EntityRef = z.infer<typeof EntityRef>

/**
 * A monetary estimate. We hold NO free market-value source, so every value is
 * a transparent model estimate unless a premium provider (Transfermarkt-class)
 * is wired. `dataState` keeps that honest at the field level.
 */
export const MoneyEstimate = z.object({
  amount: z.number().nonnegative(),
  currency: z.string().default("EUR"),
  /** Human display, e.g. "€82.0M". */
  display: z.string(),
  asOf: z.string().nullable().default(null),
  method: z.string(),
  observability: Observability,
  dataState: DataState,
})
export type MoneyEstimate = z.infer<typeof MoneyEstimate>

/** Positioning: pitch role + footedness. Real where the source provides it. */
export const Positioning = z.object({
  position: z.string(),
  /** Normalised pitch marker (0..1, attacking to the right). Presentation. */
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  foot: z.enum(["left", "right", "both", "unknown"]).default("unknown"),
  shirtNumber: z.number().int().positive().nullable().default(null),
  observability: Observability,
  dataState: DataState,
})
export type Positioning = z.infer<typeof Positioning>

/** Contract & deal terms. Signing/wage are real where present; term modelled. */
export const ContractInfo = z.object({
  club: z.string().nullable(),
  since: z.string().nullable(),
  until: z.string().nullable(),
  wage: z.string().nullable(),
  releaseClause: MoneyEstimate.nullable().default(null),
  status: z.enum(["active", "expiring", "loan", "free-agent", "unknown"]).default("unknown"),
  dataState: DataState,
})
export type ContractInfo = z.infer<typeof ContractInfo>

/** One commercial arrangement: sponsor, kit deal, endorsement, royalty. */
export const CommercialDeal = z.object({
  id: z.string(),
  kind: z.enum(["shirt-sponsor", "kit-supplier", "endorsement", "royalty", "naming-rights", "broadcast"]),
  partner: z.string(),
  value: MoneyEstimate.nullable().default(null),
  term: z.string().nullable().default(null),
  dataState: DataState,
})
export type CommercialDeal = z.infer<typeof CommercialDeal>

/** Citizenship + work-authorisation. Nationality is real; visa is modelled. */
export const EligibilityInfo = z.object({
  nationality: z.string().nullable(),
  birthLocation: z.string().nullable(),
  /** Additional passports/citizenships (modelled unless sourced). */
  citizenships: z.array(z.string()).default([]),
  /** Work-permit / visa posture relative to the club's country. */
  workAuthorisation: z.object({
    status: z.enum(["domestic", "eu-freedom", "visa-required", "permit-granted", "unknown"]),
    note: z.string(),
    observability: Observability,
    dataState: DataState,
  }),
})
export type EligibilityInfo = z.infer<typeof EligibilityInfo>

/** Social/branding presence — real handles from the source. */
export const BrandChannel = z.object({
  platform: z.enum(["x", "instagram", "facebook", "website"]),
  handle: z.string(),
  url: z.string(),
})
export type BrandChannel = z.infer<typeof BrandChannel>

/** Club ownership — modelled (no free ownership-registry source). */
export const OwnershipInfo = z.object({
  owner: z.string().nullable(),
  ownershipGroup: z.string().nullable(),
  structure: z.enum(["private", "public", "member-owned", "state-linked", "unknown"]).default("unknown"),
  since: z.string().nullable().default(null),
  dataState: DataState,
})
export type OwnershipInfo = z.infer<typeof OwnershipInfo>

/** One transfer movement. Direction relative to the dossier subject. */
export const TransferRecord = z.object({
  id: z.string(),
  direction: z.enum(["in", "out", "loan-in", "loan-out"]),
  /** The other party (player for a club dossier; club for a player dossier). */
  counterparty: z.string(),
  counterpartyRef: EntityRef.nullable().default(null),
  season: z.string().nullable(),
  fee: MoneyEstimate.nullable().default(null),
  dataState: DataState,
})
export type TransferRecord = z.infer<typeof TransferRecord>

/** A single injury episode — modelled unless a medical source is licensed. */
export const InjuryRecord = z.object({
  id: z.string(),
  description: z.string(),
  since: z.string().nullable(),
  expectedReturn: z.string().nullable().default(null),
  dataState: DataState,
})
export type InjuryRecord = z.infer<typeof InjuryRecord>

/** On-pitch performance summary. Availability real-ish; counts modelled. */
export const PerformanceInfo = z.object({
  season: z.string().nullable(),
  appearances: z.number().int().nonnegative().nullable(),
  goals: z.number().int().nonnegative().nullable(),
  assists: z.number().int().nonnegative().nullable(),
  minutes: z.number().int().nonnegative().nullable(),
  availability: z.enum(["available", "doubt", "injured", "suspended", "unknown"]).default("unknown"),
  injuries: z.array(InjuryRecord).default([]),
  observability: Observability,
  dataState: DataState,
})
export type PerformanceInfo = z.infer<typeof PerformanceInfo>

/** A trophy / honour. REAL where the source supplies it. */
export const Honour = z.object({
  id: z.string(),
  title: z.string(),
  year: z.string().nullable(),
  dataState: DataState,
})
export type Honour = z.infer<typeof Honour>

/** One edge in an agent's representation / deal graph. */
export const DealGraphEdge = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  relation: z.enum(["represents", "negotiated", "brokered-transfer", "endorsement"]),
  label: z.string(),
  dataState: DataState,
})
export type DealGraphEdge = z.infer<typeof DealGraphEdge>

/** A person dossier: player OR staff (manager/coach/physio/scout). */
export const PersonProfile = z.object({
  kind: EntityKind, // player | manager | coach | physio | scout | agent
  id: z.string(),
  name: z.string(),
  image: z.string().nullable(),
  club: z.string().nullable(),
  clubId: z.string().nullable().default(null),
  role: z.string(), // "Right Winger", "Assistant Coach", …
  dateOfBirth: z.string().nullable(),
  age: z.number().int().nullable(),
  height: z.string().nullable(),
  weight: z.string().nullable(),
  bio: z.string().nullable(),
  positioning: Positioning.nullable(),
  marketValue: MoneyEstimate.nullable(),
  contract: ContractInfo,
  eligibility: EligibilityInfo,
  performance: PerformanceInfo.nullable().default(null),
  transferHistory: z.array(TransferRecord).default([]),
  honours: z.array(Honour).default([]),
  deals: z.array(CommercialDeal).default([]),
  brand: z.array(BrandChannel).default([]),
  /** Named representation — modelled (no free agent-data source). */
  agent: z.object({ name: z.string(), agency: z.string().nullable(), dataState: DataState }).nullable().default(null),
  /** For agent dossiers: the players this agent represents + their deal graph. */
  representedPlayers: z.array(EntityRef).default([]),
  dealGraph: z.array(DealGraphEdge).default([]),
  /** Field-level provenance registry keyed by fieldId. */
  lineage: LineageMap.default({}),
  dataState: DataState,
})
export type PersonProfile = z.infer<typeof PersonProfile>

/** A club dossier: identity + valuation + roster (players & staff) + deals. */
export const ClubProfile = z.object({
  kind: z.literal("club"),
  id: z.string(),
  name: z.string(),
  badge: z.string().nullable(),
  jersey: z.string().nullable(),
  country: z.string().nullable(),
  competition: z.string().nullable(),
  formedYear: z.string().nullable(),
  stadium: z.string().nullable(),
  stadiumCapacity: z.number().int().nullable(),
  bio: z.string().nullable(),
  clubValue: MoneyEstimate.nullable(),
  squadValue: MoneyEstimate.nullable(),
  ownership: OwnershipInfo.nullable().default(null),
  /** Roster split into on-pitch players and backroom staff. */
  players: z.array(EntityRef).default([]),
  staff: z.array(EntityRef).default([]),
  transfers: z.array(TransferRecord).default([]),
  deals: z.array(CommercialDeal).default([]),
  brand: z.array(BrandChannel).default([]),
  /** Field-level provenance registry keyed by fieldId. */
  lineage: LineageMap.default({}),
  dataState: DataState,
})
export type ClubProfile = z.infer<typeof ClubProfile>

/** Discriminated dossier envelope carried to the UI. */
export const EntityDossier = z.discriminatedUnion("kind", [
  ClubProfile,
  PersonProfile.extend({ kind: z.literal("player") }),
  PersonProfile.extend({ kind: z.literal("manager") }),
  PersonProfile.extend({ kind: z.literal("coach") }),
  PersonProfile.extend({ kind: z.literal("physio") }),
  PersonProfile.extend({ kind: z.literal("scout") }),
  PersonProfile.extend({ kind: z.literal("agent") }),
])
export type EntityDossier = z.infer<typeof EntityDossier>

/** Registry search results, grouped for the launcher UI. */
export const RegistryResults = z.object({
  query: z.string(),
  clubs: z.array(EntityRef).default([]),
  people: z.array(EntityRef).default([]),
  dataState: DataState,
})
export type RegistryResults = z.infer<typeof RegistryResults>

/* ------------------------------------------------------------------ */
/* Entity relationship graph                                           */
/* ------------------------------------------------------------------ */

/** Node kinds in the club↔player↔agent↔sponsor↔competition↔contract graph. */
export const EntityNodeKind = z.enum(["club", "player", "staff", "agent", "sponsor", "competition", "contract"])
export type EntityNodeKind = z.infer<typeof EntityNodeKind>

export const EntityGraphNode = z.object({
  id: z.string(),
  kind: EntityNodeKind,
  label: z.string(),
  sublabel: z.string().default(""),
  /** Normalised layout position (0..1). Presentation only. */
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  /** Whether this node opens a dossier, and with what kind/id. */
  dossier: EntityRef.nullable().default(null),
  /** The focus node the graph was built around. */
  primary: z.boolean().default(false),
  dataState: DataState,
})
export type EntityGraphNode = z.infer<typeof EntityGraphNode>

export const EntityGraphEdgeType = z.enum([
  "plays-for",
  "employs",
  "represented-by",
  "sponsors",
  "competes-in",
  "contracted",
  "transferred",
])
export type EntityGraphEdgeType = z.infer<typeof EntityGraphEdgeType>

/** An edge that can answer "why does this relationship exist?". */
export const EntityGraphEdge = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  type: EntityGraphEdgeType,
  label: z.string(),
  confidence: ConfidenceState,
  observability: Observability,
  dataState: DataState,
  /** The source trail behind the edge. */
  provenance: z.array(Provenance).default([]),
  method: z.string().default(""),
})
export type EntityGraphEdge = z.infer<typeof EntityGraphEdge>

export const EntityGraph = z.object({
  focus: EntityRef,
  nodes: z.array(EntityGraphNode).default([]),
  edges: z.array(EntityGraphEdge).default([]),
  dataState: DataState,
})
export type EntityGraph = z.infer<typeof EntityGraph>

/* ------------------------------------------------------------------ */
/* Ecosystem graph (God View)                                          */
/* ------------------------------------------------------------------ */

export const RelationshipType = z.enum([
  "TRANSFER",
  "INJURY",
  "SHARED_AGENT",
  "SHARED_SOURCE",
  "SHARED_PLAYER",
  "SHARED_OWNER",
  "SHARED_JOURNALIST",
  "SHARED_REFEREE",
  "SHARED_SCOUT",
  // Derivable from public fixture metadata alone: two matches in the same
  // competition. The weakest edge we draw — always flagged as metadata-derived.
  "SHARED_COMPETITION",
])
export type RelationshipType = z.infer<typeof RelationshipType>

/**
 * A graph edge. RULE: only draw an edge if NQ·FIN can state WHY it exists.
 * The `why` block is mandatory and powers the "Why are these connected?"
 * inspector.
 */
export const Relationship = z.object({
  id: z.string(),
  from: z.string(), // fixtureId
  to: z.string(), // fixtureId
  type: RelationshipType,
  why: z.object({
    statement: z.string(),
    evidence: z.array(z.string()),
    firstAssertion: z.string(),
    independentLineages: z.number().int().nonnegative(),
    validityInterval: z.tuple([z.string(), z.string().nullable()]),
    warnings: z.array(z.string()).default([]),
  }),
  dataState: DataState,
})
export type Relationship = z.infer<typeof Relationship>

export const EcosystemGraph = z.object({
  nodes: z.array(Fixture),
  edges: z.array(Relationship),
})
export type EcosystemGraph = z.infer<typeof EcosystemGraph>

/* ------------------------------------------------------------------ */
/* Evidence & the Evidence Time Machine                                */
/* ------------------------------------------------------------------ */

export const AssertionStatus = z.enum(["asserted", "corroborated", "conflict", "superseded", "confirmed", "pending"])
export type AssertionStatus = z.infer<typeof AssertionStatus>

/** One immutable assertion in an event's evolving history. */
export const EvidenceAssertion = z.object({
  id: z.string(),
  at: z.string(), // match-clock e.g. "67:14.220"
  statement: z.string(),
  status: AssertionStatus,
  provenance: Provenance,
  /** Reference to the assertion this one supersedes, if any. */
  supersedes: z.string().nullable().default(null),
})
export type EvidenceAssertion = z.infer<typeof EvidenceAssertion>

/**
 * The full lineage for one event, scrubbable through time. The "what we knew
 * as of T" view is NOT stored — it is COMPUTED on the client from `assertions`
 * by `lib/contracts/time-machine.ts#reconstructAsOf`, so scrubbing genuinely
 * replays history rather than paging through pre-baked snapshots.
 */
export const EvidenceTimeline = z.object({
  eventId: z.string(),
  fixtureId: z.string(),
  label: z.string(),
  assertions: z.array(EvidenceAssertion),
  dataState: DataState,
})
export type EvidenceTimeline = z.infer<typeof EvidenceTimeline>

/* ------------------------------------------------------------------ */
/* Decision Engine                                                     */
/* ------------------------------------------------------------------ */

export const Operation = z.object({
  id: z.string(),
  label: z.string(),
  /** Where clicking should route — never a generic page. */
  target: z.object({
    context: z.enum(["reality", "investigation", "god", "canvas"]),
    fixtureId: z.string().optional(),
    layer: z.enum(["reality", "evidence", "tactical", "intelligence", "decision"]).optional(),
    eventId: z.string().optional(),
  }),
})
export type Operation = z.infer<typeof Operation>

export const Decision = z.object({
  decisionId: z.string(),
  severity: z.enum(["high", "medium", "low"]),
  subject: z.string(),
  condition: z.string(),
  evidence: z.array(z.string()),
  whyNow: z.string(),
  confidence: ConfidenceState,
  recommendedOperation: Operation,
  permittedOperations: z.array(Operation),
  dataState: DataState,
})
export type Decision = z.infer<typeof Decision>

/* ------------------------------------------------------------------ */
/* Tactical layer                                                      */
/* ------------------------------------------------------------------ */

export const TacticalMetric = z.object({
  label: z.string(),
  home: z.number(),
  away: z.number(),
  observability: Observability,
  source: z.string(),
})
export type TacticalMetric = z.infer<typeof TacticalMetric>

export const TacticalHypothesis = z.object({
  id: z.string(),
  statement: z.string(),
  observability: z.literal("DERIVED"),
  model: z.string(),
  confidence: ConfidenceState,
  interval: z.tuple([z.string(), z.string()]),
})
export type TacticalHypothesis = z.infer<typeof TacticalHypothesis>

export const TacticalReport = z.object({
  fixtureId: z.string(),
  metrics: z.array(TacticalMetric),
  hypotheses: z.array(TacticalHypothesis),
  /** Whether a real tracking feed backs the pitch overlay. */
  trackingAvailable: z.boolean(),
  dataState: DataState,
})
export type TacticalReport = z.infer<typeof TacticalReport>

/* ------------------------------------------------------------------ */
/* Tactical Scene — freeze-frame positions, sandbox, scenarios         */
/* ------------------------------------------------------------------ */

/** How a scene's coordinates were obtained. The UI must never present a */
/** sandbox-authored position as if it were observed tracking data.      */
export const TrackingState = z.enum([
  "LIVE_TRACKING", // real optical/GPS feed, positions are OBSERVED
  "FREEZE_FRAME", // a paused real frame, still OBSERVED
  "SANDBOX", // analyst-authored, DERIVED / hypothetical
  "UNAVAILABLE", // no feed and no authored scene
])
export type TrackingState = z.infer<typeof TrackingState>

/** One player token on the pitch. Coordinates are 0..100 (x = touchline to */
/** touchline, y = goal line to goal line), rendering-independent.           */
export const PlayerToken = z.object({
  playerId: z.string(),
  teamId: z.string(),
  team: z.enum(["home", "away"]),
  shirtNumber: z.number().int().positive(),
  /** False when the lineup did not publish a squad number. Absent on older pieces, which still show the number. */
  numberPublished: z.boolean().optional(),
  displayName: z.string(),
  /**
   * An https portrait already published on a lineup row. It names the piece.
   * It is not a tracking coordinate. Rights stay UNKNOWN unless a licence is recorded.
   */
  imageRef: z.string().nullable().default(null),
  imageRights: RightsState.default("UNKNOWN"),
  role: z.enum(["GK", "DF", "MF", "FW"]),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  /** Velocity components (units/s) — only meaningful under live tracking. */
  vx: z.number().default(0),
  vy: z.number().default(0),
  /** Per-token positional confidence (observed feeds only). */
  confidence: ConfidenceState.default("UNVERIFIABLE"),
})
export type PlayerToken = z.infer<typeof PlayerToken>

export const BallToken = z.object({
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  vx: z.number().default(0),
  vy: z.number().default(0),
})
export type BallToken = z.infer<typeof BallToken>

export const TacticalScene = z.object({
  fixtureId: z.string(),
  asOf: z.string(), // match clock e.g. "67:14.220"
  period: z.enum(["1H", "2H", "ET1", "ET2", "PENS", "PRE"]).default("2H"),
  trackingState: TrackingState,
  observability: Observability, // OBSERVED for live/freeze, DERIVED for sandbox, UNAVAILABLE for no feed
  homeFormation: z.string(), // e.g. "4-3-3"
  awayFormation: z.string(),
  players: z.array(PlayerToken),
  ball: BallToken,
  /** Coverage/quality of the feed backing this scene. */
  coverage: ConfidenceState,
  source: z.string(),
  dataState: DataState,
})
export type TacticalScene = z.infer<typeof TacticalScene>

/** Editable formation templates that auto-place tokens in the sandbox. */
export const FormationTemplate = z.object({
  id: z.string(),
  name: z.string(),
  /** Relative slots in own half, x 0..50 depth, y 0..100 width. */
  slots: z.array(z.object({ role: z.enum(["GK", "DF", "MF", "FW"]), x: z.number(), y: z.number() })),
})
export type FormationTemplate = z.infer<typeof FormationTemplate>

/* ------------------------------------------------------------------ */
/* Multiview — the ephemeral Screens command centre                    */
/* ------------------------------------------------------------------ */

export const MultiviewPreset = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(4),
  z.literal(6),
  z.literal(9),
  z.literal(12),
  z.literal(16),
  z.literal(20),
])
export type MultiviewPreset = z.infer<typeof MultiviewPreset>

/** A single tile in the multiview grid. */
export const MultiviewTile = z.object({
  slot: z.number().int().nonnegative(),
  fixtureId: z.string(),
  /** Whether this tile is entitled to a live video stream vs intelligence-only. */
  streamEntitled: z.boolean().default(false),
  pinned: z.boolean().default(false),
  muted: z.boolean().default(true),
  layer: z.enum(["summary", "tactical", "evidence"]).default("summary"),
})
export type MultiviewTile = z.infer<typeof MultiviewTile>

/**
 * The multiview layout is URL-serialisable so the workspace is shareable and
 * reload-safe: ?mode=multiview&layout=9&master=fixture_123&screens=a,b,c...
 */
export const MultiviewLayout = z.object({
  preset: MultiviewPreset,
  masterFixtureId: z.string().nullable(),
  tiles: z.array(MultiviewTile),
  /** Studio entitlement: how many simultaneous live video tiles are allowed. */
  streamBudget: z.number().int().nonnegative(),
  dataState: DataState,
})
export type MultiviewLayout = z.infer<typeof MultiviewLayout>

/* ------------------------------------------------------------------ */
/* Intelligence Canvas                                                 */
/* ------------------------------------------------------------------ */

export const WidgetType = z.enum([
  "LIVE_EVENT_FEED",
  "TRANSFER_GRAPH",
  "PITCH_CONTROL",
  "RELATED_INTELLIGENCE",
  "SOURCE_LINEAGES",
  "CLAIM_TIMELINE",
  "CONTRADICTIONS",
  "PLAYER_PROFILE",
  "CLUB_CONTEXT",
  "WATCHLIST",
  "SOCIAL_SIGNALS",
  "TRACKING",
  "TACTICAL_HYPOTHESES",
  "RIGHTS",
])
export type WidgetType = z.infer<typeof WidgetType>

export const Widget = z.object({
  widgetId: z.string(),
  widgetType: WidgetType,
  title: z.string(),
  /** Master context this widget is bound to (unless detached). */
  objectContext: z.object({ fixtureId: z.string().optional(), playerId: z.string().optional() }),
  position: z.object({ x: z.number(), y: z.number() }),
  size: z.object({ w: z.number(), h: z.number() }),
  filters: z.record(z.string(), z.string()).default({}),
  asOf: z.string().nullable().default(null),
  detached: z.boolean().default(false),
  dataState: DataState,
})
export type Widget = z.infer<typeof Widget>

export const WorkspaceLayout = z.object({
  workspaceId: z.string(),
  name: z.string(),
  masterContext: z.object({ fixtureId: z.string().optional(), playerId: z.string().optional() }),
  widgets: z.array(Widget),
})
export type WorkspaceLayout = z.infer<typeof WorkspaceLayout>

/* ------------------------------------------------------------------ */
/* Investigation workspace                                             */
/* ------------------------------------------------------------------ */

// NOTE: `EvidenceFamily` is defined up top with the provenance primitives so
// both the field-lineage registry and these investigation contracts share it.

export const InvestigationFinding = z.object({
  id: z.string(),
  statement: z.string(),
  confidence: ConfidenceState,
  /** Traceable chain: finding → claims → evidence → lineage → material. */
  supportingClaimIds: z.array(z.string()),
})
export type InvestigationFinding = z.infer<typeof InvestigationFinding>

export const InvestigationClaim = z.object({
  id: z.string(),
  family: EvidenceFamily,
  statement: z.string(),
  status: AssertionStatus,
  provenance: Provenance,
})
export type InvestigationClaim = z.infer<typeof InvestigationClaim>

export const Investigation = z.object({
  caseId: z.string(),
  title: z.string(),
  subject: z.string(),
  status: z.enum(["open", "corroborating", "review", "closed"]),
  openedAt: z.string(),
  findings: z.array(InvestigationFinding),
  claims: z.array(InvestigationClaim),
  reasoningTrace: z.array(z.object({ at: z.string(), step: z.string() })),
  dataState: DataState,
})
export type Investigation = z.infer<typeof Investigation>

/* ------------------------------------------------------------------ */
/* Display helpers                                                     */
/* ------------------------------------------------------------------ */

export const DATA_STATE_META: Record<DataState, { label: string; tone: "real" | "demo" | "off" | "planned" }> = {
  REAL_DATA: { label: "Published", tone: "real" },
  // Deliberately not the "real" tone: a stale value is not a current answer.
  // "Stale" reads as a problem rather than a state, which it is.
  STALE_REAL_DATA: { label: "Stale", tone: "off" },
  SYNTHETIC_DEMO: { label: "Demo", tone: "demo" },
  UNAVAILABLE: { label: "Unavailable", tone: "off" },
  PLANNED: { label: "Planned", tone: "planned" },
}

export const OBSERVABILITY_META: Record<
  Observability,
  { label: string; definition: string; tone: "real" | "demo" | "off"; rank: number }
> = {
  DIRECTLY_OBSERVED: {
    label: "Directly observed",
    definition: "Measured first-hand by NQ·FIN from its own feed or sensor.",
    tone: "real",
    rank: 6,
  },
  OFFICIAL_RECORD: {
    label: "Official record",
    definition: "Stated by an authoritative registry or governing body.",
    tone: "real",
    rank: 5,
  },
  PROVIDER_REPORTED: {
    label: "Provider reported",
    definition: "Reported by an identified third-party data provider — not observed by NQ·FIN.",
    tone: "real",
    rank: 4,
  },
  EDITORIALLY_CONFIRMED: {
    label: "Editorially confirmed",
    definition: "Confirmed by editorial review of public sources.",
    tone: "real",
    rank: 3,
  },
  DERIVED: {
    label: "Derived",
    definition: "Calculated from observed data using a documented, reproducible method.",
    tone: "demo",
    rank: 2,
  },
  MODEL_INFERRED: {
    label: "Model inferred",
    definition: "Produced by a model with no observed input for this field — a transparent estimate.",
    tone: "demo",
    rank: 1,
  },
  UNAVAILABLE: {
    label: "Unavailable",
    definition: "No reliable source currently connected.",
    tone: "off",
    rank: 0,
  },
}

export const CONFIDENCE_META: Record<ConfidenceState, { label: string; rank: number }> = {
  UNVERIFIABLE: { label: "Unverifiable", rank: 0 },
  CONTESTED: { label: "Contested", rank: 1 },
  PARTIALLY_CORROBORATED: { label: "Partially corroborated", rank: 2 },
  CORROBORATED: { label: "Corroborated", rank: 3 },
  OFFICIALLY_CONFIRMED: { label: "Officially confirmed", rank: 4 },
}

export const TRACKING_STATE_META: Record<TrackingState, { label: string; observed: boolean; note: string }> = {
  LIVE_TRACKING: { label: "Live Tracking", observed: true, note: "Real feed — positions observed" },
  FREEZE_FRAME: { label: "Freeze Frame", observed: true, note: "Paused real frame — positions observed" },
  SANDBOX: { label: "Analyst Sandbox", observed: false, note: "Analyst-authored — hypothetical, not observed" },
  UNAVAILABLE: { label: "No Feed", observed: false, note: "No tracking feed connected" },
}

/** Canonical role rows used to auto-place a formation across a team half. */
export const FORMATION_TEMPLATES: FormationTemplate[] = [
  {
    id: "4-3-3",
    name: "4-3-3",
    slots: [
      { role: "GK", x: 5, y: 50 },
      { role: "DF", x: 20, y: 18 },
      { role: "DF", x: 18, y: 39 },
      { role: "DF", x: 18, y: 61 },
      { role: "DF", x: 20, y: 82 },
      { role: "MF", x: 34, y: 30 },
      { role: "MF", x: 32, y: 50 },
      { role: "MF", x: 34, y: 70 },
      { role: "FW", x: 46, y: 22 },
      { role: "FW", x: 48, y: 50 },
      { role: "FW", x: 46, y: 78 },
    ],
  },
  {
    id: "4-2-3-1",
    name: "4-2-3-1",
    slots: [
      { role: "GK", x: 5, y: 50 },
      { role: "DF", x: 20, y: 18 },
      { role: "DF", x: 18, y: 39 },
      { role: "DF", x: 18, y: 61 },
      { role: "DF", x: 20, y: 82 },
      { role: "MF", x: 30, y: 38 },
      { role: "MF", x: 30, y: 62 },
      { role: "MF", x: 40, y: 22 },
      { role: "MF", x: 42, y: 50 },
      { role: "MF", x: 40, y: 78 },
      { role: "FW", x: 48, y: 50 },
    ],
  },
  {
    id: "3-4-2-1",
    name: "3-4-2-1",
    slots: [
      { role: "GK", x: 5, y: 50 },
      { role: "DF", x: 19, y: 28 },
      { role: "DF", x: 17, y: 50 },
      { role: "DF", x: 19, y: 72 },
      { role: "MF", x: 32, y: 14 },
      { role: "MF", x: 30, y: 39 },
      { role: "MF", x: 30, y: 61 },
      { role: "MF", x: 32, y: 86 },
      { role: "FW", x: 42, y: 36 },
      { role: "FW", x: 42, y: 64 },
      { role: "FW", x: 48, y: 50 },
    ],
  },
  {
    id: "5-4-1",
    name: "5-4-1",
    slots: [
      { role: "GK", x: 5, y: 50 },
      { role: "DF", x: 20, y: 12 },
      { role: "DF", x: 18, y: 32 },
      { role: "DF", x: 16, y: 50 },
      { role: "DF", x: 18, y: 68 },
      { role: "DF", x: 20, y: 88 },
      { role: "MF", x: 34, y: 22 },
      { role: "MF", x: 32, y: 42 },
      { role: "MF", x: 32, y: 58 },
      { role: "MF", x: 34, y: 78 },
      { role: "FW", x: 47, y: 50 },
    ],
  },
]

export const RELATIONSHIP_META: Record<RelationshipType, { label: string; color: string }> = {
  TRANSFER: { label: "Transfer link", color: "oklch(0.88 0.25 148)" },
  INJURY: { label: "Injury signal", color: "oklch(0.72 0.2 25)" },
  SHARED_AGENT: { label: "Shared agent", color: "oklch(0.8 0.16 85)" },
  SHARED_SOURCE: { label: "Shared source", color: "oklch(0.75 0.14 200)" },
  SHARED_PLAYER: { label: "Shared player", color: "oklch(0.85 0.12 200)" },
  SHARED_OWNER: { label: "Shared owner", color: "oklch(0.78 0.16 300)" },
  SHARED_JOURNALIST: { label: "Shared journalist", color: "oklch(0.7 0.14 250)" },
  SHARED_REFEREE: { label: "Shared referee", color: "oklch(0.7 0.05 250)" },
  SHARED_SCOUT: { label: "Shared scout", color: "oklch(0.82 0.14 120)" },
  SHARED_COMPETITION: { label: "Shared competition", color: "oklch(0.6 0.03 220)" },
}

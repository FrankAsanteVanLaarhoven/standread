/**
 * What NQ-FIN can actually answer, stated honestly.
 * -------------------------------------------------
 * The UI has surfaces NQ-FIN has no endpoint for — Decisions, tactical
 * tracking, Investigations, workspace persistence, the Evidence Time Machine
 * and playback are greenfield backend domains at `4fd17ec`, not routes waiting
 * to be pointed at. This register is how the interface stays dynamic without
 * lying about them: a surface reads its capability state and renders "not built
 * yet" rather than synthetic data wearing a live badge.
 *
 * `UNAVAILABLE` entries deliberately have NO transport implementation. There is
 * nothing to call, so this layer offers nothing to call — `requireAvailable()`
 * throws instead. A stub that returned plausible data would be exactly the
 * fabrication the provenance rules exist to prevent.
 *
 * Every state below is evidenced in `nq-fin-INT0-migration-worksheet.md`.
 */

export type BackendCapabilityState = "AVAILABLE" | "PARTIAL" | "UNAVAILABLE"

export interface CapabilityRecord {
  readonly state: BackendCapabilityState
  /** Why it is not AVAILABLE. Empty for AVAILABLE. */
  readonly limitation: string
  /** Where that was established, so a future reader can re-check it. */
  readonly evidence: string
}

export const CAPABILITIES = {
  /* ---- AVAILABLE: audited, complete, safe to wire ---- */
  auth_password: {
    state: "AVAILABLE",
    limitation: "",
    evidence: "customers.py:551,608,646,701,722,761",
  },
  current_customer: { state: "AVAILABLE", limitation: "", evidence: "customers.py:812" },
  rights_decision: { state: "AVAILABLE", limitation: "", evidence: "customers.py:1188" },
  stream_reservation: { state: "AVAILABLE", limitation: "", evidence: "customers.py:1338 (atomic, tables.py:531)" },
  entity_search: { state: "AVAILABLE", limitation: "", evidence: "customer_intelligence.py:229" },
  claim_lineage: { state: "AVAILABLE", limitation: "", evidence: "customer_intelligence.py:485,539,605" },

  /* ---- PARTIAL: exists, but not enough for the surface as designed ---- */
  sessions: {
    state: "PARTIAL",
    limitation: "Login records no user agent or device id, so every session renders as an unknown device.",
    evidence: "customers.py:686-688",
  },
  membership: {
    state: "PARTIAL",
    limitation: "Upgrade requests cannot grant a tier and no approver endpoint exists; assignment is CLI-only.",
    evidence: "customers.py:1699-1703,1762; admin/cli.py:75",
  },
  entitlements: {
    state: "PARTIAL",
    limitation: "Response drops every capacity field and the permissions map is asymmetric between branches.",
    evidence: "customers.py:1152,1172-1179,1474-1482",
  },
  fixtures: {
    state: "PARTIAL",
    limitation: "List only — no filter, date window, competition filter or pagination, and no fixture-detail route.",
    evidence: "match.py:132-133; queries/wall.py:198 written but unrouted",
  },
  match_state: {
    state: "PARTIAL",
    limitation: "No score, clock, in-play stats, win probability, lineups or venue. Refused by design, not unbuilt.",
    evidence: "match.py:105",
  },
  entity_dossier: {
    state: "PARTIAL",
    limitation: "Identity and roster only. Valuation, contract, wage, sponsorship, representation and work "
      + "authorisation have no backend module and are fabricated frontend-side today.",
    evidence: "worksheet §2a; entities/valuation.ts:29",
  },
  first_assertion: {
    state: "PARTIAL",
    limitation: "Route exists but uses claim_id only for the existence check, then answers for every claim in "
      + "force — it will attribute another claim's provenance to this one.",
    evidence: "customer_intelligence.py:446,454; queries/provenance.py:167-173",
  },
  capability_vocabulary: {
    state: "PARTIAL",
    limitation: "Backend and frontend capability vocabularies share zero values, and tier names differ "
      + "(frontend 'pro' is wire 'professional'). No mapping table exists in either repo.",
    evidence: "models.py:158-166,75-78 vs lib/tiers.ts:9,25-36",
  },
  health: {
    state: "PARTIAL",
    limitation: "Single liveness probe; no per-domain provider health.",
    evidence: "app.py:134",
  },

  /* ---- UNAVAILABLE: no route, table or module. Greenfield backend work. ---- */
  decisions: {
    state: "UNAVAILABLE",
    limitation: "No route, table or module.",
    evidence: "worksheet §2b",
  },
  tactical_tracking: {
    state: "UNAVAILABLE",
    limitation: "TACTICAL_BOARD is a capability flag; no tracking data endpoint exists.",
    evidence: "models.py:163; worksheet §2b",
  },
  investigations: {
    state: "UNAVAILABLE",
    limitation: "grep for 'investigation' across the backend source returns zero hits.",
    evidence: "worksheet §2b",
  },
  workspace_persistence: {
    state: "UNAVAILABLE",
    limitation: "No persistence surface of any kind for layouts, pins, dismissals, squads or recordings.",
    evidence: "worksheet §2b",
  },
  evidence_time_machine: {
    state: "UNAVAILABLE",
    limitation: "No belief-state-at-instant endpoint. Supersession is the nearest, and answers a different question.",
    evidence: "worksheet §2b",
  },
  media_playback: {
    state: "UNAVAILABLE",
    limitation: "No manifests, DRM licences, playback URLs or CDN integration. A reservation authorises a slot; "
      + "it does not produce video.",
    evidence: "worksheet §4 — all 13 media primitives return zero across the backend source",
  },
  reports_export: {
    state: "UNAVAILABLE",
    limitation: "Reporting platform not started.",
    evidence: "ARCHITECTURE_STATUS.md:303",
  },
  watchlists_alerts: {
    state: "UNAVAILABLE",
    limitation: "No route, table or module.",
    evidence: "worksheet §2b",
  },
} as const satisfies Record<string, CapabilityRecord>

export type CapabilityName = keyof typeof CAPABILITIES

export function capabilityState(name: CapabilityName): BackendCapabilityState {
  return CAPABILITIES[name].state
}

export function isAvailable(name: CapabilityName): boolean {
  return CAPABILITIES[name].state === "AVAILABLE"
}

/** Every capability in a given state — for a status surface that lists them. */
export function capabilitiesInState(state: BackendCapabilityState): CapabilityName[] {
  return (Object.keys(CAPABILITIES) as CapabilityName[]).filter((n) => CAPABILITIES[n].state === state)
}

/**
 * Refuse to pretend.
 *
 * Called at the head of any transport function whose capability is not
 * AVAILABLE. Throwing here is the point: the alternative is a stub returning
 * shaped-but-invented data, which would enter the UI indistinguishable from a
 * real answer.
 */
export function requireAvailable(name: CapabilityName): void {
  const record = CAPABILITIES[name]
  if (record.state === "UNAVAILABLE") {
    throw new CapabilityUnavailableError(name, record.limitation, record.evidence)
  }
}

export class CapabilityUnavailableError extends Error {
  readonly code = "NQFIN_CAPABILITY_UNAVAILABLE"
  readonly capability: string
  readonly limitation: string
  readonly evidence: string

  constructor(capability: string, limitation: string, evidence: string) {
    super(`NQ-FIN has no implementation for "${capability}": ${limitation}`)
    this.name = "CapabilityUnavailableError"
    this.capability = capability
    this.limitation = limitation
    this.evidence = evidence
  }
}

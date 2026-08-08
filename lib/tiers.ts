/**
 * Tier + capability model for the platform.
 *
 * A single source of truth used by BOTH the server (to persist/validate the
 * chosen tier) and the client (to gate UI). Capabilities are additive:
 * Pro includes everything Free has, Enterprise includes everything Pro has.
 */

export type Tier = "free" | "pro" | "enterprise"

export type Role =
  | "fan"
  | "journalist"
  | "pundit"
  | "coach"
  | "analyst"
  | "researcher"
  | "governance"
  | "player"
  | "gamer"
  | "club"

/** Every gate-able capability in the app. */
export type Capability =
  | "view" // read dashboards, matches, dossiers
  | "tactical.edit" // move players/ball, draw on the board
  | "tactical.3d" // open the 3D stadium
  | "recorder" // record & replay tactical discussions
  | "intel.generate" // use the Hypothesis Intelligence Desk
  | "export" // download / print / share reports
  | "squads.save" // save custom squads & customization
  | "collaboration" // invite others / present mode
  | "api.access" // programmatic API access
  | "org.seats" // multi-seat organization management
  | "governance.tools" // integrity / audit tooling

export interface TierDef {
  id: Tier
  name: string
  tagline: string
  /** Display price; billing is scaffolded, not charged yet. */
  price: string
  priceNote: string
  capabilities: Capability[]
  highlights: string[]
  /** Best-fit roles surfaced in the UI. */
  audience: string
}

const FREE_CAPS: Capability[] = ["view"]

const PRO_CAPS: Capability[] = [
  ...FREE_CAPS,
  "tactical.edit",
  "tactical.3d",
  "recorder",
  "intel.generate",
  "export",
  "squads.save",
  "collaboration",
]

const ENTERPRISE_CAPS: Capability[] = [...PRO_CAPS, "api.access", "org.seats", "governance.tools"]

export const TIERS: Record<Tier, TierDef> = {
  free: {
    id: "free",
    name: "Supporter",
    tagline: "Unlock the full platform, view-only.",
    price: "Free",
    priceNote: "forever",
    capabilities: FREE_CAPS,
    audience: "Fans & the football-curious",
    highlights: [
      "Unlocks Reality Engine & Investigation (God View is always open)",
      "Browse all matches, dashboards & dossiers",
      "View 2D tactical boards (read-only)",
      "Follow live-style match theatre",
      "No editing, recording, or exports",
    ],
  },
  pro: {
    id: "pro",
    name: "Professional",
    tagline: "The full analyst toolkit.",
    price: "$29",
    priceNote: "per month",
    capabilities: PRO_CAPS,
    audience: "Pundits, journalists, coaches, analysts, researchers, players, gamers",
    highlights: [
      "Everything in Supporter",
      "Full 2D + 3D tactical editing",
      "Pitch recorder: record voice + replay",
      "Hypothesis Intelligence Desk",
      "Download, print & share reports",
      "Save unlimited squads & setups",
    ],
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise",
    tagline: "For clubs, media & organizations.",
    price: "Custom",
    priceNote: "contact sales",
    capabilities: ENTERPRISE_CAPS,
    audience: "Clubs, businesses & registered organizations & governance bodies",
    highlights: [
      "Everything in Professional",
      "Multi-seat organization portal",
      "Programmatic API access",
      "Governance & integrity tooling",
      "Priority support & onboarding",
    ],
  },
}

export const TIER_ORDER: Tier[] = ["free", "pro", "enterprise"]

export function tierRank(t: Tier): number {
  return TIER_ORDER.indexOf(t)
}

/** Does a tier grant a capability? */
export function can(tier: Tier, capability: Capability): boolean {
  return TIERS[tier].capabilities.includes(capability)
}

/* ------------------------------------------------------------------ */
/* Pre-signup intent questionnaire + tier recommendation engine        */
/* ------------------------------------------------------------------ */

export interface IntentAnswers {
  role: Role | null
  /** Selected use-case ids. */
  useCases: string[]
  /** Free-text "what do you want to use it for". */
  purpose: string
  orgName: string
}

export interface RoleOption {
  id: Role
  label: string
  /** The tier this role naturally maps to. */
  suggests: Tier
  hint: string
}

export const ROLE_OPTIONS: RoleOption[] = [
  { id: "fan", label: "Football fan", suggests: "free", hint: "Follow & explore" },
  { id: "gamer", label: "Gamer / creator", suggests: "pro", hint: "Build & share tactics" },
  { id: "journalist", label: "Journalist", suggests: "pro", hint: "Report & publish" },
  { id: "pundit", label: "Pundit / broadcaster", suggests: "pro", hint: "Analyze on air" },
  { id: "coach", label: "Coach / trainer", suggests: "pro", hint: "Prepare sessions" },
  { id: "analyst", label: "Performance analyst", suggests: "pro", hint: "Deep analysis" },
  { id: "researcher", label: "Researcher / academic", suggests: "pro", hint: "Study the game" },
  { id: "player", label: "Player", suggests: "pro", hint: "Learn & review" },
  { id: "governance", label: "Governance / integrity", suggests: "enterprise", hint: "Oversight & audit" },
  { id: "club", label: "Club / organization", suggests: "enterprise", hint: "Team-wide access" },
]

export interface UseCaseOption {
  id: string
  label: string
  /** Minimum tier that unlocks this use case. */
  minTier: Tier
}

export const USE_CASE_OPTIONS: UseCaseOption[] = [
  { id: "browse", label: "Browse matches & stats", minTier: "free" },
  { id: "follow", label: "Follow teams & players", minTier: "free" },
  { id: "tactics", label: "Design & edit tactics", minTier: "pro" },
  { id: "record", label: "Record & replay discussions", minTier: "pro" },
  { id: "intel", label: "Generate intelligence briefs", minTier: "pro" },
  { id: "publish", label: "Export reports for publishing", minTier: "pro" },
  { id: "team", label: "Give a whole team/club access", minTier: "enterprise" },
  { id: "api", label: "Integrate via API", minTier: "enterprise" },
  { id: "audit", label: "Governance / audit oversight", minTier: "enterprise" },
]

export interface Recommendation {
  tier: Tier
  reason: string
}

/**
 * Deterministic recommendation: take the highest tier implied by the chosen
 * role and the selected use cases. Users can still pick ANY tier afterwards —
 * this only suggests the best fit.
 */
export function recommendTier(answers: IntentAnswers): Recommendation {
  const candidates: Tier[] = ["free"]

  const role = ROLE_OPTIONS.find((r) => r.id === answers.role)
  if (role) candidates.push(role.suggests)

  for (const uc of answers.useCases) {
    const opt = USE_CASE_OPTIONS.find((u) => u.id === uc)
    if (opt) candidates.push(opt.minTier)
  }

  const best: Tier = candidates.reduce((a, b) => (tierRank(b) > tierRank(a) ? b : a))

  const reason: string =
    best === "enterprise"
      ? "Your role or needs point to team-wide access, API, or governance tooling."
      : best === "pro"
        ? "You want to create, record, or export — the Professional toolkit fits best."
        : "You're here to explore and follow — Supporter is a great, free start."

  return { tier: best, reason }
}

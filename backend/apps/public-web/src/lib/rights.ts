import type { RightsDecision } from "@/lib/types";

/**
 * The two vocabularies, kept apart.
 *
 * A viewing action is *may this person watch this fixture*. A platform
 * capability is *what the tier buys*. `models.py` says why they are separate
 * enums: conflating "may this person use the tactical board" with "may this
 * person watch this fixture" is the single confusion the rights module exists
 * to prevent, and one list holding both would invite exactly that.
 *
 * So the inspector renders two surfaces. A provider can grant content rights
 * while the tier still blocks a tool, and a member needs to see which of those
 * is happening — collapsing them would leave "you cannot do this" with no way
 * to tell whether upgrading would help.
 */

/** What the rights engine decides. The only values `/v1/rights/decide` accepts. */
export const VIEWING_ACTIONS = [
  { id: "LIVE_VIEW", label: "Live view" },
  { id: "REPLAY", label: "Replay" },
  { id: "RECORD", label: "Recording" },
  { id: "EXPORT_CLIP", label: "Export clip" },
  { id: "MULTIVIEW", label: "Multiview" },
  // The domain calls this TELESTRATION_OVERLAY. The label is the product word;
  // the id is the only one the API will accept, and inventing TACTICAL_OVERLAY
  // to match the label would be rejected at the boundary.
  { id: "TELESTRATION_OVERLAY", label: "Tactical overlay" },
] as const;

export type ViewingActionId = (typeof VIEWING_ACTIONS)[number]["id"];

export const VIEWING_ACTION_IDS: readonly string[] = VIEWING_ACTIONS.map((a) => a.id);

/** What a membership tier buys. Never decided by the rights engine. */
export const PLATFORM_CAPABILITIES = [
  { id: "TEXT_COMMENTARY", label: "Text commentary" },
  { id: "LIVE_SCORE", label: "Live score" },
  { id: "BASIC_ANALYSIS", label: "Basic analysis" },
  { id: "ADVANCED_ANALYSIS", label: "Advanced analysis" },
  { id: "PROVIDER_LINKING", label: "Provider linking" },
  { id: "TACTICAL_BOARD", label: "Tactical board" },
  { id: "COLLABORATION_ROOMS", label: "Collaboration rooms" },
  { id: "REPORT_EXPORT", label: "Report export" },
  { id: "ORGANISATION_WORKSPACE", label: "Organisation workspace" },
] as const;

/**
 * Synthetic content scenarios.
 *
 * Named so nobody could mistake one for a competition. There is no match domain
 * until M6.5; a plausible-looking competition identifier here would be an
 * invented football object in the one surface where a member is least able to
 * tell an invention from a fact.
 *
 * The sandbox provider grants `cmp_league` in `GB`, so these are the three
 * shapes the engine can actually distinguish today.
 */
export const SCENARIOS = [
  {
    id: "sandbox_covered",
    label: "Sandbox — covered competition",
    competition_id: "cmp_league",
    note: "What the sandbox provider grants, when one is linked.",
  },
  {
    id: "sandbox_uncovered",
    label: "Sandbox — competition outside the grant",
    competition_id: "cmp_not_a_real_competition",
    note: "Nothing covers this. Separates a coverage gap from a missing entitlement.",
  },
] as const;

export type ScenarioId = (typeof SCENARIOS)[number]["id"];

/** Territories the sandbox declares, plus one outside them. */
export const JURISDICTIONS = [
  { id: "GB", label: "United Kingdom" },
  { id: "US", label: "United States" },
  { id: "DE", label: "Germany" },
  { id: "FR", label: "France — outside the sandbox grant" },
] as const;

/** The five factors a member can act on, in the order they can act on them. */
export const FACTORS = [
  ["membership", "Membership tier"],
  ["provider", "Provider entitlement"],
  ["competition", "Competition coverage"],
  ["jurisdiction", "Jurisdiction"],
  ["device", "Device"],
  ["streams", "Concurrent streams"],
  ["account", "Account standing"],
] as const;

export type FactorId = (typeof FACTORS)[number][0];

/**
 * Which factor each backend reason code implicates.
 *
 * A *labelling* of the engine's own codes, never a re-derivation. This module
 * can say which stated reason belongs to which factor; it cannot say whether a
 * permission should have been granted. A second rights implementation in
 * TypeScript, revised on a different schedule from the first, is how a product
 * ends up showing somebody video it was not licensed to show them.
 */
export const REASON_FACTOR: Readonly<Record<string, FactorId>> = {
  MEMBERSHIP_TIER_INSUFFICIENT: "membership",
  ACTION_NOT_GRANTED: "provider",
  NO_APPLICABLE_VIDEO_ENTITLEMENT: "provider",
  ENTITLEMENT_EXPIRED: "provider",
  PROVIDER_REAUTHENTICATION_REQUIRED: "provider",
  COMPETITION_NOT_COVERED: "competition",
  TERRITORY_NOT_COVERED: "jurisdiction",
  CONCURRENCY_LIMIT_REACHED: "device",
  // Its own factor rather than "device". One device on one seat can open twenty
  // tiles, so a member shown "Device" here would disconnect a device that was
  // never what stopped them — and the thing they can actually act on, closing
  // another tile, would go unsaid.
  STREAM_CAPACITY_REACHED: "streams",
  // Also "streams", and deliberately not "account". This one means the server
  // could not establish how much of a grant was in use and refused rather than
  // assuming none — a fault on our side, not a fact about the member's account,
  // and attributing it to their standing would send them to fix something that
  // is not broken.
  CONCURRENCY_NOT_ESTABLISHED: "streams",
  // More than one of the member's grants could authorise this, and the server
  // refused rather than picking one. It belongs with the entitlement rather
  // than the account: the member holds coverage, and what is missing is a rule
  // for preferring one holder over another — which is ours to decide, not
  // something they can fix by changing their account.
  COVERAGE_AMBIGUOUS: "provider",
  ACCOUNT_NOT_ACTIVE: "account",
  COMMERCIAL_USE_NOT_PERMITTED: "account",
};

/**
 * The reason shown in the matrix's summary column.
 *
 * The **first** code the engine returned, not a chosen one. `decide()` appends
 * in a deliberate order — the tier gate first, then content — so first is the
 * earliest gate that refused. Picking a "most important" reason here would be
 * this module deciding something, which is exactly what it must not do; the
 * full list is always one click away.
 */
export function primaryReason(decision: RightsDecision): string | null {
  return decision.reason_codes[0] ?? null;
}

/** The outcome word for a row. Reads the decision; derives nothing.
 *
 * `FALLBACK` stays its own word. It is what a correctly-functioning deployment
 * returns wherever the video right sits with somebody who has not granted it,
 * and calling it "denied" would misdescribe a working product as a broken one.
 */
export function outcomeWord(decision: RightsDecision, granted: boolean): string {
  if (decision.decision === "ALLOW" && granted) return "Allowed";
  if (decision.decision === "FALLBACK") return "Fallback";
  return "Not granted";
}

export function outcomeTone(decision: RightsDecision, granted: boolean): string {
  if (decision.decision === "ALLOW" && granted) return "verified";
  if (decision.decision === "FALLBACK") return "caution";
  return "refused";
}

export function humanCode(code: string): string {
  return code.replace(/_/g, " ").toLowerCase();
}

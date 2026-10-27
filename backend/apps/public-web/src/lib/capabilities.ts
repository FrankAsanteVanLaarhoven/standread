import type { Tone } from "@/lib/workspace";

/**
 * Two different questions about the same capability.
 *
 * *Does your tier include it?* is the backend's answer, read from the
 * subscription's capability list and never inferred from a plan name.
 *
 * *Has NQ-FIN built it?* is a fact about this product's progress, and the
 * backend has no opinion on it — `TIER_CAPABILITIES` describes what a tier
 * entitles, not what exists.
 *
 * Conflating them is the specific dishonesty this module prevents. A member on
 * Professional whose tier includes `REPORT_EXPORT` would otherwise see it listed
 * as theirs and conclude they can export a report. They cannot; nothing exports
 * anything yet. Telling them "included" without "not yet built" sells a
 * capability that does not exist, and telling them "unavailable" without
 * "included in your tier" understates what they are paying for.
 *
 * So both are always shown, separately.
 */

/** Whether this product can actually do the thing yet. NQ-FIN's own build
 *  state, deliberately maintained here rather than guessed from a tier. */
export type Implementation =
  | { state: "available" }
  | { state: "preview"; note: string }
  | { state: "planned"; milestone: string };

export interface CapabilityDefinition {
  id: string;
  label: string;
  implementation: Implementation;
}

export const CAPABILITY_DEFINITIONS: readonly CapabilityDefinition[] = [
  { id: "TEXT_COMMENTARY", label: "Text commentary", implementation: { state: "available" } },
  { id: "LIVE_SCORE", label: "Live score", implementation: { state: "planned", milestone: "M6.5" } },
  { id: "BASIC_ANALYSIS", label: "Basic analysis", implementation: { state: "planned", milestone: "M6.5" } },
  {
    id: "ADVANCED_ANALYSIS",
    label: "Advanced analysis",
    implementation: { state: "planned", milestone: "M7" },
  },
  {
    id: "PROVIDER_LINKING",
    label: "Provider linking",
    implementation: { state: "preview", note: "sandbox provider only" },
  },
  { id: "TACTICAL_BOARD", label: "Tactical board", implementation: { state: "planned", milestone: "M6.9" } },
  {
    id: "COLLABORATION_ROOMS",
    label: "Collaboration rooms",
    implementation: { state: "planned", milestone: "M6.10" },
  },
  { id: "REPORT_EXPORT", label: "Report export", implementation: { state: "planned", milestone: "M8" } },
  {
    id: "ORGANISATION_WORKSPACE",
    label: "Organisation workspace",
    implementation: { state: "planned", milestone: "M7" },
  },
];

/** What the member's tier says about this capability. */
export type Entitlement = "AVAILABLE" | "NOT INCLUDED" | "REQUIRES CONTENT ENTITLEMENT";

/**
 * Capabilities that a tier can grant and that still need somebody else's
 * content right before they do anything.
 *
 * Listing them as plainly "available" would repeat the conflation the rights
 * engine exists to prevent: the tier buys the tool, a broadcaster licenses the
 * match, and neither implies the other.
 */
const NEEDS_CONTENT = new Set(["TACTICAL_BOARD"]);

export function entitlementOf(id: string, granted: readonly string[]): Entitlement {
  if (!granted.includes(id)) return "NOT INCLUDED";
  return NEEDS_CONTENT.has(id) ? "REQUIRES CONTENT ENTITLEMENT" : "AVAILABLE";
}

export function entitlementTone(entitlement: Entitlement): Tone {
  if (entitlement === "AVAILABLE") return "verified";
  if (entitlement === "REQUIRES CONTENT ENTITLEMENT") return "caution";
  return "neutral";
}

export function implementationLabel(implementation: Implementation): string {
  if (implementation.state === "available") return "Built";
  if (implementation.state === "preview") return `Preview · ${implementation.note}`;
  return `Not yet built · ${implementation.milestone}`;
}

export function implementationTone(implementation: Implementation): Tone {
  if (implementation.state === "available") return "verified";
  if (implementation.state === "preview") return "caution";
  return "planned";
}

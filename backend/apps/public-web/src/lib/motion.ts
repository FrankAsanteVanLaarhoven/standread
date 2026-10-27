/**
 * Every animation in the product, and what it communicates.
 *
 * The rule this registry enforces: motion must signal origin, hierarchy, state
 * change, relationship, temporal transition, focus, or a permission boundary.
 * If it signals none of those it is removed rather than shortened — a shorter
 * meaningless animation is still meaningless, and it still costs the reader a
 * moment of attention that belonged to the content.
 *
 * A test walks the stylesheet and fails if a `@keyframes` rule exists that is
 * not listed here. That is deliberately annoying: adding motion should require
 * saying what it is for, in writing, at the moment you add it.
 */

export type MotionPurpose =
  | "origin"
  | "hierarchy"
  | "state_change"
  | "relationship"
  | "temporal_transition"
  | "focus"
  | "permission_boundary";

export interface MotionEntry {
  /** The `@keyframes` name as it appears in the stylesheet. */
  name: string;
  purpose: MotionPurpose;
  justification: string;
}

export const MOTION_REGISTRY: readonly MotionEntry[] = [
  {
    name: "context-in",
    purpose: "state_change",
    justification:
      "The canvas reorganising around a newly-selected object. The one transition permitted to move everything, because the reader needs to see that the subject changed rather than that the data refreshed.",
  },
  {
    name: "rail-in",
    purpose: "origin",
    justification:
      "The evidence rail enters from the edge it is anchored to, so it reads as having been alongside the object rather than replacing it.",
  },
  {
    name: "scrim-in",
    purpose: "focus",
    justification:
      "The command surface's backdrop, marking that the workspace behind it is temporarily not the subject.",
  },
  {
    name: "mc-in",
    purpose: "focus",
    justification:
      "The command surface arriving at the reader. Distinguishes a surface that has taken focus from one that merely appeared.",
  },
  {
    name: "eph-in",
    purpose: "hierarchy",
    justification:
      "An ephemeral toolbar attaching to the object it acts on, so its controls read as belonging to that object rather than to the page.",
  },
  {
    name: "pulse",
    purpose: "state_change",
    justification:
      "A live indicator. The only element on screen whose value may differ from the value read a second ago, and the only continuous animation in the product.",
  },
  {
    name: "tile-in",
    purpose: "origin",
    justification:
      "Marketing scene only. Command-centre tiles resolving into place as the composition assembles.",
  },
  {
    name: "node-in",
    purpose: "relationship",
    justification:
      "Marketing scene only. Graph nodes appearing as the evidence structure forms. Disabled on the authentication surface, where it would be decoration beside a credential field.",
  },
];

export const MOTION_NAMES: ReadonlySet<string> = new Set(
  MOTION_REGISTRY.map((entry) => entry.name),
);

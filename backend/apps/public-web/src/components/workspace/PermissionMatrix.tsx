"use client";

import { useState } from "react";
import type { RightsDecision } from "@/lib/types";

/**
 * What you may do here, as one map.
 *
 * Six permissions rendered as six cards would be six answers to one question.
 * The member's actual question — "what may I do with this?" — is a comparison
 * across rows, and a comparison is precisely what separate cards prevent. So:
 * one aligned matrix, action on the left, outcome on the right, scannable in a
 * single pass.
 *
 * **Nothing here is calculated.** Every outcome is read straight out of the
 * decision the server returned. The five factors below are a *labelling* of the
 * backend's own reason codes, not a re-derivation of them: this component can
 * say which stated reason implicates which factor, and it can say nothing about
 * whether a permission should have been granted. That distinction is the whole
 * reason the rights engine lives in one place — a second implementation in
 * TypeScript, revised on a different schedule, is how a product ends up showing
 * somebody video it was not licensed to show them.
 */

/** The factors a member can act on, in the order they can act on them. */
const FACTORS = [
  ["membership", "Membership"],
  ["provider", "Provider entitlement"],
  ["jurisdiction", "Jurisdiction"],
  ["device", "Device"],
  ["streams", "Concurrent streams"],
  ["account", "Account state"],
] as const;

type Factor = (typeof FACTORS)[number][0];

/**
 * Which factor each backend reason code implicates.
 *
 * Every code the rights engine can emit appears here. A code with no mapping
 * falls through to `unattributed` below and is still shown verbatim — an
 * unrecognised reason must never be silently dropped, because the codes are the
 * only explanation a member gets and a missing one reads as "no reason given".
 */
const REASON_FACTOR: Readonly<Record<string, Factor>> = {
  MEMBERSHIP_TIER_INSUFFICIENT: "membership",
  ACTION_NOT_GRANTED: "provider",
  NO_APPLICABLE_VIDEO_ENTITLEMENT: "provider",
  ENTITLEMENT_EXPIRED: "provider",
  COMPETITION_NOT_COVERED: "provider",
  PROVIDER_REAUTHENTICATION_REQUIRED: "provider",
  TERRITORY_NOT_COVERED: "jurisdiction",
  CONCURRENCY_LIMIT_REACHED: "device",
  // Not "device". A device limit and a stream limit are different questions —
  // one device on one seat can still open twenty tiles — and a member told
  // "Device" would disconnect something that was never in their way.
  STREAM_CAPACITY_REACHED: "streams",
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

/** How a permission reads once the decision's mode is taken into account. */
function outcomeWord(granted: boolean, decision: RightsDecision): string {
  if (granted) return "Allowed";
  // FALLBACK is not a failure. It is the correct answer wherever the video
  // right sits with somebody who has not granted it, and calling it "denied"
  // would misdescribe a working deployment as a broken one.
  return decision.decision === "FALLBACK" ? "Fallback" : "Not granted";
}

function outcomeTone(granted: boolean, decision: RightsDecision): string {
  if (granted) return "verified";
  return decision.decision === "FALLBACK" ? "caution" : "refused";
}

export function PermissionMatrix({
  decision,
  actions,
  label,
}: {
  decision: RightsDecision;
  /** Which permission keys to show, in order. Explicit rather than derived from
   *  the map's key order, so the reading order is stable across decisions. */
  actions: readonly string[];
  label: string;
}) {
  const [open, setOpen] = useState<string | null>(null);

  const attributed = new Set(
    decision.reason_codes.map((code) => REASON_FACTOR[code]).filter(Boolean) as Factor[],
  );
  const unattributed = decision.reason_codes.filter((code) => !REASON_FACTOR[code]);

  return (
    <div className="pm" role="group" aria-label={label}>
      {actions.map((action) => {
        // A key the server did not return is never treated as permission. The
        // backend states every action explicitly; a missing one means the shape
        // changed, and the safe reading of an unknown permission is "no".
        const granted = decision.permissions[action] === true;
        const isOpen = open === action;
        return (
          <div key={action}>
            <button
              type="button"
              className="pm-row"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : action)}
            >
              <span className="action">{action.replace(/_/g, " ")}</span>
              <span className={`state ${outcomeTone(granted, decision)}`}>
                {outcomeWord(granted, decision)}
              </span>
            </button>

            {isOpen ? (
              <div className="pm-why">
                <dl className="factor-list" style={{ margin: 0, display: "grid", gap: "6px" }}>
                  {FACTORS.map(([key, factorLabel]) => (
                    <div className="factor" key={key}>
                      <dt>{factorLabel}</dt>
                      <dd>
                        {attributed.has(key)
                          ? decision.reason_codes
                              .filter((code) => REASON_FACTOR[code] === key)
                              .map((code) => code.replace(/_/g, " ").toLowerCase())
                              .join("; ")
                          : granted
                            ? "not blocking"
                            : "no stated objection"}
                      </dd>
                    </div>
                  ))}
                  {unattributed.length > 0 ? (
                    <div className="factor">
                      <dt>Other</dt>
                      <dd>{unattributed.join("; ")}</dd>
                    </div>
                  ) : null}
                </dl>
                <p className="empty" style={{ marginTop: "8px" }}>
                  Decided by the rights service · mode {decision.mode}
                  {decision.provider ? ` · via ${decision.provider}` : ""}
                </p>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

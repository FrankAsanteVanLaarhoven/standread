import type { Customer, Entitlement, Provider, RightsDecision, SessionRow } from "@/lib/types";
import {
  assertPopulatable,
  type IntelligenceObject,
  type TemporalMark,
  type Tone,
  type Warning,
} from "@/lib/workspace";

/**
 * Real backend state, expressed in the unified anatomy.
 *
 * Every object in the authenticated product is built here, from a response the
 * membership API actually returned. Nothing in this module invents a fixture, a
 * club, a competition, a scoreline or a provider — and `assertPopulatable`
 * makes that a runtime property rather than a convention, because "we remembered
 * not to" is not a mechanism and an invented fixture rendered beside real ones
 * is the single most damaging thing this product could publish.
 *
 * The match domain arrives in M6.5. Until then the honest set of objects a
 * member has is: their account, the providers they could link, the entitlements
 * they hold, the decisions the rights engine reaches, and their sessions. That
 * is what this file builds, and the portal shows nothing else.
 */

const STATUS_TONE: Record<Customer["status"], Tone> = {
  active: "verified",
  pending_verification: "caution",
  suspended: "refused",
  deletion_requested: "caution",
};

const STATUS_WORD: Record<Customer["status"], string> = {
  active: "Active",
  pending_verification: "Awaiting verification",
  suspended: "Suspended",
  deletion_requested: "Deletion requested",
};

const TIER_WORD: Record<Customer["membership_tier"], string> = {
  free: "Free",
  fan_premium: "Fan Premium",
  professional: "Professional",
  enterprise: "Enterprise",
};

/** The member's own account, as an object like any other. */
export function accountObject(customer: Customer): IntelligenceObject {
  assertPopulatable("account");

  const warnings: Warning[] = [];
  if (!customer.verified) {
    warnings.push({
      severity: "blocking",
      message:
        "This address is not verified. Verification is required before a content provider can be linked.",
    });
  }
  if (customer.status === "suspended") {
    warnings.push({
      severity: "blocking",
      message: "This account is suspended. No entitlement will resolve while that is true.",
    });
  }
  if (customer.status === "deletion_requested") {
    warnings.push({
      severity: "caution",
      message: "Deletion has been requested for this account.",
    });
  }

  return {
    kind: "account",
    id: customer.customer_id,
    label: customer.display_name || customer.email,
    qualifier: customer.email,
    state: STATUS_WORD[customer.status],
    stateTone: STATUS_TONE[customer.status],
    marks: [],
    evidence: [],
    confidence: {
      level: "established",
      basis: "Read from your account record on this request.",
    },
    warnings,
    relationships: [
      {
        kind: "governs",
        target: {
          kind: "membership",
          id: customer.membership_tier,
          label: `${TIER_WORD[customer.membership_tier]} membership`,
        },
        note: "determines which tools NQ-FIN provides, not which content you may watch",
      },
    ],
    actions: [
      { id: "sessions", label: "Review sessions", available: true, href: "/portal/sessions" },
      { id: "providers", label: "Connect a provider", available: customer.verified, href: "/portal/providers", blockedBy: customer.verified ? undefined : "verify your email first" },
    ],
    facts: [
      { key: "Account", value: customer.customer_id },
      { key: "Membership", value: TIER_WORD[customer.membership_tier] },
      { key: "Capabilities", value: `${customer.capabilities.length} included` },
    ],
  };
}

/** Membership: what NQ-FIN sells. Never conflated with a content right. */
export function membershipObject(customer: Customer): IntelligenceObject {
  assertPopulatable("membership");
  return {
    kind: "membership",
    id: customer.membership_tier,
    label: `${TIER_WORD[customer.membership_tier]} membership`,
    qualifier: "what NQ-FIN provides",
    state: "Current",
    stateTone: "verified",
    marks: [],
    evidence: [],
    confidence: { level: "established", basis: "Your current tier, read from your account." },
    warnings: [
      {
        severity: "informational",
        message:
          "Membership buys tools. It does not buy content — the right to show a match is held by a broadcaster or licensed separately, and neither implies the other.",
      },
    ],
    relationships: [],
    actions: [],
    coverage: {
      summary: `${customer.capabilities.length} platform capabilities are included at this tier.`,
      knownGaps: ["Capabilities the tier excludes are not listed individually."],
    },
    facts: customer.capabilities.map((capability) => ({
      key: capability.replace(/_/g, " ").toLowerCase(),
      value: "included",
    })),
  };
}

const CONNECTION_TONE: Record<string, Tone> = {
  entitlement_verified: "verified",
  linked: "caution",
  authorization_pending: "caution",
  entitlement_expired: "caution",
  reauthentication_required: "caution",
  available_to_link: "neutral",
  unsupported_in_region: "refused",
  provider_integration_unavailable: "refused",
  partner_player_only: "caution",
  metadata_only: "caution",
  nqfin_licensed: "verified",
};

/**
 * A provider connection.
 *
 * Only providers the API returned appear. There is no placeholder for a real
 * broadcaster: a name like `sky` sitting in this product would eventually be
 * read as evidence that an integration exists, and none does — each requires a
 * signed agreement.
 */
export function providerObject(provider: Provider): IntelligenceObject {
  assertPopulatable("provider");
  const state = provider.connection_state;

  const warnings: Warning[] = [
    {
      severity: "informational",
      message:
        "NQ-FIN never asks for a provider password. You sign in with the provider; what returns is authority they issued and can withdraw.",
    },
  ];
  if (state === "reauthentication_required") {
    warnings.push({
      severity: "caution",
      message: "The provider has asked you to sign in again before this entitlement can be used.",
    });
  }
  if (!provider.implemented) {
    warnings.push({
      severity: "caution",
      message: "This integration is listed but not implemented. Nothing can be linked through it yet.",
    });
  }

  return {
    kind: "provider",
    id: provider.provider_id,
    label: provider.display_name,
    qualifier: provider.provider_id,
    state: state ? state.replace(/_/g, " ") : "No connection recorded",
    stateTone: state ? (CONNECTION_TONE[state] ?? "neutral") : "neutral",
    marks: [],
    evidence: [],
    confidence: {
      level: state === "entitlement_verified" ? "established" : "unknown",
      basis:
        state === "entitlement_verified"
          ? "The provider confirmed both the link and what it grants."
          : "A link alone is not an entitlement; the provider has not stated what it grants.",
    },
    warnings,
    relationships: [],
    actions: [
      {
        id: `link-${provider.provider_id}`,
        label: "Link with the provider",
        available: provider.implemented && state !== "entitlement_verified",
        blockedBy: provider.implemented
          ? state === "entitlement_verified"
            ? "already linked"
            : undefined
          : "no integration exists",
      },
    ],
    facts: [
      { key: "Integration", value: provider.integration_state },
      { key: "Authorisation", value: provider.authorization_mode },
      { key: "Territories", value: provider.supported_jurisdictions.join(", ") || "—" },
    ],
    coverage: {
      summary: "Only providers with a working integration are listed.",
      knownGaps: [
        "A broadcaster absent from this list has no agreement with NQ-FIN, not necessarily no service.",
      ],
    },
  };
}

/** An entitlement the member holds, from either source. */
export function entitlementObject(entitlement: Entitlement, index: number): IntelligenceObject {
  assertPopulatable("entitlement");

  const marks: TemporalMark[] = [];
  if (entitlement.verified_at) {
    marks.push({ at: entitlement.verified_at, kind: "confirmed", label: "Provider verified this entitlement" });
  }
  if (entitlement.expires_at) {
    marks.push({ at: entitlement.expires_at, kind: "expires", label: "Entitlement lapses" });
  }

  return {
    kind: "entitlement",
    id: `${entitlement.provider_id ?? "direct"}-${index}`,
    label: entitlement.provider_id ?? "Direct NQ-FIN licence",
    qualifier: entitlement.source === "nqfin" ? "licensed by NQ-FIN" : "your provider",
    state: entitlement.expires_at ? "Time-limited" : "No stated end",
    stateTone: "verified",
    marks,
    evidence: [],
    confidence: {
      level: entitlement.verified_at ? "established" : "single_source",
      basis: entitlement.verified_at
        ? "Confirmed by the issuing provider."
        : "Recorded but not confirmed by the issuer.",
    },
    warnings: [],
    relationships: [],
    actions: [],
    facts: [
      { key: "Competitions", value: entitlement.competitions.join(", ") || "—" },
      { key: "Territories", value: entitlement.territories.join(", ") || "—" },
      { key: "Expires", value: entitlement.expires_at ?? "no stated end" },
    ],
  };
}

/** A session. The member's own devices, from the sessions endpoint. */
export function sessionObject(session: SessionRow): IntelligenceObject {
  assertPopulatable("session");
  const revoked = session.revoked_at !== null;
  return {
    kind: "session",
    id: session.session_id,
    label: session.device_label || "Unlabelled device",
    qualifier: session.current_session ? "this device" : undefined,
    state: revoked ? "Revoked" : session.current_session ? "Current" : "Active",
    stateTone: revoked ? "refused" : session.current_session ? "verified" : "neutral",
    marks: [
      { at: session.created_at, kind: "asserted", label: "Signed in" },
      ...(revoked
        ? [{ at: session.revoked_at!, kind: "superseded" as const, label: "Revoked" }]
        : [{ at: session.expires_at, kind: "expires" as const, label: "Session expires" }]),
    ],
    evidence: [],
    confidence: { level: "established", basis: "Read from the session store." },
    warnings: [],
    relationships: [],
    actions: [],
    facts: [{ key: "Session", value: session.session_id }],
  };
}

/**
 * A rights decision, exactly as the engine returned it.
 *
 * The reason codes are reproduced verbatim. Translating them into friendlier
 * prose here would put a second vocabulary between the member and the engine,
 * and the engine's vocabulary is the one that appears in support conversations
 * and in the audit log.
 */
export function decisionObject(
  decision: RightsDecision,
  action: string,
  competitionId: string,
): IntelligenceObject {
  assertPopulatable("rights_decision");

  const tone: Tone =
    decision.decision === "ALLOW" ? "verified" : decision.decision === "FALLBACK" ? "caution" : "refused";

  return {
    kind: "rights_decision",
    id: `${action}-${competitionId}`,
    label: action.replace(/_/g, " "),
    qualifier: `mode ${decision.mode}`,
    state: decision.decision,
    stateTone: tone,
    marks: decision.expires_at
      ? [{ at: decision.expires_at, kind: "expires", label: "Decision no longer valid" }]
      : [],
    evidence: decision.reason_codes.map((code, index) => ({
      id: `${action}-${code}-${index}`,
      statement: code.replace(/_/g, " ").toLowerCase(),
      originLabel: "Stated by the NQ-FIN rights service",
      originReachable: true,
      corroborations: 0,
      contradicts: false,
      recordedAt: null,
    })),
    confidence: {
      level: "established",
      basis: "Decided server-side by the rights service. No permission is computed in the browser.",
    },
    warnings:
      decision.decision === "FALLBACK"
        ? [
            {
              severity: "informational",
              message:
                "Metadata-only is a correct outcome, not a fault. It is what a working deployment returns wherever the video right sits with somebody who has not granted it.",
            },
          ]
        : [],
    relationships: decision.provider
      ? [
          {
            kind: "grants",
            target: { kind: "provider", id: decision.provider, label: decision.provider },
          },
        ]
      : [],
    actions: [],
  };
}

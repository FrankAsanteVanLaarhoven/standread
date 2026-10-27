import { describe, expect, it } from "vitest";

import {
  accountObject,
  decisionObject,
  entitlementObject,
  membershipObject,
  providerObject,
  sessionObject,
} from "@/lib/objects";
import type { Customer, Entitlement, Provider, RightsDecision, SessionRow } from "@/lib/types";

/**
 * What the member is actually told about their own account.
 *
 * This module turns backend state into the words and tones on screen, which
 * makes it the last place a wrong answer can be introduced before a reader sees
 * it. A bug here does not crash anything — it renders "Active" over a suspended
 * account, or drops the warning that says why linking a provider will not work,
 * and the member acts on it.
 *
 * So the tests are about meaning rather than shape: does a suspended account
 * look suspended, does an unverified one say what is blocked, does a link
 * without an entitlement avoid claiming to be one.
 */

function customer(overrides: Partial<Customer> = {}): Customer {
  return {
    customer_id: "cus_1",
    email: "member@example.invalid",
    display_name: "A Member",
    status: "active",
    verified: true,
    membership_tier: "free",
    capabilities: ["LIVE_SCORE", "TEXT_COMMENTARY"],
    csrf_token: "t",
    ...overrides,
  };
}

describe("the account says what state it is really in", () => {
  it("an active verified account carries no warning", () => {
    const object = accountObject(customer());

    expect(object.state).toBe("Active");
    expect(object.stateTone).toBe("verified");
    expect(object.warnings).toEqual([]);
  });

  it("an unverified account blocks provider linking and says so", () => {
    /* The failure this prevents: a member clicks "connect a provider", the API
       refuses, and nothing on screen ever explained why. */
    const object = accountObject(customer({ verified: false, status: "pending_verification" }));

    expect(object.stateTone).toBe("caution");
    expect(object.warnings[0]?.severity).toBe("blocking");
    expect(object.warnings[0]?.message).toMatch(/verification is required/i);

    const link = object.actions.find((action) => action.id === "providers");
    expect(link?.available).toBe(false);
    expect(link?.blockedBy).toMatch(/verify/i);
  });

  it("a suspended account is refused, not merely cautioned", () => {
    const object = accountObject(customer({ status: "suspended" }));

    expect(object.state).toBe("Suspended");
    expect(object.stateTone).toBe("refused");
    expect(object.warnings.some((w) => w.severity === "blocking")).toBe(true);
    expect(object.warnings.some((w) => /no entitlement will resolve/i.test(w.message))).toBe(true);
  });

  it("a deletion request is surfaced rather than hidden", () => {
    const object = accountObject(customer({ status: "deletion_requested" }));

    expect(object.warnings.some((w) => /deletion has been requested/i.test(w.message))).toBe(true);
  });

  it("membership is related to the account as governing tools, never content", () => {
    /* The single distinction this whole product refuses to blur. */
    const object = accountObject(customer({ membership_tier: "professional" }));
    const link = object.relationships[0]!;

    expect(link.kind).toBe("governs");
    expect(link.target.label).toBe("Professional membership");
    expect(link.note).toMatch(/not which content you may watch/i);
  });

  it("every status maps to a distinct word", () => {
    /* Two statuses rendering the same word would make them indistinguishable to
       a reader, which is the whole point of showing status. */
    const words = (["active", "pending_verification", "suspended", "deletion_requested"] as const).map(
      (status) => accountObject(customer({ status })).state,
    );

    expect(new Set(words).size).toBe(4);
  });
});

describe("membership never implies content", () => {
  it("states plainly that tools and content are separate", () => {
    const object = membershipObject(customer({ membership_tier: "enterprise" }));

    expect(object.label).toBe("Enterprise membership");
    expect(object.warnings[0]?.message).toMatch(/does not buy content/i);
  });

  it("names its own coverage boundary rather than implying completeness", () => {
    const object = membershipObject(customer({ capabilities: ["A", "B", "C"] }));

    expect(object.coverage?.summary).toMatch(/3 platform capabilities/);
    expect(object.coverage?.knownGaps.length).toBeGreaterThan(0);
  });
});

function provider(overrides: Partial<Provider> = {}): Provider {
  return {
    provider_id: "sandbox-provider",
    display_name: "Sandbox provider",
    integration_state: "sandbox",
    supported_jurisdictions: ["GB"],
    authorization_mode: "delegated",
    implemented: true,
    connection_state: null,
    ...overrides,
  };
}

describe("a link is not an entitlement", () => {
  it("a linked-but-unverified connection does not claim confidence", () => {
    /* `LINKED` means the member authorised us. It does not mean the provider
       said what they may watch, and showing it as established would be a claim
       nobody made. */
    const object = providerObject(provider({ connection_state: "linked" }));

    expect(object.confidence.level).toBe("unknown");
    expect(object.confidence.basis).toMatch(/a link alone is not an entitlement/i);
  });

  it("a verified entitlement is established and says who established it", () => {
    const object = providerObject(provider({ connection_state: "entitlement_verified" }));

    expect(object.confidence.level).toBe("established");
    expect(object.stateTone).toBe("verified");
  });

  it("every provider restates that NQ-FIN never sees a password", () => {
    /* Repeated on every provider deliberately. It is the sentence that makes a
       phishing page imitating this flow recognisable. */
    const object = providerObject(provider());

    expect(object.warnings.some((w) => /never asks for a provider password/i.test(w.message))).toBe(
      true,
    );
  });

  it("an unimplemented integration cannot be linked and explains why", () => {
    const object = providerObject(provider({ implemented: false }));
    const action = object.actions[0]!;

    expect(action.available).toBe(false);
    expect(action.blockedBy).toMatch(/no integration exists/i);
    expect(object.warnings.some((w) => /listed but not implemented/i.test(w.message))).toBe(true);
  });

  it("an already-linked provider offers no second link", () => {
    const object = providerObject(provider({ connection_state: "entitlement_verified" }));

    expect(object.actions[0]?.available).toBe(false);
    expect(object.actions[0]?.blockedBy).toBe("already linked");
  });

  it("reauthentication is surfaced as an action the member must take", () => {
    const object = providerObject(provider({ connection_state: "reauthentication_required" }));

    expect(object.stateTone).toBe("caution");
    expect(object.warnings.some((w) => /sign in again/i.test(w.message))).toBe(true);
  });

  it("an unrecognised connection state degrades to neutral rather than to verified", () => {
    /* Fail closed. A state this build does not know about must never render as
       a positive one. */
    const object = providerObject(provider({ connection_state: "something_new" as never }));

    expect(object.stateTone).toBe("neutral");
  });

  it("states that absence from the list is not absence of service", () => {
    const object = providerObject(provider());

    expect(object.coverage?.knownGaps.join(" ")).toMatch(/no agreement with NQ-FIN/i);
  });
});

describe("entitlements carry their own time", () => {
  const base: Entitlement = {
    source: "provider",
    provider_id: "sandbox-provider",
    competitions: ["cmp_x"],
    territories: ["GB"],
    permissions: { live_view: true },
    verified_at: "2026-08-01T10:00:00Z",
    expires_at: "2026-09-01T10:00:00Z",
  };

  it("records confirmation and expiry as distinct temporal marks", () => {
    const object = entitlementObject(base, 0);

    expect(object.marks.map((m) => m.kind)).toEqual(["confirmed", "expires"]);
  });

  it("an unconfirmed entitlement is single-source, not established", () => {
    const object = entitlementObject({ ...base, verified_at: null }, 0);

    expect(object.confidence.level).toBe("single_source");
    expect(object.marks.map((m) => m.kind)).toEqual(["expires"]);
  });

  it("an entitlement with no stated end says so rather than showing a blank", () => {
    const object = entitlementObject({ ...base, expires_at: null }, 0);

    expect(object.state).toBe("No stated end");
    expect(object.facts?.find((f) => f.key === "Expires")?.value).toBe("no stated end");
  });

  it("a direct NQ-FIN licence is labelled as one", () => {
    const object = entitlementObject({ ...base, source: "nqfin", provider_id: null }, 0);

    expect(object.label).toBe("Direct NQ-FIN licence");
    expect(object.qualifier).toMatch(/licensed by NQ-FIN/i);
  });
});

describe("sessions distinguish this device from the others", () => {
  const base: SessionRow = {
    session_id: "ses_1",
    device_label: "Laptop",
    created_at: "2026-08-01T10:00:00Z",
    expires_at: "2026-08-15T10:00:00Z",
    current_session: false,
    revoked_at: null,
  };

  it("marks the current session and shows when it expires", () => {
    const object = sessionObject({ ...base, current_session: true });

    expect(object.state).toBe("Current");
    expect(object.qualifier).toBe("this device");
    expect(object.marks.map((m) => m.kind)).toEqual(["asserted", "expires"]);
  });

  it("a revoked session shows supersession rather than an expiry", () => {
    /* A revoked session that still advertised a future expiry would read as
       still live. */
    const object = sessionObject({ ...base, revoked_at: "2026-08-02T00:00:00Z" });

    expect(object.state).toBe("Revoked");
    expect(object.stateTone).toBe("refused");
    expect(object.marks.map((m) => m.kind)).toEqual(["asserted", "superseded"]);
  });

  it("an unlabelled device is named rather than left blank", () => {
    const object = sessionObject({ ...base, device_label: "" });

    expect(object.label).toBe("Unlabelled device");
  });
});

describe("a rights decision is reproduced, never reworded", () => {
  const base: RightsDecision = {
    decision: "FALLBACK",
    mode: "METADATA_ONLY",
    provider: null,
    permissions: { live_view: false },
    reason_codes: ["MEMBERSHIP_TIER_INSUFFICIENT", "NO_APPLICABLE_VIDEO_ENTITLEMENT"],
    expires_at: null,
    notes: [],
    decision_id: "rgt_test",
    evaluated_at: "2026-08-05T00:00:00Z",
    stream_capacity: 0,
    streams_in_use: 0,
    streams_available: 0,
  };

  it("every reason code becomes evidence, verbatim", () => {
    /* The engine's vocabulary is the one that appears in support conversations
       and in the audit log. Translating it here would put a second vocabulary
       between the member and the decision. */
    const object = decisionObject(base, "LIVE_VIEW", "cmp_x");

    expect(object.evidence).toHaveLength(2);
    expect(object.evidence.map((e) => e.statement)).toEqual([
      "membership tier insufficient",
      "no applicable video entitlement",
    ]);
    expect(object.evidence.every((e) => e.originReachable)).toBe(true);
  });

  it("explains that metadata-only is correct rather than broken", () => {
    const object = decisionObject(base, "LIVE_VIEW", "cmp_x");

    expect(object.stateTone).toBe("caution");
    expect(object.warnings[0]?.message).toMatch(/correct outcome, not a fault/i);
  });

  it("an allow carries no apology and no fallback note", () => {
    const object = decisionObject({ ...base, decision: "ALLOW" }, "LIVE_VIEW", "cmp_x");

    expect(object.stateTone).toBe("verified");
    expect(object.warnings).toEqual([]);
  });

  it("a deny is refused rather than cautioned", () => {
    const object = decisionObject({ ...base, decision: "DENY" }, "LIVE_VIEW", "cmp_x");

    expect(object.stateTone).toBe("refused");
  });

  it("states that no permission was computed in the browser", () => {
    const object = decisionObject(base, "LIVE_VIEW", "cmp_x");

    expect(object.confidence.basis).toMatch(/no permission is computed in the browser/i);
  });

  it("attributes the decision to the granting provider when there was one", () => {
    const object = decisionObject({ ...base, provider: "sandbox-provider" }, "LIVE_VIEW", "cmp_x");

    expect(object.relationships[0]?.kind).toBe("grants");
    expect(object.relationships[0]?.target.id).toBe("sandbox-provider");
  });
});

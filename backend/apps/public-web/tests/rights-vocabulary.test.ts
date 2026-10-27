import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  FACTORS,
  JURISDICTIONS,
  PLATFORM_CAPABILITIES,
  REASON_FACTOR,
  SCENARIOS,
  VIEWING_ACTIONS,
  humanCode,
  outcomeTone,
  outcomeWord,
  primaryReason,
} from "@/lib/rights";
import type { RightsDecision } from "@/lib/types";

/**
 * The two vocabularies, and the line between them.
 *
 * A viewing action is decided by the rights engine. A platform capability is
 * what the tier buys. `models.py` keeps them as separate enums because
 * conflating "may this person use the tactical board" with "may this person
 * watch this fixture" is the single confusion the rights module exists to
 * prevent — so the frontend's copy of that vocabulary has to hold the same line,
 * and these tests are what stops the two lists drifting together.
 */

const DOMAIN = readFileSync(
  path.resolve(__dirname, "..", "..", "..", "src", "nqfin", "customers", "models.py"),
  "utf8",
);

function membersOf(enumName: string): string[] {
  const body = DOMAIN.split(`class ${enumName}(StrEnum):`)[1]?.split("\nclass ")[0] ?? "";
  return [...body.matchAll(/^\s{4}([A-Z_]+)\s*=/gm)].map((m) => m[1]!);
}

describe("the frontend vocabulary matches the backend exactly", () => {
  it("every viewing action the inspector offers is one the engine accepts", () => {
    /* An id the API rejects would produce a row that can never be answered, and
       a row the API accepts but the inspector omits is a decision a member is
       never shown. Both are drift; equality is the only safe relation. */
    const backend = membersOf("ViewingAction");

    expect([...VIEWING_ACTIONS.map((a) => a.id)].sort()).toEqual([...backend].sort());
  });

  it("every platform capability matches the backend enum", () => {
    const backend = membersOf("PlatformCapability");

    expect([...PLATFORM_CAPABILITIES.map((c) => c.id)].sort()).toEqual([...backend].sort());
  });

  it("no identifier appears in both vocabularies", () => {
    /* The line itself. One id in both lists would mean the inspector could ask
       the rights engine about a tier capability, which is the category error
       the domain separates them to prevent. */
    const actions = new Set<string>(VIEWING_ACTIONS.map((a) => a.id));
    const overlap = PLATFORM_CAPABILITIES.filter((c) => actions.has(c.id));

    expect(overlap.map((c) => c.id)).toEqual([]);
  });

  it("the tactical overlay label maps to the identifier the domain really uses", () => {
    /* The product word is "tactical overlay"; the domain calls it
       TELESTRATION_OVERLAY. Inventing TACTICAL_OVERLAY to match the label would
       be rejected at the boundary. */
    const overlay = VIEWING_ACTIONS.find((a) => a.label === "Tactical overlay");

    expect(overlay?.id).toBe("TELESTRATION_OVERLAY");
    expect(membersOf("ViewingAction")).toContain("TELESTRATION_OVERLAY");
  });

  it("every reason code the engine can emit is attributed to a factor", () => {
    /* An unattributed code falls through to "Other" and is still shown, but a
       code that *should* have a factor and does not leaves the member unable to
       tell which of the six is in their way. */
    const emitted = membersOf("ReasonCode");
    const unmapped = emitted.filter((code) => !REASON_FACTOR[code]);

    expect(unmapped).toEqual([]);
  });

  it("every factor a reason maps to is one the explanation renders", () => {
    const rendered = new Set<string>(FACTORS.map(([id]) => id));
    const orphaned = [...new Set(Object.values(REASON_FACTOR))].filter((f) => !rendered.has(f));

    expect(orphaned).toEqual([]);
  });
});

describe("scenarios name nothing that could be mistaken for football", () => {
  it("no scenario uses a plausible competition identifier", () => {
    /* There is no match domain until M6.5. A realistic-looking competition id
       here would be an invented football object in the surface where a member is
       least able to tell an invention from a fact. */
    for (const scenario of SCENARIOS) {
      expect(scenario.competition_id).toMatch(/^cmp_/);
      expect(scenario.label.toLowerCase()).toContain("sandbox");
    }
  });

  it("names no real competition or club", () => {
    const text = [...SCENARIOS, ...JURISDICTIONS].map((o) => JSON.stringify(o)).join(" ");
    for (const name of ["Premier League", "Champions League", "Arsenal", "Bundesliga"]) {
      expect(text).not.toContain(name);
    }
  });
});

// --- reading, never deriving --------------------------------------------

function decision(overrides: Partial<RightsDecision> = {}): RightsDecision {
  return {
    decision: "FALLBACK",
    mode: "METADATA_ONLY",
    provider: null,
    permissions: {},
    reason_codes: [],
    expires_at: null,
    notes: [],
    decision_id: "rgt_1",
    evaluated_at: "2026-08-05T00:00:00Z",
    stream_capacity: 0,
    streams_in_use: 0,
    streams_available: 0,
    ...overrides,
  };
}

describe("outcomes are read from the decision, never computed", () => {
  it("a fallback is called a fallback, not a denial", () => {
    /* Metadata-only is what a correctly-functioning deployment returns wherever
       the video right sits with somebody who has not granted it. */
    expect(outcomeWord(decision({ decision: "FALLBACK" }), false)).toBe("Fallback");
    expect(outcomeTone(decision({ decision: "FALLBACK" }), false)).toBe("caution");
  });

  it("a denial is refused", () => {
    expect(outcomeWord(decision({ decision: "DENY" }), false)).toBe("Not granted");
    expect(outcomeTone(decision({ decision: "DENY" }), false)).toBe("refused");
  });

  it("an ALLOW that did not grant this action is still not granted", () => {
    /* The decision applies to the requested action; the permission map says
       whether *this* one was granted. Treating ALLOW as sufficient would let one
       granted action imply another. */
    expect(outcomeWord(decision({ decision: "ALLOW" }), false)).toBe("Not granted");
    expect(outcomeWord(decision({ decision: "ALLOW" }), true)).toBe("Allowed");
  });

  it("the primary reason is the first the engine stated, not a chosen one", () => {
    /* `decide()` appends in a deliberate order — the tier gate first, then
       content — so first is the earliest gate that refused. Picking a "most
       important" reason here would be this module deciding something. */
    const codes = ["MEMBERSHIP_TIER_INSUFFICIENT", "COMPETITION_NOT_COVERED"];

    expect(primaryReason(decision({ reason_codes: codes }))).toBe(codes[0]);
  });

  it("no reason at all is null rather than an invented explanation", () => {
    expect(primaryReason(decision({ reason_codes: [] }))).toBeNull();
  });

  it("codes are only reworded, never reinterpreted", () => {
    expect(humanCode("NO_APPLICABLE_VIDEO_ENTITLEMENT")).toBe("no applicable video entitlement");
  });
});

import { describe, expect, it } from "vitest";

import {
  ANATOMY_ORDER,
  DEFAULT_DOMAIN,
  FOOTBALL_KINDS,
  assertPopulatable,
  availableDomains,
  contextFromParams,
  contextToQuery,
  type IntelligenceObject,
} from "@/lib/workspace";

/**
 * The context model.
 *
 * These tests are about one property: the active context is the URL. Deep
 * links, the back button, a shared link and a reload are then the same
 * mechanism rather than four features that each have to be remembered — and the
 * two failures the correction names (losing selection while scrubbing time,
 * losing it while opening evidence) become impossible rather than unlikely.
 */

const CLAIM = "claim:cl_0f21";

function object(overrides: Partial<IntelligenceObject> = {}): IntelligenceObject {
  return {
    kind: "provider",
    id: "p1",
    label: "Sandbox provider",
    state: "Linked",
    stateTone: "verified",
    marks: [],
    evidence: [],
    confidence: { level: "unknown", basis: "test" },
    warnings: [],
    relationships: [],
    actions: [],
    ...overrides,
  };
}

describe("a context round-trips through the query string", () => {
  it("reads the object a link names", () => {
    const context = contextFromParams(new URLSearchParams(`ctx=${CLAIM}&view=evidence`));

    expect(context).toEqual({
      kind: "claim",
      id: "cl_0f21",
      domain: "evidence",
      at: undefined,
      evidence: false,
    });
  });

  it("survives a round trip unchanged", () => {
    const original = {
      kind: "claim" as const,
      id: "cl_0f21",
      domain: "timeline" as const,
      at: "2026-08-01T12:00:00Z",
      evidence: true,
    };

    const restored = contextFromParams(new URLSearchParams(contextToQuery(original)));

    expect(restored).toEqual(original);
  });

  it("an identifier containing a colon is not truncated", () => {
    /* Identifiers are opaque. Splitting on the last colon rather than the first
       would silently focus a different object than the link named, which is
       worse than focusing nothing. */
    const context = contextFromParams(new URLSearchParams("ctx=source:urn:nqfin:src:44"));

    expect(context?.id).toBe("urn:nqfin:src:44");
  });

  it("an unparseable context yields nothing rather than a guess", () => {
    for (const query of ["", "ctx=", "ctx=noseparator", "ctx=:missingkind", "ctx=missingid:"]) {
      expect(contextFromParams(new URLSearchParams(query))).toBeNull();
    }
  });

  it("an unknown view falls back to overview instead of rendering an empty domain", () => {
    const context = contextFromParams(new URLSearchParams(`ctx=${CLAIM}&view=nonsense`));

    expect(context?.domain).toBe(DEFAULT_DOMAIN);
  });
});

describe("selection survives every other change", () => {
  it("scrubbing time changes only the instant", () => {
    /* Interaction test 2: timeline scrubbing updates the active state without
       losing selection. The object key is untouched by a temporal move. */
    const before = contextFromParams(new URLSearchParams(`ctx=${CLAIM}&view=timeline`))!;
    const after = contextFromParams(
      new URLSearchParams(contextToQuery({ ...before, at: "2026-07-02T09:30:00Z" })),
    )!;

    expect(after.kind).toBe(before.kind);
    expect(after.id).toBe(before.id);
    expect(after.domain).toBe(before.domain);
    expect(after.at).toBe("2026-07-02T09:30:00Z");
  });

  it("opening evidence changes only the rail", () => {
    /* Interaction test 1: context remains stable while switching evidence
       views. */
    const before = contextFromParams(new URLSearchParams(`ctx=${CLAIM}&view=timeline&t=2026-07-02T09:30:00Z`))!;
    const after = contextFromParams(
      new URLSearchParams(contextToQuery({ ...before, evidence: true })),
    )!;

    expect({ ...after, evidence: false }).toEqual({ ...before, evidence: false });
    expect(after.evidence).toBe(true);
  });

  it("a deep link restores exactly the object, domain and instant it names", () => {
    /* Interaction tests 10 and 11. Back-button restoration is the same
       property: the previous history entry is the previous query string, and
       reading it back yields the previous context. */
    const shared = "ctx=claim:cl_9&view=relationships&t=2026-06-01T00:00:00Z&ev=1";

    expect(contextFromParams(new URLSearchParams(shared))).toEqual({
      kind: "claim",
      id: "cl_9",
      domain: "relationships",
      at: "2026-06-01T00:00:00Z",
      evidence: true,
    });
  });

  it("the default domain is omitted from the query so a plain link stays clean", () => {
    expect(contextToQuery({ kind: "claim", id: "c1", domain: "overview" })).toBe("ctx=claim%3Ac1");
  });
});

describe("the navigator offers no door into an empty room", () => {
  it("an object with nothing to show offers only overview", () => {
    expect(availableDomains(object())).toEqual(["overview", "rights"]);
  });

  it("domains appear only when the object carries their content", () => {
    const rich = object({
      kind: "claim",
      marks: [{ at: "2026-01-01T00:00:00Z", kind: "asserted", label: "first said" }],
      evidence: [
        {
          id: "e1",
          statement: "s",
          originLabel: "o",
          originReachable: true,
          corroborations: 0,
          contradicts: false,
          recordedAt: null,
        },
      ],
    });

    expect(availableDomains(rich)).toEqual(["overview", "timeline", "evidence"]);
  });
});

describe("football objects cannot be constructed before they exist", () => {
  it.each(FOOTBALL_KINDS)("refuses to build a %s", (kind) => {
    /* Interaction test 12, as a runtime guard rather than a review note. An
       invented fixture rendered beside real state is the single most damaging
       thing this product could publish, and "we remembered not to" is not a
       mechanism. */
    expect(() => assertPopulatable(kind)).toThrow(/M6\.5/);
  });

  it("permits the kinds that have real backend state behind them", () => {
    for (const kind of ["account", "membership", "provider", "entitlement", "rights_decision", "session"] as const) {
      expect(() => assertPopulatable(kind)).not.toThrow();
    }
  });
});

describe("the anatomy has one order", () => {
  it("identity leads and actions come last", () => {
    /* A surface that leads with actions expects to be operated rather than
       understood. */
    expect(ANATOMY_ORDER[0]).toBe("identity");
    expect(ANATOMY_ORDER[ANATOMY_ORDER.length - 1]).toBe("actions");
    expect(ANATOMY_ORDER).toHaveLength(8);
  });
});

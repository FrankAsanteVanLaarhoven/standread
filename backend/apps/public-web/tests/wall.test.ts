import { describe, expect, it } from "vitest";

import {
  CAPACITY_REACHED,
  CAPACITY_UNKNOWN,
  capacityLine,
  capacityOf,
  leaseLine,
  leaseRemainingMs,
  competitionLine,
  kickoffLine,
  refusalLine,
  remainingLine,
  stateLine,
  tileTitle,
} from "@/lib/wall";
import type { Reservation, RightsDecision, WallFixture } from "@/lib/types";

/**
 * The wall reads capacity; it never derives it.
 *
 * The rule these tests hold is the same one `rights-vocabulary.test.ts` holds
 * one layer up: this module may phrase the server's answer and may not compute
 * one. A number invented here would be a second capacity implementation in
 * TypeScript, revised on a different schedule from the first, and the failure
 * mode is offering a member a slot the licence does not have.
 */

function decision(overrides: Partial<RightsDecision> = {}): RightsDecision {
  return {
    decision: "ALLOW",
    mode: "NQFIN_LICENSED",
    provider: null,
    permissions: {},
    reason_codes: [],
    expires_at: null,
    notes: [],
    decision_id: "rgt_test",
    evaluated_at: "2026-08-08T19:00:00Z",
    stream_capacity: 10,
    streams_in_use: 7,
    streams_available: 3,
    ...overrides,
  } as RightsDecision;
}

function reservation(overrides: Partial<Reservation> = {}): Reservation {
  return {
    slot_id: "slt_1",
    content_id: "fix_not_a_real_fixture",
    device_id: "dev_1",
    provider_id: null,
    grant_id: "lic_1",
    started_at: "2026-08-08T19:00:00Z",
    lease_expires_at: "2026-08-08T19:02:00Z",
    rights_decision_id: "rgt_test",
    ...overrides,
  };
}

describe("capacity is read, never computed", () => {
  it("takes all three numbers from the decision", () => {
    const capacity = capacityOf(decision());

    expect([capacity.licensed, capacity.active, capacity.available]).toEqual([10, 7, 3]);
  });

  it("does not recompute what is available from the other two", () => {
    /* The server is the authority even when it disagrees with subtraction. A
       capacity lowered while streams were playing leaves more in use than
       permitted, and a browser "correcting" that to a positive number would
       invent a slot the licence does not have. */
    const capacity = capacityOf(
      decision({ stream_capacity: 2, streams_in_use: 5, streams_available: 0 }),
    );

    expect(capacity.available).toBe(0);
    expect(capacity.full).toBe(true);
  });

  it("distinguishes an unlicensed member from a full one", () => {
    /* Two states that both show no available slots and mean opposite things.
       A member with no licence has not run out of streams; they never had any,
       and telling them the wall is full sends them to close tiles that do not
       exist. */
    const none = capacityOf(
      decision({ stream_capacity: 0, streams_in_use: 0, streams_available: 0 }),
    );
    const full = capacityOf(
      decision({ stream_capacity: 4, streams_in_use: 4, streams_available: 0 }),
    );

    expect([none.granted, none.full]).toEqual([false, false]);
    expect([full.granted, full.full]).toEqual([true, true]);
  });

  it("says nothing rather than 0 of 0 when no grant applied", () => {
    const none = capacityOf(
      decision({ stream_capacity: 0, streams_in_use: 0, streams_available: 0 }),
    );

    expect(capacityLine(none)).toBeNull();
    expect(remainingLine(none)).toBeNull();
  });

  it("phrases the wall's headline from the server's own numbers", () => {
    expect(capacityLine(capacityOf(decision()))).toBe("7 of 10 licensed streams active");
    expect(remainingLine(capacityOf(decision()))).toBe("3 video slots remaining");
  });

  it("does not say 1 slots", () => {
    const one = capacityOf(
      decision({ stream_capacity: 4, streams_in_use: 3, streams_available: 1 }),
    );

    expect(remainingLine(one)).toBe("1 video slot remaining");
  });
});

describe("a capacity refusal never misdescribes the licence", () => {
  it("says the licence is full, not that none covers this", () => {
    /* The distinction a member acts on. Told no licence covers the match, they
       buy a second subscription for something they are already entitled to
       watch; told it is full, they close a tile. */
    const line = refusalLine([CAPACITY_REACHED]);

    expect(line).toContain("already playing");
    expect(line).not.toMatch(/no licence|not licensed|not covered/i);
  });

  it("owns an unestablished count as ours rather than the member's", () => {
    const line = refusalLine([CAPACITY_UNKNOWN]);

    expect(line).toContain("could not establish");
    expect(line).not.toMatch(/your (licence|account)/i);
  });

  it("stays silent on refusals another module already renders", () => {
    /* A second copy of the reason vocabulary here is how the two drift apart.
       Everything else has a factor and a rendering in `lib/rights.ts`. */
    expect(refusalLine(["TERRITORY_NOT_COVERED"])).toBeNull();
    expect(refusalLine([])).toBeNull();
  });
});

describe("a lease is reported as it stands, not as it was hoped", () => {
  it("counts down from a fixed instant rather than from the wall clock", () => {
    const now = new Date("2026-08-08T19:01:15Z");

    expect(leaseRemainingMs(reservation(), now)).toBe(45_000);
    expect(leaseLine(reservation(), now)).toBe("Lease renews in 45s");
  });

  it("crosses to minutes at exactly a minute rather than saying 60s", () => {
    const now = new Date("2026-08-08T19:01:00Z");

    expect(leaseRemainingMs(reservation(), now)).toBe(60_000);
    expect(leaseLine(reservation(), now)).toBe("Lease renews in 1m");
  });

  it("says a lapsed lease has lapsed rather than showing a negative number", () => {
    /* It has already stopped consuming capacity on the server. A member looking
       at a row that holds nothing should be told so, not left to infer it from
       a countdown that went through zero. */
    const now = new Date("2026-08-08T19:05:00Z");

    expect(leaseRemainingMs(reservation(), now)).toBeLessThan(0);
    expect(leaseLine(reservation(), now)).toContain("lapsed");
  });

  it("reads minutes once seconds stop being useful", () => {
    const now = new Date("2026-08-08T19:00:00Z");
    const long = reservation({ lease_expires_at: "2026-08-08T19:05:00Z" });

    expect(leaseLine(long, now)).toBe("Lease renews in 5m");
  });
});

describe("a tile names only what the backend named", () => {
  function fixture(overrides: Partial<WallFixture> = {}): WallFixture {
    return {
      fixture_id: "fix_1",
      home: { mention_id: "men_h", asserted_name: "Northgate United", contested: false },
      away: { mention_id: "men_a", asserted_name: "Rivermouth Athletic", contested: false },
      scheduled_kickoff: "2026-08-09T15:00:00Z",
      competition_id: "cmp_wall",
      competition_name: "Northern Invitational",
      asserted_state: null,
      state_contested: false,
      sources_asserting_state: 0,
      ...overrides,
    };
  }

  const FORMAT = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });

  it("joins two named sides", () => {
    expect(tileTitle(fixture())).toBe("Northgate United v Rivermouth Athletic");
  });

  it("never invents the side the backend left unnamed", () => {
    /* "Northgate United v Away Team" is a fabricated football object on the one
       screen where a reader could least tell. */
    const title = tileTitle(
      fixture({ away: { mention_id: "men_a", asserted_name: null, contested: false } }),
    );

    expect(title).toBe("Northgate United v name not filed");
    expect(title).not.toMatch(/away team|tbc|unknown club/i);
  });

  it("distinguishes a name nobody filed from one sources disputed", () => {
    const disputed = tileTitle(
      fixture({ home: { mention_id: "men_h", asserted_name: null, contested: true } }),
    );

    expect(disputed).toContain("name disputed");
  });

  it("says a kickoff was not filed rather than showing a placeholder date", () => {
    expect(kickoffLine(fixture({ scheduled_kickoff: null }), FORMAT)).toBe("Kickoff not filed");
    expect(kickoffLine(fixture(), FORMAT)).toContain("2026");
  });

  it("never renders scheduled for a status nobody asserted", () => {
    /* It would be right most of the time, which is what makes it dangerous. */
    const line = stateLine(fixture());

    expect(line).toBe("No status filed");
    expect(line).not.toMatch(/scheduled/i);
  });

  it("attributes a status to the number of sources that asserted it", () => {
    expect(stateLine(fixture({ asserted_state: "live", sources_asserting_state: 1 }))).toBe(
      "live — 1 source",
    );
    expect(stateLine(fixture({ asserted_state: "live", sources_asserting_state: 2 }))).toBe(
      "live — 2 sources",
    );
  });

  it("reports a disputed status as disputed rather than choosing one", () => {
    const line = stateLine(
      fixture({ asserted_state: null, state_contested: true, sources_asserting_state: 2 }),
    );

    expect(line).toBe("Status disputed by 2 sources");
  });

  it("says a competition was not filed rather than guessing from the clubs", () => {
    expect(competitionLine(fixture({ competition_name: null }))).toBe("Competition not filed");
    expect(competitionLine(fixture())).toBe("Northern Invitational");
  });
});

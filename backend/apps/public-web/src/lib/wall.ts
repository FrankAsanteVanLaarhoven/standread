import type { Reservation, RightsDecision, WallFixture } from "@/lib/types";

/**
 * How the live wall reads licensed capacity.
 *
 * **Nothing here counts anything.** Every number comes from the rights
 * decision, which the server derived from stored leases. A tally kept in the
 * interface is wrong the moment a second tab opens, a client crashes or a lease
 * lapses — and it is wrong in the direction that offers a member a slot they do
 * not have, which ends with a player asking for a stream the licence did not
 * cover.
 *
 * This module may *phrase* the server's answer. It may not derive one. The
 * distinction is the same one `lib/rights.ts` holds: a second rights
 * implementation in TypeScript, revised on a different schedule from the first,
 * is how a product shows somebody video it was not licensed to show them.
 */

/** The reason code a tile that cannot play is refused with. */
export const CAPACITY_REACHED = "STREAM_CAPACITY_REACHED";

/** The reason code meaning the server could not establish usage and refused
 *  rather than assuming none. A fault on our side, never a fact about the
 *  member's licence, and phrased that way. */
export const CAPACITY_UNKNOWN = "CONCURRENCY_NOT_ESTABLISHED";

export interface Capacity {
  /** Streams the resolved grant permits at once. */
  readonly licensed: number;
  /** Streams already playing against it. */
  readonly active: number;
  /** What is left. Never negative, and never derived here. */
  readonly available: number;
  /** Whether a grant resolved at all. `false` means no licence applied, which
   *  is a different statement from "your licence is full" and must not be
   *  rendered as one. */
  readonly granted: boolean;
  /** Whether the wall is at its limit *and* a licence exists. */
  readonly full: boolean;
}

/** Read capacity out of a decision. Reads; does not compute. */
export function capacityOf(decision: RightsDecision): Capacity {
  const licensed = decision.stream_capacity;
  return {
    licensed,
    active: decision.streams_in_use,
    available: decision.streams_available,
    granted: licensed > 0,
    full: licensed > 0 && decision.streams_available === 0,
  };
}

/**
 * The capacity line, or `null` when there is nothing true to say.
 *
 * `null` rather than "0 of 0" because a member with no video licence has not
 * run out of streams — they never had any, and a meter reading zero of zero
 * invites them to go looking for the tiles they closed.
 */
export function capacityLine(capacity: Capacity): string | null {
  if (!capacity.granted) return null;
  return `${capacity.active} of ${capacity.licensed} licensed streams active`;
}

/** What is left, phrased for a member rather than as an integer. */
export function remainingLine(capacity: Capacity): string | null {
  if (!capacity.granted) return null;
  if (capacity.available === 0) return "No video slots remaining";
  return capacity.available === 1
    ? "1 video slot remaining"
    : `${capacity.available} video slots remaining`;
}

/**
 * Why a tile could not play, in the member's terms.
 *
 * Only the two capacity codes are phrased here. Every other refusal already has
 * a factor and a rendering in `lib/rights.ts`, and a second copy of that
 * vocabulary is how the two drift apart.
 */
export function refusalLine(reasonCodes: readonly string[]): string | null {
  if (reasonCodes.includes(CAPACITY_REACHED)) {
    // Deliberately says the licence covers it. It does — it is merely full, and
    // a member told "no licence covers this" would act on that by buying a
    // second subscription for something they are already entitled to watch.
    return "Every stream this licence permits is already playing. Closing another tile frees one.";
  }
  if (reasonCodes.includes(CAPACITY_UNKNOWN)) {
    return "We could not establish how much of this licence is in use, so no stream was started.";
  }
  return null;
}

/** Milliseconds until a lease lapses, from a fixed instant. Negative when it
 *  already has, which the caller renders rather than hiding. */
export function leaseRemainingMs(reservation: Reservation, now: Date): number {
  return new Date(reservation.lease_expires_at).getTime() - now.getTime();
}

/**
 * A lease, phrased.
 *
 * A lapsed lease says so instead of showing a negative number or being quietly
 * dropped. It has already stopped consuming capacity on the server, and a
 * member looking at a tile that is no longer holding anything should be told
 * that rather than left to infer it.
 */
export function leaseLine(reservation: Reservation, now: Date): string {
  const remaining = leaseRemainingMs(reservation, now);
  if (remaining <= 0) return "Lease lapsed — this slot is no longer holding capacity";
  const seconds = Math.round(remaining / 1000);
  if (seconds < 60) return `Lease renews in ${seconds}s`;
  return `Lease renews in ${Math.round(seconds / 60)}m`;
}


/**
 * How a tile names a fixture the backend did not fully name.
 *
 * Never invents a club. When a side has no agreed name the tile says which side
 * is unnamed and why, because "Northgate United v —" is honest and
 * "Northgate United v Away Team" is a fabricated football object in the one
 * screen where a reader could least tell.
 */
export function tileTitle(fixture: WallFixture): string {
  const home = fixture.home.asserted_name;
  const away = fixture.away.asserted_name;
  if (home && away) return `${home} v ${away}`;
  return `${home ?? sideGap(fixture.home)} v ${away ?? sideGap(fixture.away)}`;
}

/** What to show where a name is missing. Distinguishes the two reasons. */
export function sideGap(side: WallFixture["home"]): string {
  return side.contested ? "name disputed" : "name not filed";
}

/** The kickoff, or the absence of one. Never a placeholder date. */
export function kickoffLine(fixture: WallFixture, formatter: Intl.DateTimeFormat): string {
  if (!fixture.scheduled_kickoff) return "Kickoff not filed";
  return formatter.format(new Date(fixture.scheduled_kickoff));
}

/**
 * The status line.
 *
 * Three outcomes, and the two that are not a state are different from each
 * other. Nobody has said is not the same as sources disagree, and neither is
 * "scheduled" — which would be right most of the time, which is exactly what
 * makes rendering it dangerous.
 */
export function stateLine(fixture: WallFixture): string {
  if (fixture.state_contested) {
    return `Status disputed by ${fixture.sources_asserting_state} sources`;
  }
  if (!fixture.asserted_state) return "No status filed";
  const sources = fixture.sources_asserting_state;
  const word = fixture.asserted_state.replace(/_/g, " ");
  return sources === 1 ? `${word} — 1 source` : `${word} — ${sources} sources`;
}

/** The competition, or its absence. Never guessed from the clubs. */
export function competitionLine(fixture: WallFixture): string {
  return fixture.competition_name ?? "Competition not filed";
}

/**
 * `/v1/wall/fixtures` — every fixture the match domain holds.
 *
 * This shape is assertion-shaped, not match-shaped, and the difference is the
 * whole design. A participant carries a `mention_id` and an `asserted_name`,
 * never an entity and never a name: *"what one or more sources said, which is a
 * weaker claim than a fact"* (match.py:53-56). `asserted_state` is null both
 * when nobody has said anything and when sources disagree, and the two adjacent
 * fields separate those cases — because, in the domain's own words, *"a client
 * treating None as 'scheduled' would be inventing the most common answer"*
 * (match.py:76-79).
 *
 * Consequences for anything mapping this into the UI's `Fixture` contract:
 *
 *  - There is no score, clock, momentum, threat, lineup or venue. `match.py:105`
 *    states the domain derives none of them; this is a refusal, not a gap.
 *  - `asserted_state` cannot be defaulted into `FixtureState`. Doing so would be
 *    precisely the invention the docstring warns against.
 *  - `competition_id` is a match-domain identifier and explicitly NOT the licence
 *    key the rights engine matches entitlements against (match.py:71-73). A
 *    fixture from this list therefore cannot yet be turned into a reservation
 *    request.
 *
 * Authentication: `CustomerDep`. There is no anonymous read.
 */
import { call } from "./server.ts"
import type { TransportDeps } from "./server.ts"

const WALL = "/v1/wall"

/** `WallParticipant` — match.py:44-58. One side of a fixture, as filed. */
export interface WallParticipant {
  /** A mention, never an entity. The domain refuses that conversion and a sweep
   *  asserts no function anywhere performs it. */
  readonly mention_id: string
  /** Null when no team sheet was filed, or when sources filed different names. */
  readonly asserted_name: string | null
  readonly contested: boolean
}

/** `WallFixtureRow` — match.py:61-82. Every field provable, or absent. */
export interface WallFixtureRow {
  readonly fixture_id: string
  readonly home: WallParticipant
  readonly away: WallParticipant
  readonly scheduled_kickoff: string | null
  readonly competition_id: string | null
  readonly competition_name: string | null
  /** The state every source that spoke agrees on. Null means nobody asserted
   *  one OR sources disagree — `state_contested` separates those. */
  readonly asserted_state: string | null
  readonly state_contested: boolean
  readonly sources_asserting_state: number
}

/** `WallFixturesOut` — match.py:85-98. */
export interface WallFixturesOut {
  readonly rows: readonly WallFixtureRow[]
  readonly total: number
  readonly as_of: string
  /** What this answer does not cover, travelling with the rows rather than
   *  documented elsewhere — "what a wall is *not* showing is the part a member
   *  cannot infer from what it is showing". Render these. */
  readonly known_gaps: readonly string[]
}

/**
 * Every fixture in force, oldest kickoff first.
 *
 * Takes no parameters — the route accepts none (match.py:132). No filter, no
 * date window, no competition filter, no pagination.
 */
export function wallFixtures(deps: TransportDeps): Promise<WallFixturesOut> {
  return call<WallFixturesOut>(`${WALL}/fixtures`, {}, deps)
}

/**
 * Whether a row can honestly populate a `FixtureState`.
 *
 * False when no source asserted a state, or when sources disagree. A caller
 * that maps `false` onto "pre" has invented the answer the domain withheld.
 */
export function hasAssertedState(row: WallFixtureRow): boolean {
  return row.asserted_state !== null && !row.state_contested
}

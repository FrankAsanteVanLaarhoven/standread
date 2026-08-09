/**
 * `/v1/wall/fixtures` — every fixture the match domain holds.
 *
 * Two things this endpoint deliberately does NOT provide, both of which the
 * current UI renders today from synthetic data:
 *
 *  1. Score, clock, in-play statistics, win probability, momentum, threat,
 *     lineups and venue. `match.py:105` states the domain derives none of them,
 *     and reconciliation is a later backend milestone. This is a refusal, not
 *     an omission — wiring a scoreboard to this endpoint is not possible, and
 *     leaving the synthetic values running beside real fixtures would be worse
 *     than showing nothing.
 *  2. A licence key. The `competition_id` here is a match-domain identifier and
 *     explicitly not the key the rights engine wants (`match.py:71-73`). Until
 *     a competition→licence binding is exposed, a fixture from this list cannot
 *     be turned into a reservation request. The binding table exists
 *     (tables.py:542); no route reaches it.
 *
 * The wall can therefore be built from this list today only as
 * intelligence-only tiles.
 */
import { call } from "./server.ts"
import type { TransportDeps } from "./server.ts"

const WALL = "/v1/wall"

/**
 * A fixture as the wall holds it — assertion-shaped, not fact-shaped.
 *
 * `asserted_name` and `asserted_state` are nullable because the domain will not
 * invent either, and `state_contested` says outright when sources disagree. A
 * surface that renders only the happy case will silently drop the interesting
 * one.
 */
export interface WallFixture {
  readonly mention_id: string
  readonly competition_id: string
  readonly asserted_name: string | null
  readonly asserted_state: string | null
  readonly state_contested: boolean
  readonly sources_asserting_state: number
}

export interface WallFixtures {
  readonly fixtures: readonly WallFixture[]
  /** The domain's own statement of what it does not answer (match.py:102-107).
   *  Render these; they are the honest half of the contract. */
  readonly known_gaps: readonly string[]
}

/**
 * Every fixture in force.
 *
 * Takes no parameters — the route accepts none (match.py:133). No filter, no
 * date window, no competition filter, no pagination. A UI needing any of those
 * must do it client-side over the full list and should expect that to stop
 * scaling.
 */
export function wallFixtures(deps: TransportDeps): Promise<WallFixtures> {
  return call<WallFixtures>(`${WALL}/fixtures`, {}, deps)
}

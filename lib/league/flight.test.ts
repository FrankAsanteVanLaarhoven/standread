import assert from "node:assert/strict"
import { test } from "node:test"
import { simulate } from "./flight.ts"
import { BALL, SET_PIECES } from "./laws.ts"
import { attackGap, lensCall, squadCall } from "./read.ts"
import { scoreMark } from "./replay.ts"
import type { Player } from "./squad.ts"

const origin = { x: SET_PIECES[0].x, y: BALL.radius, z: SET_PIECES[0].z }

test("the measured far-post strike is still a goal", () => {
  const trace = simulate(origin, { power: 0.86, place: 0.72, curl: 0.05 })
  assert.equal(trace.result, "goal")
})

test("a straight driven kick meets the wall", () => {
  const trace = simulate(origin, { power: 0.7, place: 0, curl: 0 })
  assert.equal(trace.result, "wall")
})

function player(over: Partial<Player> = {}): Player {
  return {
    id: "fpl-1",
    name: "Erling Haaland",
    pos: "FWD",
    price: 140,
    club: "MCI",
    primary: "#6cabdd",
    secondary: "#1c2c5b",
    gw: 0,
    minutes: 900,
    goals: 12,
    assists: 2,
    xg: 9.4,
    xa: 1.1,
    ...over,
  }
}

test("a published score is shown, and a blank score stays v", () => {
  assert.equal(scoreMark(null, null, false, false), "v")
  assert.equal(scoreMark(null, 1, true, false), "v")
  assert.equal(scoreMark(0, 0, true, false), "0–0")
  assert.equal(scoreMark(1, 2, false, true), "1–2")
})

test("the season gap is returns minus expected goals and assists", () => {
  assert.equal(attackGap(player()), 3.5)
  assert.equal(attackGap(player({ minutes: 90 })), null)
  const owed = player({ id: "fpl-2", name: "Alex Smith", goals: 1, assists: 0, xg: 4.2, xa: 0.4 })
  assert.equal(squadCall([player(), owed]), "Erling Haaland is the high mark at +3.5. Alex Smith is the low mark at -3.6.")
  assert.equal(
    lensCall(
      [player({ form: "8.2" }), player({ id: "fpl-2", name: "Alex Smith", form: "2.1" })],
      "form",
    ),
    "Erling Haaland is the high mark at 8.2. Alex Smith is the low mark at 2.1.",
  )
})

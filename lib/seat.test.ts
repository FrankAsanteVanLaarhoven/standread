import assert from "node:assert/strict"
import test from "node:test"

import { planFromSeat } from "./seat.ts"

test("a stored seat is the plan", () => {
  assert.equal(planFromSeat("free"), "free")
  assert.equal(planFromSeat("pro"), "pro")
  assert.equal(planFromSeat("enterprise"), "enterprise")
})

test("a missing or unknown seat is Supporter", () => {
  for (const stored of [null, undefined, "", "admin", "Pro", "professional", "elite"]) {
    assert.equal(planFromSeat(stored), "free", `${String(stored)} was not Supporter`)
  }
})

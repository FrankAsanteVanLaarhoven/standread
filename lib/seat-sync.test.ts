/**
 * The account page and the shell must read one plan.
 *
 * Structural, for the same reason as `profile-tier-writers.test.ts`: the
 * server modules use the `@/` alias, which this runner does not resolve.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"

const root = join(import.meta.dirname, "..")
const session = readFileSync(join(root, "lib", "session.ts"), "utf8")
const profile = readFileSync(join(root, "app", "actions", "profile.ts"), "utf8")
const seatAction = readFileSync(join(root, "app", "actions", "seat.ts"), "utf8")
const store = readFileSync(join(root, "lib", "seat-store.ts"), "utf8")

test("the shell and the account read the same seat", () => {
  assert.match(session, /readSeat\(/)
  assert.match(profile, /readSeat\(/)
  assert.doesNotMatch(session, /p\.tier/)
})

test("choosing a plan writes the seat and not the profile", () => {
  assert.match(seatAction, /writeSeat\(/)
  assert.doesNotMatch(seatAction, /from\(profile\)|assertProfileTierChangeAllowed|lib\/db\/schema/)
  assert.match(store, /standreadSeat/)
  assert.doesNotMatch(store, /from\(profile\)/)
})

test("profile actions do not write the seat", () => {
  assert.doesNotMatch(profile, /writeSeat|standreadSeat/)
})

test("an unknown plan is refused before a session lookup", () => {
  const start = seatAction.indexOf("export async function chooseSeat")
  assert.notEqual(start, -1)
  const body = seatAction.slice(start)
  const guard = body.indexOf("isTier(")
  const firstAwait = body.indexOf("await ")
  assert.ok(guard !== -1 && firstAwait !== -1 && guard < firstAwait)
})

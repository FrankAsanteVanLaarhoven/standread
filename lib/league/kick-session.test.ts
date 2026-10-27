import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { practiceLine } from "./kick-session.ts"

test("training names the flight and leaves the gameweek", () => {
  const line = practiceLine("training", "Corner L", "Bukayo Saka", "goal")
  assert.match(line, /Training\. Bukayo Saka from Corner L/)
  assert.match(line, /reads goal/)
  assert.match(line, /gameweek stays/)
})

test("recovery is a practice kick and not a fitness number", () => {
  const line = practiceLine("recovery", "Penalty", "Erling Haaland", "saved")
  assert.match(line, /Recovery\. Erling Haaland practised Penalty/)
  assert.match(line, /reads saved/)
  assert.match(line, /not a fitness number/)
})

test("only a match strike scores the gameweek", () => {
  const source = readFileSync(new URL("../../components/os/league/league-kick.tsx", import.meta.url), "utf8")
  const calls = source.match(/store\.applyMatch/g) ?? []
  assert.equal(calls.length, 1)
  assert.match(source, /if \(session !== "match"\)/)
})

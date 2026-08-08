/**
 * Tests for the computed Evidence Time Machine reconstruction.
 * ------------------------------------------------------------
 * Uses the real `EvidenceAssertion` contract and asserts that scrubbing an
 * `as_of` instant backwards/forwards reconstructs the believed state PURELY
 * from the assertion log — including supersession evaluated relative to the
 * scrub position (a later correction does not exist yet when scrubbed before).
 *
 *   node --experimental-strip-types --test lib/contracts/time-machine.test.ts
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import type { EvidenceAssertion } from "@/lib/contracts"
import { clockToMs, isSettled, logExtent, reconstructAsOf, timelineMarkers } from "./time-machine.ts"

/* The canonical contested-penalty timeline (mirrors the synthetic builder):
 * tracking flags contact → a second angle corroborates → officials award a
 * penalty (conflict) → VAR confirms, superseding the on-field conflict. */
function assertion(
  over: Partial<EvidenceAssertion> & Pick<EvidenceAssertion, "id" | "at" | "status">,
): EvidenceAssertion {
  return {
    statement: "…",
    provenance: {
      sourceId: "src",
      sourceName: "Source",
      assertedAt: over.at,
      independentLineages: 1,
      warnings: [],
    },
    supersedes: null,
    ...over,
  }
}

function log(): EvidenceAssertion[] {
  return [
    assertion({ id: "a1", at: "67:02.000", status: "asserted", statement: "Contact flagged by optical tracking." }),
    assertion({ id: "a2", at: "67:14.220", status: "corroborated", statement: "Second angle corroborates.", supersedes: "a1" }),
    assertion({ id: "a3", at: "68:40.000", status: "conflict", statement: "On-field decision: penalty. Under review." }),
    assertion({ id: "a4", at: "70:05.000", status: "confirmed", statement: "VAR confirms penalty. Decision final.", supersedes: "a3" }),
  ]
}

const at = (clock: string) => clockToMs(clock)

test("clockToMs parses MM:SS.mmm and orders correctly", () => {
  assert.equal(clockToMs("67:02.000"), 67 * 60_000 + 2_000)
  assert.ok(clockToMs("67:02.000") < clockToMs("67:14.220"))
  assert.ok(clockToMs("68:40.000") < clockToMs("70:05.000"))
  assert.equal(clockToMs(""), 0)
  assert.equal(clockToMs("garbage"), 0)
})

test("nothing is known before the first assertion", () => {
  const f = reconstructAsOf(log(), at("60:00.000"))
  assert.equal(f.currentId, null)
  assert.equal(f.status, "pending")
  assert.equal(f.confidence, "UNVERIFIABLE")
})

test("a single tracking flag is only an unverifiable claim", () => {
  const f = reconstructAsOf(log(), at("67:05.000"))
  assert.equal(f.currentId, "a1")
  assert.equal(f.confidence, "UNVERIFIABLE")
  assert.equal(f.contested, false)
})

test("a second angle corroborates and supersedes the first flag", () => {
  const f = reconstructAsOf(log(), at("67:20.000"))
  assert.equal(f.currentId, "a2")
  assert.equal(f.confidence, "PARTIALLY_CORROBORATED")
  assert.ok(f.supersededIds.includes("a1"))
})

test("an on-field penalty stands as contested before VAR", () => {
  const f = reconstructAsOf(log(), at("69:00.000"))
  assert.equal(f.currentId, "a3")
  assert.equal(f.contested, true)
  assert.equal(f.confidence, "CONTESTED")
  // a4 has not happened yet, so a3 is NOT superseded at this instant.
  assert.ok(!f.supersededIds.includes("a3"))
})

test("VAR confirmation supersedes the on-field conflict once it occurs", () => {
  const f = reconstructAsOf(log(), at("70:30.000"))
  assert.equal(f.currentId, "a4")
  assert.equal(f.contested, false)
  assert.equal(f.confidence, "OFFICIALLY_CONFIRMED")
  assert.ok(f.supersededIds.includes("a3"))
})

test("supersession is evaluated relative to the scrub position", () => {
  // Scrubbed before VAR, the conflict is live; scrubbed after, it is resolved.
  assert.equal(reconstructAsOf(log(), at("69:00.000")).contested, true)
  assert.equal(reconstructAsOf(log(), at("70:30.000")).contested, false)
})

test("timeline markers are distinct and ascending", () => {
  const marks = timelineMarkers(log())
  assert.equal(marks.length, 4)
  assert.deepEqual(
    marks.map((m) => m.atMs),
    [...marks.map((m) => m.atMs)].sort((x, y) => x - y),
  )
})

test("log extent spans first to last assertion", () => {
  const ext = logExtent(log())
  assert.equal(ext.startMs, clockToMs("67:02.000"))
  assert.equal(ext.endMs, clockToMs("70:05.000"))
})

test("isSettled is true only once the log reaches confirmed", () => {
  assert.equal(isSettled(log()), true)
  const unsettled = log().slice(0, 3) // ends on the conflict
  assert.equal(isSettled(unsettled), false)
})

test("empty log extent is zero-width", () => {
  assert.deepEqual(logExtent([]), { startMs: 0, endMs: 0 })
})

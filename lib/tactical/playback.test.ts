import assert from "node:assert/strict"
import { test } from "node:test"
import { playbackSegment } from "./playback.ts"

test("playback starts on the first stored frame", () => {
  const step = playbackSegment(0, 3)
  assert.deepEqual(step, { seg: 0, f: 0 })
})

test("a clock that steps backwards still names a stored frame", () => {
  const step = playbackSegment(-20, 4)
  assert.ok(step)
  assert.ok(step.seg >= 0 && step.seg <= 2)
})

test("the last pair is the furthest the blend can reach", () => {
  const step = playbackSegment(1400 * 2 - 1, 3)
  assert.equal(step?.seg, 1)
})

import assert from "node:assert/strict"
import { test } from "node:test"
import {
  DEFAULT_REALITY_LAYOUT,
  parseRealityLayout,
  pitchReadingColumns,
  resizeDecisionWidth,
  resizePitchHeight,
  resizePitchShare,
} from "./layout.ts"

test("a missing layout falls back to the open panels", () => {
  assert.deepEqual(parseRealityLayout(null), DEFAULT_REALITY_LAYOUT)
  assert.deepEqual(parseRealityLayout("not-json"), DEFAULT_REALITY_LAYOUT)
})

test("panel sizes stay inside the rails", () => {
  const layout = parseRealityLayout(JSON.stringify({ pitchShare: 99, pitchHeight: 8, decisionWidth: 20, pitchMode: "wide" }))
  assert.equal(layout.pitchShare, 72)
  assert.equal(layout.pitchHeight, 112)
  assert.equal(layout.decisionWidth, 240)
  assert.equal(layout.pitchMode, "open")
})

test("the pitch and the reading cannot both be hidden", () => {
  const layout = parseRealityLayout(JSON.stringify({ pitchMode: "hidden", readingMode: "hidden" }))
  assert.equal(layout.pitchMode, "hidden")
  assert.equal(layout.readingMode, "open")
})

test("the drag steps stay inside the rails", () => {
  assert.equal(resizePitchShare(70, 20), 72)
  assert.equal(resizePitchShare(30, -10), 28)
  assert.equal(resizePitchHeight(400, 40), 420)
  assert.equal(resizeDecisionWidth(250, -30), 240)
})

test("open panels share the row around the drag bar", () => {
  assert.equal(pitchReadingColumns(DEFAULT_REALITY_LAYOUT), "52fr 12px 48fr")
  assert.equal(pitchReadingColumns({ ...DEFAULT_REALITY_LAYOUT, pitchMode: "collapsed" }), "44px 12px minmax(0,1fr)")
  assert.equal(pitchReadingColumns({ ...DEFAULT_REALITY_LAYOUT, readingMode: "hidden" }), "minmax(0,1fr)")
})

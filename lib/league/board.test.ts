import assert from "node:assert/strict"
import { test } from "node:test"
import { addPlayer, arrowsAfterMove, arrowsAfterRemove, type BoardArrow, type Mark } from "./board.ts"

function mark(over: Partial<Mark> = {}): Mark {
  return { id: "m-1", playerId: "p-1", side: "home", x: 0, z: 10, ...over }
}

function arrow(over: Partial<BoardArrow> = {}): BoardArrow {
  return { id: "a-1", kind: "pass", x1: 0, z1: 10, x2: 4, z2: 0, fromId: "m-1", toId: "m-2", ...over }
}

test("a player already on the pitch is refused", () => {
  const placed = addPlayer([mark()], "p-1", "away", { x: 2, z: 2 }, "m-2")
  assert.equal(placed.error, "That player is already on the pitch.")
  assert.equal(placed.marks.length, 1)
})

test("a side stops at 16 players", () => {
  const marks = Array.from({ length: 16 }, (_, index) => mark({ id: `m-${index}`, playerId: `p-${index}`, x: index }))
  const placed = addPlayer(marks, "p-new", "home", { x: 0, z: 0 }, "m-new")
  assert.equal(placed.error, "That side already has 16 players. Remove one first.")
  assert.equal(placed.marks.length, 16)
})

test("a pass stays on the player who moves", () => {
  const moved = arrowsAfterMove([arrow()], "m-1", { x: 0, z: 10 }, { x: 3, z: 12 })
  assert.equal(moved[0].x1, 3)
  assert.equal(moved[0].z1, 12)
  assert.equal(moved[0].x2, 4)
  assert.equal(moved[0].z2, 0)
})

test("taking a player off lifts their pass and an older line that touched them", () => {
  const owned = arrow()
  const older = arrow({ id: "a-old", fromId: undefined, toId: undefined, x1: 0.2, z1: 10.1, x2: 8, z2: -4 })
  const other = arrow({ id: "a-other", fromId: "m-9", toId: "m-8", x1: 0.1, z1: 10, x2: 1, z2: 1 })
  const left = arrowsAfterRemove([owned, older, other], mark())
  assert.deepEqual(left.map((item) => item.id), ["a-other"])
})

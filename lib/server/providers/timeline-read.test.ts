import assert from "node:assert/strict"
import { test } from "node:test"
import { readStats, readTimeline } from "./timeline-read.ts"

test("a timeline row keeps the published minute and player", () => {
  const rows = readTimeline([
    {
      idTimeline: "1",
      strTimeline: "Card",
      strTimelineDetail: "Yellow Card",
      strHome: "No",
      strPlayer: "Ethan Ampadu",
      strAssist: "",
      intTime: "29",
      strTeam: "Leeds United",
      strCutout: "https://r2.thesportsdb.com/images/media/player/cutout/a.png",
    },
  ])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].kind, "Card · Yellow Card")
  assert.equal(rows[0].minute, 29)
  assert.equal(rows[0].player, "Ethan Ampadu")
  assert.equal(rows[0].side, "away")
  assert.equal(rows[0].other, null)
  assert.ok(rows[0].photo?.startsWith("https://"))
})

test("a missing minute stays missing", () => {
  const rows = readTimeline([{ idTimeline: "2", strTimeline: "Goal", intTime: "", strPlayer: "A" }])
  assert.equal(rows[0].minute, null)
  assert.equal(rows[0].player, "A")
})

test("a stat needs both published numbers", () => {
  const rows = readStats([
    { strStat: "Shots insidebox", intHome: "8", intAway: "7" },
    { strStat: "Expected goals", intHome: "1.2", intAway: null },
  ])
  assert.deepEqual(rows, [{ label: "Shots insidebox", home: 8, away: 7 }])
})

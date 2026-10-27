import assert from "node:assert/strict"
import { test } from "node:test"
import { readEventContext, readLineup } from "./lineup-read.ts"

test("a lineup row keeps the published role and drops a non-https portrait", () => {
  const rows = readLineup([
    {
      idLineup: "1",
      strPlayer: "Luke O'Nien",
      strTeam: "Sunderland",
      strHome: "Yes",
      strPosition: "Centre-Back",
      intSquadNumber: "13",
      strSubstitute: "No",
      strCutout: "http://example.com/luke.png",
      strThumb: "https://r2.thesportsdb.com/images/media/player/thumb/luke.png",
    },
    { strPlayer: "", strPosition: "Goalkeeper" },
    {
      strPlayer: "Dominic Calvert-Lewin",
      strHome: "No",
      strPosition: "Centre-Forward",
      strSubstitute: "Yes",
      strCutout: "https://r2.thesportsdb.com/images/media/player/cutout/dom.png",
    },
  ])
  assert.equal(rows.length, 2)
  assert.equal(rows[0].name, "Luke O'Nien")
  assert.equal(rows[0].role, "Centre-Back")
  assert.equal(rows[0].side, "home")
  assert.equal(rows[0].substitute, false)
  assert.equal(rows[0].photo, "https://r2.thesportsdb.com/images/media/player/thumb/luke.png")
  assert.equal(rows[1].substitute, true)
  assert.equal(rows[1].photo, "https://r2.thesportsdb.com/images/media/player/cutout/dom.png")
})

test("a blank weather string and a missing formation stay empty", () => {
  const context = readEventContext({
    events: [{ strVenue: "Stadium of Light", strWeather: "", strOfficial: "null", strHomeFormation: "4-3-3" }],
  })
  assert.equal(context.venue, "Stadium of Light")
  assert.equal(context.weather, null)
  assert.equal(context.official, null)
  assert.equal(context.homeFormation, "4-3-3")
  assert.equal(context.awayFormation, null)
})

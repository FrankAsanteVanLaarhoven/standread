import assert from "node:assert/strict"
import { test } from "node:test"
import { EMPTY_CONTEXT } from "../server/providers/lineup-read.ts"
import { buildMatchReading, namedPeople, observedSample, READING_SECTIONS, readingHtml, type ReadingInput } from "./reading.ts"

function input(over: Partial<ReadingInput> = {}): ReadingInput {
  return {
    fixture: {
      fixtureId: "tsdb-1",
      competition: "English Premier League",
      home: "Sunderland",
      away: "Leeds United",
      state: "ft",
      clock: 90,
      score: "0–0",
      dataState: "REAL_DATA",
      venue: null,
      official: null,
    },
    events: [],
    stats: [],
    players: [],
    context: { ...EMPTY_CONTEXT },
    observed: null,
    generatedAt: "2026-10-27T12:00:00.000Z",
    ...over,
  }
}

test("every requested heading is in the reading", () => {
  const doc = buildMatchReading(input())
  assert.deepEqual(
    doc.sections.map((section) => section.id),
    READING_SECTIONS.map((section) => section.id),
  )
  assert.equal(doc.provenance.positionsRecorded, false)
  assert.equal(doc.provenance.playback, "not in the feed")
})

test("an empty feed does not invent a placement percentage", () => {
  const doc = buildMatchReading(input())
  const placement = doc.sections.find((section) => section.id === "placement")
  assert.equal(placement?.status, "not_in_feed")
  const joined = placement?.body.join(" ") ?? ""
  assert.match(joined, /not in the feed/)
  assert.doesNotMatch(joined, /\d/)
  const html = readingHtml(doc)
  assert.match(html, /Placement percentage: not in the feed/)
  assert.doesNotMatch(html, /xThreat|Optical Tracking|momentum/i)
})

test("a published possession count is quoted and stays out of placement", () => {
  const doc = buildMatchReading(
    input({
      stats: [
        { label: "Ball Possession", home: 61, away: 39 },
        { label: "Free Kicks", home: 14, away: 10 },
      ],
    }),
  )
  const possession = doc.sections.find((section) => section.id === "possession")
  assert.equal(possession?.status, "published")
  assert.match(possession?.body.join(" ") ?? "", /Sunderland 61/)
  const placement = doc.sections.find((section) => section.id === "placement")?.body.join(" ") ?? ""
  assert.doesNotMatch(placement, /61/)
  const phases = doc.sections.find((section) => section.id === "phases")?.body.join(" ") ?? ""
  assert.match(phases, /Free Kicks: Sunderland 14/)
  assert.match(phases, /Free-kick distance: not in the feed/)
})

test("a named goalkeeper does not gain a dive preference", () => {
  const doc = buildMatchReading(
    input({
      players: [
        {
          id: "k",
          name: "Robin Roefs",
          team: "Sunderland",
          side: "home",
          role: "Goalkeeper",
          number: "1",
          substitute: false,
          photo: "https://r2.thesportsdb.com/images/media/player/cutout/k.png",
        },
      ],
    }),
  )
  const keeper = doc.sections.find((section) => section.id === "goalkeeper")
  assert.match(keeper?.body.join(" ") ?? "", /Robin Roefs/)
  const body = keeper?.body.join(" ") ?? ""
  assert.match(body, /were not published/)
  assert.doesNotMatch(body, /dives left|dives right|prefers to punch|prefers to catch/i)
})

test("a synthetic scene is not treated as observed tracking", () => {
  const sample = observedSample(
    {
      trackingState: "UNAVAILABLE",
      asOf: "58:00",
      players: [{ displayName: "Haaland", team: "home", role: "FW", x: 62, y: 50, imageRights: "UNKNOWN", imageRef: null }],
      ball: { x: 50, y: 50 },
    },
    false,
  )
  assert.equal(sample, null)
})

test("a timeline name is kept when the lineup did not list them", () => {
  const people = namedPeople(
    [],
    [
      {
        id: "g",
        kind: "Goal",
        minute: 12,
        player: "Dominic Calvert-Lewin",
        other: null,
        team: "Leeds United",
        side: "away",
        photo: "https://r2.thesportsdb.com/images/media/player/cutout/dom.png",
      },
    ],
  )
  assert.equal(people.length, 1)
  assert.equal(people[0].source, "timeline")
  assert.equal(people[0].role, null)
  assert.equal(people[0].photo?.startsWith("https://"), true)
})

test("an observed frame keeps the licensed portrait and drops an unlicensed one", () => {
  const sample = observedSample(
    {
      trackingState: "LIVE_TRACKING",
      asOf: "58:00",
      players: [
        {
          displayName: "Ada Keel",
          team: "home",
          role: "GK",
          x: 8,
          y: 50,
          imageRights: "LICENSED",
          imageRef: "https://example.com/ada.png",
        },
        {
          displayName: "Jon Marsh",
          team: "away",
          role: "DF",
          x: 80,
          y: 40,
          imageRights: "UNKNOWN",
          imageRef: "https://example.com/jon.png",
        },
      ],
      ball: { x: 54, y: 46 },
    },
    true,
  )
  assert.equal(sample?.players[0].photo, "https://example.com/ada.png")
  assert.equal(sample?.players[1].photo, null)
  assert.equal(sample?.ball?.x, 54)
})

import assert from "node:assert/strict"
import test from "node:test"

import type { TacticalScene } from "../contracts/index.ts"
import type { PublishedPlayer } from "../server/providers/lineup-read.ts"
import { boardRole, readSquadRows, withPublishedLineup, withPublishedSquad, type SquadPlayer } from "./lineup-board.ts"

function player(partial: Partial<PublishedPlayer> & Pick<PublishedPlayer, "name" | "side">): PublishedPlayer {
  return {
    id: partial.id ?? partial.name,
    name: partial.name,
    team: partial.team ?? null,
    side: partial.side,
    role: partial.role ?? null,
    number: partial.number ?? null,
    substitute: partial.substitute ?? false,
    photo: partial.photo ?? null,
  }
}

function scene(): TacticalScene {
  return {
    fixtureId: "tsdb-1",
    asOf: "0:00",
    period: "PRE",
    trackingState: "UNAVAILABLE",
    observability: "DERIVED",
    homeFormation: "4-3-3",
    awayFormation: "4-2-3-1",
    players: [
      {
        playerId: "old",
        teamId: "home-club",
        team: "home",
        shirtNumber: 9,
        displayName: "Silva",
        imageRef: null,
        imageRights: "UNKNOWN",
        role: "FW",
        x: 40,
        y: 40,
        vx: 0,
        vy: 0,
        confidence: "UNVERIFIABLE",
      },
    ],
    ball: { x: 50, y: 50, vx: 0, vy: 0 },
    coverage: "UNVERIFIABLE",
    source: "synthetic:reconstruction",
    dataState: "SYNTHETIC_DEMO",
  }
}

function side(prefix: string, team: "home" | "away"): PublishedPlayer[] {
  const roles = ["Goalkeeper", "Defender", "Defender", "Defender", "Defender", "Midfielder", "Midfielder", "Midfielder", "Forward", "Forward", "Forward"]
  return roles.map((role, index) =>
    player({
      id: `${prefix}-${index}`,
      name: `${prefix} ${index + 1}`,
      side: team,
      role,
      number: String(index + 1),
      photo: index === 0 ? `https://example.com/${prefix}.png` : "http://example.com/plain.png",
    }),
  )
}

test("a goalkeeper, a defender, a midfielder and a forward map to board roles", () => {
  assert.equal(boardRole("Goalkeeper"), "GK")
  assert.equal(boardRole("Goalkeeping Coach"), null)
  assert.equal(boardRole("Wing-Back"), "DF")
  assert.equal(boardRole("Central Midfield"), "MF")
  assert.equal(boardRole("Left Wing"), "FW")
  assert.equal(boardRole(""), null)
})

test("a published lineup replaces the synthetic names and keeps formation spots", () => {
  const next = withPublishedLineup(scene(), [...side("Home", "home"), ...side("Away", "away")], "4-3-3", "4-2-3-1")
  assert.ok(next)
  assert.equal(next?.source, "published-lineup-on-formation")
  assert.equal(next?.trackingState, "UNAVAILABLE")
  assert.equal(next?.players.some((item) => item.displayName === "Silva"), false)
  const keeper = next?.players.find((item) => item.displayName === "Home 1")
  assert.equal(keeper?.x, 5)
  assert.equal(keeper?.y, 50)
  assert.equal(keeper?.imageRef, "https://example.com/Home.png")
  assert.equal(keeper?.imageRights, "UNKNOWN")
  const awayKeeper = next?.players.find((item) => item.displayName === "Away 1")
  assert.equal(awayKeeper?.x, 95)
  assert.equal(awayKeeper?.imageRef, "https://example.com/Away.png")
  assert.equal(next?.players.filter((item) => item.team === "home").length, 11)
  assert.equal(next?.players.every((item) => item.x >= 0 && item.x <= 100 && item.y >= 0 && item.y <= 100), true)
})

test("a non-https portrait and a short lineup are dropped", () => {
  const thin = side("Home", "home").slice(0, 6)
  assert.equal(withPublishedLineup(scene(), [...thin, ...side("Away", "away")], null, null), null)
  const next = withPublishedLineup(scene(), [...side("Home", "home"), ...side("Away", "away")], null, null)
  const plain = next?.players.find((item) => item.displayName === "Home 2")
  assert.equal(plain?.imageRef, null)
})

test("a substitute is not given a pitch slot", () => {
  const home = side("Home", "home")
  home.push(player({ id: "sub", name: "Bench Player", side: "home", role: "Forward", substitute: true, number: "20" }))
  const next = withPublishedLineup(scene(), [...home, ...side("Away", "away")], "4-3-3", null)
  assert.equal(next?.players.some((item) => item.displayName === "Bench Player"), false)
})

function squad(prefix: string, roles: string[]): SquadPlayer[] {
  return roles.map((role, index) => ({
    id: `${prefix}-${index}`,
    name: `${prefix} ${index + 1}`,
    role,
    number: String(index + 1),
    photo: index === 0 ? `https://example.com/${prefix}.png` : null,
    active: true,
  }))
}

const HOME_433 = ["Goalkeeper", "Defender", "Defender", "Defender", "Defender", "Midfielder", "Midfielder", "Midfielder", "Forward", "Forward", "Forward"]
const AWAY_4231 = ["Goalkeeper", "Defender", "Defender", "Defender", "Defender", "Midfielder", "Midfielder", "Midfielder", "Midfielder", "Midfielder", "Forward"]

test("a published squad replaces the reconstruction and keeps the portrait https-only", () => {
  const next = withPublishedSquad(scene(), squad("Home", HOME_433), squad("Away", AWAY_4231))
  assert.ok(next)
  assert.equal(next?.source, "published-squad-on-formation")
  assert.equal(next?.trackingState, "UNAVAILABLE")
  assert.equal(next?.dataState, "SYNTHETIC_DEMO")
  assert.equal(next?.players.some((item) => item.displayName === "Silva"), false)
  const keeper = next?.players.find((item) => item.displayName === "Home 1")
  assert.equal(keeper?.x, 5)
  assert.equal(keeper?.y, 50)
  assert.equal(keeper?.imageRef, "https://example.com/Home.png")
  assert.equal(keeper?.imageRights, "UNKNOWN")
  const awayKeeper = next?.players.find((item) => item.displayName === "Away 1")
  assert.equal(awayKeeper?.x, 95)
  assert.equal(next?.players.filter((item) => item.team === "home").length, 11)
  assert.equal(next?.players.filter((item) => item.team === "away").length, 11)
})

test("a short squad side is omitted and the other side keeps its portraits", () => {
  const next = withPublishedSquad(scene(), squad("Home", HOME_433).slice(0, 3), squad("Away", AWAY_4231))
  assert.ok(next)
  assert.equal(next?.players.some((item) => item.team === "home"), false)
  assert.equal(next?.players.some((item) => item.displayName === "Silva"), false)
  assert.equal(next?.players.some((item) => item.team === "away" && item.imageRef === "https://example.com/Away.png"), true)
})

test("two short squads leave the reconstruction", () => {
  assert.equal(
    withPublishedSquad(scene(), squad("Home", HOME_433).slice(0, 3), squad("Away", AWAY_4231).slice(0, 3)),
    null,
  )
})

test("a forward does not fill an empty defender slot, and a higher number waits", () => {
  const home = squad("Home", HOME_433).filter((item) => item.role !== "Defender")
  home.push(
    { id: "d-late", name: "Late Defender", role: "Defender", number: "40", photo: null, active: true },
    { id: "d-2", name: "Second Defender", role: "Defender", number: "2", photo: null, active: true },
    { id: "d-3", name: "Third Defender", role: "Defender", number: "3", photo: null, active: true },
    { id: "d-4", name: "Fourth Defender", role: "Defender", number: "4", photo: "http://example.com/nope.png", active: true },
    { id: "d-5", name: "Fifth Defender", role: "Defender", number: "5", photo: null, active: true },
    { id: "gone", name: "Retired Defender", role: "Defender", number: "6", photo: "https://example.com/gone.png", active: false },
  )
  const next = withPublishedSquad(scene(), home, squad("Away", AWAY_4231))
  assert.ok(next)
  const defenders = next?.players.filter((item) => item.team === "home" && item.role === "DF") ?? []
  assert.equal(defenders.length, 4)
  assert.equal(defenders.some((item) => item.displayName === "Fifth Defender"), true)
  assert.equal(defenders.some((item) => item.displayName === "Late Defender"), false)
  assert.equal(defenders.some((item) => item.displayName === "Retired Defender"), false)
  assert.equal(defenders.some((item) => item.displayName.startsWith("Home")), false)
  const fourth = defenders.find((item) => item.displayName === "Fourth Defender")
  assert.equal(fourth?.imageRef, null)
})

test("a squad row keeps an https cutout and drops a departed player", () => {
  const rows = readSquadRows([
    { idPlayer: "1", strPlayer: "Ada", strPosition: "Goalkeeper", strNumber: "1", strCutout: "http://example.com/a.png", strThumb: "https://example.com/a.png" },
    { idPlayer: "1", strPlayer: "Ada Again", strPosition: "Goalkeeper" },
    { idPlayer: "2", strPlayer: "Ben", strPosition: "Manager" },
    { strPlayer: "No Id", strPosition: "Defender" },
    { idPlayer: "3", strPlayer: "Cara", strPosition: "Defender", strStatus: "Retired", strCutout: "https://example.com/c.png" },
  ])
  assert.equal(rows.length, 3)
  assert.equal(rows[0]?.photo, "https://example.com/a.png")
  assert.equal(rows[0]?.name, "Ada")
  assert.equal(rows.find((item) => item.name === "Cara")?.active, false)
})

test("a missing squad number is not presented as published", () => {
  const home = side("Home", "home").map((item, index) => (index === 3 ? { ...item, number: null } : item))
  const next = withPublishedLineup(scene(), [...home, ...side("Away", "away")], null, null)
  const missing = next?.players.find((item) => item.displayName === "Home 4")
  assert.equal(missing?.numberPublished, false)
})

import assert from "node:assert/strict"
import test from "node:test"

import { portraitSrc } from "./portrait.ts"

test("a published portrait host is proxied and every other url is dropped", () => {
  assert.equal(
    portraitSrc("https://r2.thesportsdb.com/images/media/player/cutout/a.png"),
    "/api/tactical/portrait?src=https%3A%2F%2Fr2.thesportsdb.com%2Fimages%2Fmedia%2Fplayer%2Fcutout%2Fa.png",
  )
  assert.equal(portraitSrc("https://resources.premierleague.com/premierleague/photos/players/110x140/p1.png")?.startsWith("/api/tactical/portrait?src="), true)
  assert.equal(portraitSrc("http://r2.thesportsdb.com/images/a.png"), null)
  assert.equal(portraitSrc("https://example.com/images/a.png"), null)
  assert.equal(portraitSrc(null), null)
})

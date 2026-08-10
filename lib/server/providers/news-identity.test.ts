/**
 * Regression tests for news item identity.
 *
 * The defect: identity was the first twenty base64 characters of the URL, which
 * is fifteen bytes of input. Every Guardian article shares the prefix
 * `https://www.the`, so every Guardian article shared an id, and React rendered
 * a list with duplicate keys.
 *
 * The first test below is the defect itself, expressed as the property that was
 * false. It fails against the old algorithm and passes against the new one.
 *
 *   node --experimental-strip-types --test lib/server/providers/news-identity.test.ts
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import { canonicaliseUrl, newsId, newsIdentity } from "./news-identity.ts"

const GUARDIAN = "The Guardian"

/* ---------- A. the collision that produced the warning ---------- */

test("REGRESSION: two Guardian URLs sharing a long prefix get different ids", () => {
  const first = newsId(
    GUARDIAN,
    "https://www.theguardian.com/football/2026/aug/09/arsenal-match-report",
    "One report",
  )
  const second = newsId(
    GUARDIAN,
    "https://www.theguardian.com/football/2026/aug/09/chelsea-match-report",
    "Another report",
  )

  assert.notEqual(first, second)
})

test("REGRESSION: a whole page of one publisher produces a whole page of unique ids", () => {
  // The realistic shape of the bug: one feed, many articles, one shared prefix.
  const ids = Array.from({ length: 40 }, (_, i) =>
    newsId(GUARDIAN, `https://www.theguardian.com/football/2026/aug/09/article-${i}`, `Story ${i}`),
  )
  assert.equal(new Set(ids).size, ids.length, "ids collided within a single feed")
})

test("the old algorithm really did collide — the guard is not vacuous", () => {
  // Reproduces the removed expression, so this file documents why it went.
  const old = (source: string, url: string) =>
    `news-${source}-${Buffer.from(url).toString("base64").slice(0, 20)}`

  const a = old(GUARDIAN, "https://www.theguardian.com/football/2026/aug/09/arsenal")
  const b = old(GUARDIAN, "https://www.theguardian.com/football/2026/aug/09/chelsea")

  assert.equal(a, b, "the premise of this regression suite no longer holds")
})

/* ---------- B. determinism ---------- */

test("the same article always gets the same id", () => {
  const url = "https://feeds.bbci.co.uk/sport/football/12345"
  const once = newsId("BBC Sport", url, "Title")
  const again = newsId("BBC Sport", url, "Title")

  assert.equal(once, again)
  assert.match(once, /^news-[0-9a-f]{24}$/)
})

test("a different title does not change the id when the URL is the same", () => {
  // The URL identifies the article; a re-headline is the same piece.
  const url = "https://www.theguardian.com/football/2026/aug/09/story"
  assert.equal(newsId(GUARDIAN, url, "First headline"), newsId(GUARDIAN, url, "Revised headline"))
})

/* ---------- C. tracking parameters ---------- */

test("tracking-parameter variants of one article share an id", () => {
  const bare = "https://www.theguardian.com/football/2026/aug/09/story"
  const tagged = `${bare}?utm_source=twitter&utm_medium=social&fbclid=abc123&gclid=xyz`

  assert.equal(newsId(GUARDIAN, bare, "t"), newsId(GUARDIAN, tagged, "t"))
})

test("a fragment does not change identity", () => {
  const bare = "https://www.theguardian.com/football/2026/aug/09/story"
  assert.equal(newsId(GUARDIAN, bare, "t"), newsId(GUARDIAN, `${bare}#comments`, "t"))
})

test("MUTATION: a meaningful query parameter is NOT stripped", () => {
  // Over-canonicalising is the opposite failure — merging two real articles.
  const one = "https://example.test/football?page=1"
  const two = "https://example.test/football?page=2"
  assert.notEqual(newsId("Custom feed", one, "t"), newsId("Custom feed", two, "t"))
})

test("canonicalisation keeps non-tracking parameters", () => {
  const canonical = canonicaliseUrl("https://example.test/a?id=7&utm_campaign=x#frag")
  assert.ok(canonical.includes("id=7"))
  assert.ok(!canonical.includes("utm_campaign"))
  assert.ok(!canonical.includes("#frag"))
})

/* ---------- D. source is part of identity ---------- */

test("two sources syndicating one URL do not share an id", () => {
  const url = "https://example.test/football/story"
  assert.notEqual(newsId("BBC Sport", url, "t"), newsId(GUARDIAN, url, "t"))
})

test("the source/url separator cannot be forged by concatenation", () => {
  // A newline appears in neither a feed name nor a URL, so no pair of values
  // can produce another pair's identity string.
  assert.notEqual(newsIdentity("a", "b", "t"), newsIdentity("a\nb", "", "t"))
})

/* ---------- fallbacks ---------- */

test("an unparseable URL is preserved rather than discarded", () => {
  assert.equal(canonicaliseUrl("not a url"), "not a url")
  assert.notEqual(newsId("s", "not a url", "t"), newsId("s", "also not a url", "t"))
})

test("the title identifies an item only when there is no URL", () => {
  assert.equal(newsIdentity("s", "", "A headline"), "s\nA headline")
  assert.notEqual(newsId("s", "", "One headline"), newsId("s", "", "Other headline"))
})

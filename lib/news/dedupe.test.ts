import assert from "node:assert/strict"
import { test } from "node:test"
import { dedupeNews } from "./dedupe.ts"

test("a re-headlined link stays as one row, the newer headline", () => {
  const id = "news-d57cbe709d43e0eef6c607bd"
  const rows = dedupeNews([
    { id, title: "First headline", publishedAt: "2026-10-26T10:00:00.000Z" },
    { id, title: "Revised headline", publishedAt: "2026-10-27T10:00:00.000Z" },
  ])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].title, "Revised headline")
})

test("the same headline from two rows stays once", () => {
  const rows = dedupeNews([
    { id: "news-a", title: "City win", publishedAt: "2026-10-27T09:00:00.000Z" },
    { id: "news-b", title: "  City Win ", publishedAt: "2026-10-27T08:00:00.000Z" },
    { id: "news-c", title: "Another match", publishedAt: "2026-10-27T11:00:00.000Z" },
  ])
  assert.deepEqual(rows.map((row) => row.id), ["news-c", "news-a"])
})

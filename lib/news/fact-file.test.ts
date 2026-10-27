import assert from "node:assert/strict"
import { test } from "node:test"

import {
  FACT_FILE,
  acceptWirePost,
  factHandles,
  reporterByHandle,
  twitchLogins,
  wireNote,
  type FactWire,
} from "./fact-file.ts"
import { decodeReply, encodeCommand, parseRedisUrl } from "./resp.ts"

test("the fact file is named correspondents with unique handles", () => {
  const handles = factHandles()
  assert.deepEqual(handles, ["FabrizioRomano", "David_Ornstein", "AlasdairGold", "DiMarzio", "liam_twomey"])
  assert.equal(new Set(handles).size, handles.length)
  assert.equal(reporterByHandle("david_ornstein")?.name, "David Ornstein")
  assert.equal(reporterByHandle("HandofArsenal"), null)
  assert.equal(FACT_FILE.some((reporter) => /hand\s*of\s*arsenal/i.test(reporter.name)), false)
  for (const reporter of FACT_FILE) {
    assert.ok(reporter.standard.length > 0)
    assert.equal(reporter.twitch, null)
  }
  assert.deepEqual(twitchLogins(), [])
})

test("a post stays on the file only when it belongs to that correspondent", () => {
  const romano = FACT_FILE[0]
  const kept = acceptWirePost(romano, { id: "10", text: " Here   we go. ", authorId: "7", createdAt: "2026-10-26T12:00:00.000Z" }, "7")
  assert.equal(kept?.handle, "FabrizioRomano")
  assert.equal(kept?.text, "Here we go.")
  assert.equal(kept?.publishedAt, "2026-10-26T12:00:00.000Z")
  assert.equal(acceptWirePost(romano, { id: "10", text: "Here we go.", authorId: "8" }, "7"), null)
  assert.equal(acceptWirePost(romano, { id: "nope", text: "Here we go." }, null), null)
  assert.equal(acceptWirePost(romano, { id: "11", text: "   " }, null), null)
})

test("the note does not invent a post, a stream, or a Redis account", () => {
  const wire: Pick<FactWire, "connections" | "posts" | "streams"> = {
    connections: { x: "not_connected", redis: "not_connected", twitch: "no_channel" },
    posts: [],
    streams: [],
  }
  const note = wireNote(wire)
  assert.match(note, /instant wire is not connected/)
  assert.match(note, /Correspondents do not post to Redis/)
  assert.match(note, /no live stream to show/)
  assert.doesNotMatch(note, /top 1%|Here we go/)
})

test("redis urls stay on the redis scheme", () => {
  assert.equal(parseRedisUrl(""), null)
  assert.equal(parseRedisUrl("http://127.0.0.1:6379"), null)
  const local = parseRedisUrl("redis://127.0.0.1:6379")
  assert.equal(local?.host, "127.0.0.1")
  assert.equal(local?.port, 6379)
  assert.equal(local?.tls, false)
  assert.equal(local?.password, null)
  const remote = parseRedisUrl("rediss://default:pw%20x@example.com:6380/2")
  assert.equal(remote?.tls, true)
  assert.equal(remote?.username, "default")
  assert.equal(remote?.password, "pw x")
  assert.equal(remote?.db, "2")
})

test("a bulk redis reply keeps newlines inside the snapshot", () => {
  const body = "{\"posts\":1}\n"
  const encoded = Buffer.concat([Buffer.from(`$${Buffer.byteLength(body)}\r\n`), Buffer.from(body), Buffer.from("\r\n+OK\r\n")])
  const first = decodeReply(encoded)
  assert.equal(first === "incomplete" ? "" : first.ok && first.value, body)
  assert.equal(encodeCommand(["PING"]).toString("utf8"), "*1\r\n$4\r\nPING\r\n")
})

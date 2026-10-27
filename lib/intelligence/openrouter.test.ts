import assert from "node:assert/strict"
import test from "node:test"

import {
  defaultModel,
  modelChoices,
  readingMessages,
  readingPacket,
  requestModelReading,
  resolveModel,
} from "./openrouter.ts"

test("a packet keeps the board counts and drops anything else", () => {
  const packet = readingPacket({
    lens: "coach",
    hypothesis: "  Press   the centre-backs.  ",
    context: {
      home: "Le Havre",
      away: "Paris Saint-Germain",
      homeCount: 8,
      awayCount: 6,
      formationLabel: "4-3-3",
      view: "2d",
      annotations: 2,
    },
  })
  assert.equal(packet?.hypothesis, "Press the centre-backs.")
  assert.equal(packet?.homeCount, 8)
  assert.equal(packet?.formation, "4-3-3")
  assert.equal("score" in (packet ?? {}), false)
})

test("the prompt forbids invented match facts", () => {
  const packet = readingPacket({
    lens: "fan",
    hypothesis: "Why this shape?",
    context: { home: "A", away: "B", homeCount: 11, awayCount: 11, view: "3d", annotations: 0 },
  })
  assert.ok(packet)
  const system = readingMessages(packet).find((message) => message.role === "system")?.content ?? ""
  assert.match(system, /Do not invent a score/)
  assert.match(system, /not a tracked lineup/)
  assert.match(system, /Do not call it an observation/)
})

test("an unknown model falls back to the configured alias", () => {
  assert.equal(resolveModel("not a model", "~anthropic/claude-sonnet-latest"), "~anthropic/claude-sonnet-latest")
  assert.equal(defaultModel(null), modelChoices()[0].id)
  assert.equal(modelChoices("custom/model-1")[0].id, "custom/model-1")
})

test("a reading returns the model text and does not echo the key", async () => {
  const packet = readingPacket({
    hypothesis: "Rest defence",
    context: { home: "Home", away: "Away", homeCount: 4, awayCount: 4, view: "2d", annotations: 0 },
  })
  assert.ok(packet)
  let auth = ""
  const fetchImpl: typeof fetch = async (_url, init) => {
    auth = new Headers(init?.headers).get("Authorization") ?? ""
    return new Response(
      JSON.stringify({
        model: "openai/gpt-sol-1",
        choices: [{ message: { content: "Model reading. The packet has no score." } }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    )
  }
  const result = await requestModelReading({
    apiKey: "sk-test-secret",
    model: "~openai/gpt-sol-latest",
    packet,
    siteUrl: "http://127.0.0.1:3210",
    fetchImpl,
  })
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.model, "openai/gpt-sol-1")
    assert.equal(result.text.includes("sk-test-secret"), false)
  }
  assert.equal(auth, "Bearer sk-test-secret")
})

test("an upstream failure stays a short note", async () => {
  const packet = readingPacket({
    hypothesis: "Width",
    context: { home: "Home", away: "Away", homeCount: 1, awayCount: 1, view: "2d", annotations: 0 },
  })
  assert.ok(packet)
  const fetchImpl: typeof fetch = async () => new Response("no", { status: 401 })
  const result = await requestModelReading({
    apiKey: "sk-test-secret",
    model: "~openai/gpt-sol-latest",
    packet,
    siteUrl: "http://127.0.0.1:3210",
    fetchImpl,
  })
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.note.includes("sk-test-secret"), false)
})

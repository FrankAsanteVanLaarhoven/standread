/**
 * The URLs the typed client actually requests.
 *
 * INT-1 shipped three methods pointing at customer-intelligence paths the
 * backend has never served. Every call 404'd, and nothing here noticed, because
 * the suite tested response handling and never the request line.
 *
 * The relationship methods were a harder case. Their apparent canonical home is
 * the internal `/v1/intelligence/*` router, whose envelope omits
 * `redaction_policy`, `redactions`, `capability_applied` and `membership_tier` —
 * repointing a customer surface there would have bypassed the redaction
 * boundary the facade exists to apply. Source inspection then showed the
 * customer facade already serves both selections on one route, dispatching on
 * `?history=true`, so no new backend route was needed and the capability check
 * stays in one place.
 */

import assert from "node:assert/strict"
import { test } from "node:test"

import { entityAliases } from "./entities.ts"
import { currentRelationships, relationshipHistory, relationships } from "./graph.ts"
import type { RelationshipsResponse } from "./graph.ts"
import type { TransportDeps } from "./server.ts"

/** Captures the request URL and answers with `body`, so a test can assert the line. */
function capturing(body: unknown): { deps: TransportDeps; urls: string[] } {
  const urls: string[] = []
  const fetchImpl = (async (input: RequestInfo | URL) => {
    urls.push(String(input))
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
  return {
    urls,
    deps: {
      config: { apiBaseUrl: "https://api.test.invalid" },
      fetchImpl,
      cookieHeader: async () => "nqfin_session=abc",
    },
  }
}

test("entityAliases requests the path the backend serves", async () => {
  const { deps, urls } = capturing(["Bees", "The Bees"])

  await entityAliases("ent_1", deps)

  assert.equal(urls.length, 1)
  assert.ok(
    urls[0].endsWith("/entities/ent_1/aliases"),
    `requested ${urls[0]}, which is not the served path`,
  )
})

test("MUTATION: entityAliases must not call the customer-intelligence path", async () => {
  const { deps, urls } = capturing([])

  await entityAliases("ent_1", deps)

  assert.ok(
    !urls[0].includes("/customer-intelligence/"),
    `requested ${urls[0]} — that path has never been served and 404s`,
  )
})

test("entityAliases returns the array the backend sends, not a wrapper", async () => {
  // The response is a bare JSON array. The previous signature promised
  // `{ aliases }`, so every caller would have read `undefined` off a successful
  // response — a wrong answer rather than an error.
  const { deps } = capturing(["Bees", "The Bees"])

  const aliases = await entityAliases("ent_1", deps)

  assert.deepEqual(aliases, ["Bees", "The Bees"])
  assert.equal((aliases as unknown as { aliases?: unknown }).aliases, undefined)
})

test("an entity id is encoded into the path", async () => {
  const { deps, urls } = capturing([])

  await entityAliases("ent/1 2", deps)

  assert.ok(urls[0].endsWith("/entities/ent%2F1%202/aliases"), `unencoded id in ${urls[0]}`)
})

/* ---------- relationships: one route, two authorised selections ---------- */

/** A response shaped exactly as CustomerEntityRelationshipsOut sends it. */
function relationshipsBody(): RelationshipsResponse {
  return {
    rows: [
      {
        relationship: "PLAYS_FOR",
        subject_entity_id: "ent_player",
        object_entity_id: "ent_club",
        valid_from: "2024-07-01T00:00:00Z",
        valid_to: null,
        asserted_at: "2024-07-02T00:00:00Z",
        recorded_at: "2024-07-02T00:00:00Z",
        confirmed_at: "2024-07-03T00:00:00Z",
        justifying_claim_ids: ["clm_1"],
        independent_lineages: 2,
        confidence: 0.9,
      },
    ],
    clock_name: "observed",
    as_of: "2026-08-12T00:00:00Z",
    coverage: { summary: "one competition", known_gaps: ["youth teams"] },
    pagination: { next_cursor: null, has_more: false, ordered_by: "valid_from", total: 1 },
    warnings: [],
    redactions: [{ field: "confidence", reason: "TIER" }],
    membership_tier: "professional",
    capability_applied: "relationship_summary",
    redaction_policy: "customer-v1",
  }
}

test("relationships uses the customer facade", async () => {
  const { deps, urls } = capturing(relationshipsBody())
  await relationships("ent_1", deps)
  assert.ok(urls[0].endsWith("/v1/customer-intelligence/entities/ent_1/relationships"), urls[0])
})

test("currentRelationships uses the same route and does not ask for history", async () => {
  const { deps, urls } = capturing(relationshipsBody())
  await currentRelationships("ent_1", deps)
  assert.ok(urls[0].endsWith("/entities/ent_1/relationships"), urls[0])
  assert.ok(!urls[0].includes("history"), `asked for history: ${urls[0]}`)
})

test("relationshipHistory uses the same route with exactly history=true", async () => {
  const { deps, urls } = capturing(relationshipsBody())
  await relationshipHistory("ent_1", deps)
  assert.ok(urls[0].includes("/entities/ent_1/relationships?history=true"), urls[0])
})

test("MUTATION: no relationship method may call the internal router", async () => {
  // The internal pair returns an envelope with no redaction metadata. Reaching
  // for it would bypass the boundary the customer facade exists to apply.
  for (const method of [relationships, currentRelationships, relationshipHistory]) {
    const { deps, urls } = capturing(relationshipsBody())
    await method("ent_1", deps)
    assert.ok(!urls[0].includes("/v1/intelligence/"), `${method.name} -> ${urls[0]}`)
    assert.ok(!urls[0].includes("/relationships/current"), `${method.name} -> ${urls[0]}`)
    assert.ok(!urls[0].includes("/relationships/history"), `${method.name} -> ${urls[0]}`)
  }
})

test("the policy envelope survives parsing", async () => {
  // A successful transport that drops these is a failed implementation: they are
  // what lets a surface tell a tier-limited answer from an empty one.
  const { deps } = capturing(relationshipsBody())
  const out = await relationshipHistory("ent_1", deps)
  assert.equal(out.membership_tier, "professional")
  assert.equal(out.capability_applied, "relationship_summary")
  assert.equal(out.redaction_policy, "customer-v1")
  assert.deepEqual(out.redactions, [{ field: "confidence", reason: "TIER" }])
})

test("canonical row and pagination fields survive parsing", async () => {
  const { deps } = capturing(relationshipsBody())
  const out = await relationships("ent_1", deps)
  const row = out.rows[0]
  assert.equal(row.subject_entity_id, "ent_player")
  assert.equal(row.object_entity_id, "ent_club")
  assert.equal(row.relationship, "PLAYS_FOR")
  assert.equal(row.valid_to, null)
  assert.equal(row.independent_lineages, 2)
  assert.deepEqual(row.justifying_claim_ids, ["clm_1"])
  assert.equal(out.pagination.ordered_by, "valid_from")
  assert.equal(out.pagination.has_more, false)
})

test("MUTATION: the stale frontend shape is not what the backend sends", async () => {
  // The old contract declared `relationships` and `next_cursor` at the top
  // level. Both are absent from a real response; reading them yields undefined.
  const { deps } = capturing(relationshipsBody())
  const out = (await relationships("ent_1", deps)) as unknown as Record<string, unknown>
  assert.equal(out.relationships, undefined)
  assert.equal(out.next_cursor, undefined)
  assert.equal(out.entity_id, undefined)
})

test("relationship entity ids are encoded", async () => {
  const { deps, urls } = capturing(relationshipsBody())
  await relationshipHistory("ent/1 2", deps)
  assert.ok(urls[0].includes("/entities/ent%2F1%202/relationships?history=true"), urls[0])
})

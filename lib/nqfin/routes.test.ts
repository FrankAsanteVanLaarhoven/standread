/**
 * The URLs the typed client actually requests.
 *
 * INT-1 shipped three methods pointing at customer-intelligence paths the
 * backend has never served. Every call 404'd, and nothing here noticed, because
 * the suite tested response handling and never the request line.
 *
 * `entityAliases` is corrected in this increment. The two relationship methods
 * are deliberately NOT corrected here: their canonical home is the internal
 * `/v1/intelligence/*` router, whose response omits `redaction_policy`,
 * `redactions`, `capability_applied` and `membership_tier`. Repointing a
 * customer surface at it would bypass the redaction envelope the facade exists
 * to apply — a policy failure dressed as a path fix. They stay broken, and
 * honestly broken, until NQ-FIN grows the facade routes.
 */

import assert from "node:assert/strict"
import { test } from "node:test"

import { entityAliases } from "./entities.ts"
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

/**
 * The membership contract, against what NQ-FIN actually sends.
 *
 * The previous declaration typed `started_at` non-null, added an `ended_at`
 * the backend has never sent, and omitted three fields — including
 * `capabilities`, which the server resolves via `capabilities_of(tier)` and
 * ships. Omitting it invited the client to recompute capabilities from `tier`,
 * which would have been a second opinion about what a tier means.
 *
 * These tests assert the wire shape survives parsing. Type-level protection
 * (that `ended_at` cannot be read, that `capabilities` is required) is enforced
 * by `tsc`, not here — a runtime test cannot observe an erased type.
 */

import assert from "node:assert/strict"
import { test } from "node:test"

import { current } from "./memberships.ts"
import type { CurrentMembership } from "./memberships.ts"
import type { TransportDeps } from "./server.ts"

/** Exactly what `_subscription_out` (customers.py:1720) constructs. */
function membershipBody(): CurrentMembership {
  return {
    current: {
      tier: "professional",
      capabilities: ["relationship_summary", "claims"],
      started_at: "2026-01-01T00:00:00Z",
      expires_at: null,
      assigned_by: "ops:frank",
    },
    history: [
      {
        tier: "free",
        capabilities: ["relationship_summary"],
        started_at: null,
        expires_at: "2026-01-01T00:00:00Z",
        assigned_by: null,
      },
    ],
  } as CurrentMembership
}

function capturing(body: unknown): TransportDeps {
  const fetchImpl = (async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    })) as typeof fetch
  return {
    config: { apiBaseUrl: "https://api.test.invalid" },
    fetchImpl,
    cookieHeader: async () => "nqfin_session=abc",
  }
}

test("server-resolved capabilities survive parsing", async () => {
  // The load-bearing assertion: the client must carry the backend's answer,
  // not rebuild one from `tier`.
  const out = await current(capturing(membershipBody()))
  assert.deepEqual(out.current.capabilities, ["relationship_summary", "claims"])
  assert.deepEqual(out.history[0].capabilities, ["relationship_summary"])
})

test("every canonical subscription field survives parsing", async () => {
  const out = await current(capturing(membershipBody()))
  assert.equal(out.current.tier, "professional")
  assert.equal(out.current.started_at, "2026-01-01T00:00:00Z")
  assert.equal(out.current.expires_at, null)
  assert.equal(out.current.assigned_by, "ops:frank")
})

test("nullable fields are carried as null, not defaulted away", async () => {
  const out = await current(capturing(membershipBody()))
  const past = out.history[0]
  assert.equal(past.started_at, null)
  assert.equal(past.assigned_by, null)
  assert.equal(past.expires_at, "2026-01-01T00:00:00Z")
})

test("history is preserved, because a downgrade must not erase what was true", async () => {
  const out = await current(capturing(membershipBody()))
  assert.equal(out.history.length, 1)
  assert.equal(out.history[0].tier, "free")
})

test("MUTATION: the stale shape is not what the backend sends", async () => {
  const out = (await current(capturing(membershipBody()))) as unknown as {
    current: Record<string, unknown>
  }
  assert.equal(out.current.ended_at, undefined)
})

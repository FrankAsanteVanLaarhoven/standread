/**
 * Pseudonymisation: stable, keyed, and independent of session authority.
 *
 *   node --experimental-strip-types --test lib/migration-readiness/hash.test.ts
 */
import assert from "node:assert/strict"
import { test } from "node:test"

import { HASH_KEY_ENV, MissingHashKeyError, legacyUserHash, requireHashKey } from "./hash.ts"

const KEY_A = "hash-key-alpha-0123456789"
const KEY_B = "hash-key-bravo-9876543210"

test("same user and same key produce the same hash", () => {
  assert.equal(legacyUserHash("usr_1", KEY_A), legacyUserHash("usr_1", KEY_A))
  assert.match(legacyUserHash("usr_1", KEY_A), /^[0-9a-f]{64}$/)
})

test("different users produce different hashes", () => {
  assert.notEqual(legacyUserHash("usr_1", KEY_A), legacyUserHash("usr_2", KEY_A))
})

test("MUTATION: changing BETTER_AUTH_SECRET does not change the hash", () => {
  // The whole point of key separation. Rotating the session secret is an
  // ordinary security action and must not renumber the report.
  const before = legacyUserHash("usr_1", KEY_A)
  process.env.BETTER_AUTH_SECRET = "secret-one"
  const during = legacyUserHash("usr_1", KEY_A)
  process.env.BETTER_AUTH_SECRET = "secret-two-completely-different"
  const after = legacyUserHash("usr_1", KEY_A)

  assert.equal(before, during)
  assert.equal(before, after)
})

test("changing MIGRATION_READINESS_HASH_KEY does change the hash", () => {
  assert.notEqual(legacyUserHash("usr_1", KEY_A), legacyUserHash("usr_1", KEY_B))
})

test("the key never appears in the output", () => {
  const hash = legacyUserHash("usr_1", KEY_A)
  assert.ok(!hash.includes(KEY_A))
  // A hex digest cannot contain the key's non-hex characters, but assert the
  // property rather than the encoding, so a format change cannot quietly break it.
  assert.ok(!Buffer.from(hash, "hex").toString("utf8").includes(KEY_A))
})

test("MUTATION: a missing key refuses rather than falling back", () => {
  assert.throws(() => legacyUserHash("usr_1", ""), MissingHashKeyError)
  assert.throws(() => requireHashKey({}), MissingHashKeyError)
  assert.throws(() => requireHashKey({ [HASH_KEY_ENV]: "   " }), MissingHashKeyError)
  // Notably: present BETTER_AUTH_SECRET must not satisfy it.
  assert.throws(
    () => requireHashKey({ BETTER_AUTH_SECRET: "a-session-secret" }),
    MissingHashKeyError,
  )
})

test("a configured key is returned trimmed", () => {
  assert.equal(requireHashKey({ [HASH_KEY_ENV]: `  ${KEY_A}  ` }), KEY_A)
})

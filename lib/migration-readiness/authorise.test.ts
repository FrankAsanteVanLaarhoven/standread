/**
 * The security boundary, and the structural guard on what the query reads.
 *
 * Two separate claims:
 *   1. nothing reaches the report without the operator token, and every refusal
 *      looks identical from outside;
 *   2. the columns that could leak are never selected in the first place.
 *
 * The second is asserted against the source of `query.ts` rather than against a
 * serialised response, because a serialisation test only proves the field was
 * dropped on the way out — it would still pass if the value had been fetched,
 * logged, and included in an error.
 *
 *   node --experimental-strip-types --test lib/migration-readiness/authorise.test.ts
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { AUTHORIZATION_HEADER, TOKEN_ENV, authorise, bearerToken, tokensMatch } from "./authorise.ts"

/** The route's full path: header value in, authorisation decision out. */
function request(authorizationHeader: string | null, env = CONFIGURED) {
  return authorise(bearerToken(authorizationHeader), env)
}

const TOKEN = "operator-token-abcdefghijklmnop"
const HASH_KEY = "hash-key-alpha-0123456789"
const CONFIGURED = { [TOKEN_ENV]: TOKEN, MIGRATION_READINESS_HASH_KEY: HASH_KEY }

/* ---------- refusals ---------- */

test("no token configured refuses", () => {
  const d = authorise(TOKEN, { MIGRATION_READINESS_HASH_KEY: HASH_KEY })
  assert.equal(d.ok, false)
})

test("no hash key configured refuses even with a valid token", () => {
  const d = authorise(TOKEN, { [TOKEN_ENV]: TOKEN })
  assert.equal(d.ok, false)
  assert.equal(d.ok === false && d.reason, "NO_HASH_KEY_CONFIGURED")
})

test("no token presented refuses", () => {
  assert.equal(authorise(null, CONFIGURED).ok, false)
  assert.equal(authorise("", CONFIGURED).ok, false)
})

test("MUTATION: a wrong token refuses", () => {
  for (const wrong of [
    "wrong",
    TOKEN + "x",
    TOKEN.slice(0, -1),
    TOKEN.toUpperCase(),
    " " + TOKEN,
  ]) {
    assert.equal(authorise(wrong, CONFIGURED).ok, false, `accepted ${JSON.stringify(wrong)}`)
  }
})

test("the correct token authorises and yields the hash key", () => {
  const d = authorise(TOKEN, CONFIGURED)
  assert.equal(d.ok, true)
  assert.equal(d.ok === true && d.hashKey, HASH_KEY)
})

test("membership state is never consulted — there is no such input", () => {
  // An ordinary authenticated user presents no migration token, so they refuse
  // by the same path as an anonymous one.
  assert.equal(authorise(null, CONFIGURED).ok, false)

  // The structural half: nothing in this module can reach a session, a tier or
  // the auth stack, so no future edit can start consulting one by accident.
  const src = readFileSync(new URL("./authorise.ts", import.meta.url), "utf8")
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
  for (const forbidden of ["getSessionInfo", "lib/auth", "lib/session", "lib/tiers", "lib/db"]) {
    assert.ok(!code.includes(forbidden), `authorise.ts reaches ${forbidden}`)
  }
})

/* ---------- the Bearer contract ---------- */

test("Authorization: Bearer <correct token> succeeds", () => {
  const d = request(`Bearer ${TOKEN}`)
  assert.equal(d.ok, true)
  assert.equal(d.ok === true && d.hashKey, HASH_KEY)
})

test("MUTATION: Authorization: <correct token> without the scheme fails", () => {
  // The exact case the parser exists for: a bare token is not a credential in
  // this scheme, and accepting it would mean the scheme is decorative.
  assert.equal(request(TOKEN).ok, false)
  assert.equal(bearerToken(TOKEN), null)
})

test("MUTATION: every malformed Authorization value is refused", () => {
  for (const header of [
    null, // missing
    "", // empty
    `Basic ${TOKEN}`, // wrong scheme
    `Token ${TOKEN}`, // wrong scheme
    "Bearer", // scheme only
    "Bearer ", // empty token
    "Bearer    ", // whitespace token
    `bearer${TOKEN}`, // no separator
    `Bearer ${TOKEN}x`, // wrong token
    `Bearer ${TOKEN.slice(0, -1)}`, // truncated token
  ]) {
    assert.equal(request(header).ok, false, `accepted ${JSON.stringify(header)}`)
  }
})

test("MUTATION: the parser itself returns null for an empty token", () => {
  // Asserted on `bearerToken` directly, not through `authorise`. The composed
  // path also rejects "" (via `!presentedToken`), so a parser that returned the
  // empty string would still refuse the request and an end-to-end test could
  // not tell the difference. Defence in depth is good; a test that cannot see
  // one of the layers is not.
  assert.equal(bearerToken("Bearer "), null)
  assert.equal(bearerToken("Bearer    "), null)
  assert.equal(bearerToken("Bearer\t"), null)
  assert.equal(bearerToken("  Bearer  "), null)
})

test("the parser returns exactly the token on the happy path", () => {
  assert.equal(bearerToken(`Bearer ${TOKEN}`), TOKEN)
})

test("the scheme is case-insensitive, as RFC 7235 defines it", () => {
  for (const scheme of ["Bearer", "bearer", "BEARER", "BeArEr"]) {
    assert.equal(request(`${scheme} ${TOKEN}`).ok, true, scheme)
  }
})

test("the token itself is matched exactly, not case-insensitively", () => {
  assert.equal(request(`Bearer ${TOKEN.toUpperCase()}`).ok, false)
})

test("surrounding whitespace and tab separators are tolerated", () => {
  assert.equal(bearerToken(`  Bearer   ${TOKEN}  `), TOKEN)
  assert.equal(bearerToken(`Bearer\t${TOKEN}`), TOKEN)
})

test("an ordinary signed-in user, presenting no Authorization header, is refused", () => {
  // A Better Auth session cookie is not consulted and cannot help: the header
  // is the only input.
  assert.equal(request(null).ok, false)
})

test("the route reads the standard header, not a custom one", () => {
  assert.equal(AUTHORIZATION_HEADER, "authorization")
  const src = readFileSync(
    new URL("../../app/api/admin/migration-readiness/route.ts", import.meta.url),
    "utf8",
  )
  assert.ok(src.includes("bearerToken("), "route no longer parses a Bearer credential")
  assert.ok(!src.includes("x-migration-readiness-token"), "custom header still in use")
})

/* ---------- constant-time comparison ---------- */

test("token comparison does not throw on a length mismatch", () => {
  // timingSafeEqual throws on unequal lengths; that difference would itself leak
  // the expected length.
  assert.doesNotThrow(() => tokensMatch("a", "a-much-longer-token"))
  assert.equal(tokensMatch("a", "a-much-longer-token"), false)
  assert.equal(tokensMatch("", ""), false)
  assert.equal(tokensMatch(TOKEN, TOKEN), true)
})

test("MUTATION: the comparison is constant-time, not ===", () => {
  const src = readFileSync(new URL("./authorise.ts", import.meta.url), "utf8")
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

  // Asserting the file merely *contains* "timingSafeEqual" is satisfied by the
  // import line alone, so it stays true even if the comparison is swapped for
  // `===`. Assert the body instead.
  const body = code.slice(code.indexOf("export function tokensMatch"))
  assert.ok(body.includes("timingSafeEqual("), "tokensMatch no longer calls timingSafeEqual")

  // And that the secrets are never compared with a short-circuiting operator,
  // which returns as soon as two bytes differ and leaks the common prefix.
  for (const pattern of [
    /presented\s*[=!]==\s*expected/,
    /expected\s*[=!]==\s*presented/,
    /a\s*[=!]==\s*b\b/,
  ]) {
    assert.ok(!pattern.test(body), `token compared with ${pattern}`)
  }

  // Prove the patterns can fire, so this guard cannot pass vacuously.
  assert.ok(/presented\s*[=!]==\s*expected/.test("return presented === expected"))
})

/* ---------- structural guard on the query ---------- */

test("MUTATION: query.ts never selects a personal or credential column", () => {
  const src = readFileSync(new URL("./query.ts", import.meta.url), "utf8")
  // Strip comments — the file discusses these names deliberately.
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

  // Matched with a right-hand boundary so `user.email` does not also flag
  // `user.emailVerified`, which is a boolean the report legitimately reads.
  for (const forbidden of [
    "user.email",
    "profile.orgName",
    "profile.purpose",
    "profile.useCases",
    "account.password",
    "account.accessToken",
    "account.refreshToken",
    "account.idToken",
    "verification.value",
    "session.token",
  ]) {
    const pattern = new RegExp(forbidden.replace(".", "\\.") + "(?![A-Za-z])")
    assert.ok(!pattern.test(code), `query.ts references ${forbidden}`)
  }
  // The bare identifiers too, in case the table alias changes.
  for (const bare of ["password", "accessToken", "refreshToken", "idToken"]) {
    assert.ok(!new RegExp(`\\b${bare}\\b`).test(code), `query.ts references ${bare}`)
  }

  // Prove the guard can fail, rather than passing because the patterns never match.
  assert.ok(/user\.email(?![A-Za-z])/.test('db.select({ e: user.email })'), "guard is vacuous")
  assert.ok(!/user\.email(?![A-Za-z])/.test("user.emailVerified"), "guard rejects a legitimate column")
})

test("the declared column set contains nothing personal", () => {
  const src = readFileSync(new URL("./query.ts", import.meta.url), "utf8")
  const listed = [...src.matchAll(/"((?:user|profile|session)\.[A-Za-z]+)"/g)].map((m) => m[1])
  assert.ok(listed.length >= 8, "SELECTED_COLUMNS looks empty — the guard would be vacuous")
  for (const col of listed) {
    assert.ok(
      !/email$|password|token|value|orgName|purpose/i.test(col),
      `SELECTED_COLUMNS includes ${col}`,
    )
  }
  // emailVerified is a boolean flag, not an address — it must survive the filter
  // above, or this guard is rejecting the wrong thing.
  assert.ok(listed.includes("user.emailVerified"))
})

/* ---------- route-level posture ---------- */

test("the route refuses with 404 and never another status", () => {
  const src = readFileSync(
    new URL("../../app/api/admin/migration-readiness/route.ts", import.meta.url),
    "utf8",
  )
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
  assert.ok(!/status:\s*401/.test(code), "route returns 401 — that confirms it exists")
  assert.ok(!/status:\s*403/.test(code), "route returns 403 — that confirms it exists")
  assert.ok(/status:\s*404/.test(code))
})

test("the route sets Cache-Control: private, no-store", () => {
  const src = readFileSync(
    new URL("../../app/api/admin/migration-readiness/route.ts", import.meta.url),
    "utf8",
  )
  assert.match(src, /Cache-Control["']\s*,\s*["']private, no-store/)
})

test("MUTATION: the route body cannot include a secret or an address", () => {
  const src = readFileSync(
    new URL("../../app/api/admin/migration-readiness/route.ts", import.meta.url),
    "utf8",
  )
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
  // The response is built from an explicit object literal; assert none of these
  // appear anywhere in the executable body.
  for (const forbidden of [
    "email:",
    "password",
    "accessToken",
    "refreshToken",
    "idToken",
    "BETTER_AUTH_SECRET",
    "MIGRATION_READINESS_TOKEN",
    "MIGRATION_READINESS_HASH_KEY",
    "hashKey,",
  ]) {
    assert.ok(!code.includes(forbidden), `route body references ${forbidden}`)
  }
})

/**
 * Every production writer of `profile.tier` reaches the commercial authority.
 * ---------------------------------------------------------------------------
 * `lib/tier-authority.test.ts` proves the *rule*: `pro` and `enterprise` are
 * refused. This file proves the *wiring*: that both server actions capable of
 * writing a client-chosen tier actually call it, and call it before they touch
 * a session or a database.
 *
 * Wiring is what failed. The rule shipped correctly and was called from one of
 * two writers; `completeOnboarding` kept writing whatever the sign-up form
 * submitted, and its docstring described that as intended. A rule with a
 * correct unit test and one missing call site is indistinguishable, from the
 * test suite, from a rule that is enforced.
 *
 * Structural rather than behavioural, and deliberately stated as such. The
 * action cannot be imported here: it uses the `@/` path alias, which is a
 * TypeScript/Next construct the node test runner does not resolve —
 * `node --experimental-strip-types` fails with `Cannot find package '@/lib'`.
 * Testing it behaviourally would need a resolver shim or a bundler, which is a
 * larger change than the security fix it would be guarding. So this reads the
 * source and asserts the call is present and correctly ordered, which is
 * exactly the property that was missing, and it fails if the call is removed or
 * moved after the first `await`.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"

const SOURCE = readFileSync(join(import.meta.dirname, "..", "app", "actions", "profile.ts"), "utf8")

/** The body of one exported async server action, by name. */
function bodyOf(name: string): string {
  const start = SOURCE.indexOf(`export async function ${name}(`)
  assert.notEqual(start, -1, `${name} not found — this test's extraction is stale, not the code`)
  const rest = SOURCE.slice(start + 1)
  const next = rest.indexOf("\nexport ")
  return next === -1 ? rest : rest.slice(0, next)
}

/** Writers that accept a tier chosen by the client. Both must be guarded. */
const CLIENT_TIER_WRITERS = ["completeOnboarding", "changeTier"]

for (const name of CLIENT_TIER_WRITERS) {
  test(`${name} calls the tier authority`, () => {
    assert.match(
      bodyOf(name),
      /assertProfileTierChangeAllowed\(/,
      `${name} writes a client-supplied tier without consulting the one rule that ` +
        `decides whether a member may grant themselves a paid tier`,
    )
  })

  test(`${name} refuses before it touches a session or a database`, () => {
    const body = bodyOf(name)
    const guard = body.indexOf("assertProfileTierChangeAllowed(")
    const firstAwait = body.indexOf("await ")

    assert.notEqual(firstAwait, -1, `${name} has no await — extraction is wrong, not the code`)
    assert.ok(
      guard !== -1 && guard < firstAwait,
      `${name} performs I/O before refusing. A paid tier must be refused whether or ` +
        `not the caller is signed in, and the refusal must be provable without ` +
        `standing up a session`,
    )
  })
}

test("every database write of a tier is either guarded or a hard-coded free", () => {
  // The writer inventory, executable. A tier reaching `.values(` or `.set(` is a
  // write; each one must sit inside a guarded action or be the literal default.
  // A third shape is a writer nobody has classified.
  const functions = [...SOURCE.matchAll(/export async function (\w+)\(/g)].map((m) => ({
    name: m[1],
    at: m.index ?? 0,
  }))
  const enclosing = (offset: number): string => {
    const before = functions.filter((f) => f.at < offset)
    return before.length === 0 ? "<module scope>" : before[before.length - 1].name
  }

  // Every line handing a payload to an insert or an update. Line-based rather
  // than brace-matched: a nested call like `crypto.randomUUID()` closes a naive
  // paren match early, and these are all single-line calls.
  const writes: { fn: string; payload: string }[] = []
  let offset = 0
  for (const line of SOURCE.split("\n")) {
    if (/\.(values|set)\(/.test(line)) {
      writes.push({ fn: enclosing(offset), payload: line.trim() })
    }
    offset += line.length + 1
  }
  assert.ok(writes.length >= 3, "no database writes found — the scan is stale, not the code")

  // A write carries a tier if it names one, or splats the shared `values`
  // object that carries one.
  const tierWrites = writes.filter(
    ({ payload }) => /\btier\b/.test(payload) || /\.\.\.values|set\(values\)/.test(payload),
  )

  const unguarded = tierWrites.filter(
    ({ fn, payload }) => !CLIENT_TIER_WRITERS.includes(fn) && !/tier:\s*"free"/.test(payload),
  )

  assert.deepEqual(
    unguarded,
    [],
    `these writes put a tier into the profile row from a function that never ` +
      `consults the tier authority: ${JSON.stringify(unguarded)}`,
  )
  assert.ok(tierWrites.length >= 3, "expected at least three tier-bearing writes")
})

test("the extraction can actually fail", () => {
  // Anti-vacuity. If `bodyOf` silently returned an empty string, every assertion
  // above would pass over nothing.
  assert.throws(() => bodyOf("noSuchAction"), /not found/)
  assert.ok(bodyOf("changeTier").length > 100)
  assert.ok(bodyOf("completeOnboarding").length > 100)
})

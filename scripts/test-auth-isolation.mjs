import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripTypeScriptTypes } from 'node:module'
import { format } from 'node:util'
import { betterAuth } from 'better-auth'
import { resolveAuthEnvironment } from '../lib/auth-environment.ts'
import { createStandreadAuth } from '../lib/auth-factory.ts'
import { createDatabaseFixture, FIXTURE_PASSWORD, PREVIEW_HOST, PRODUCTION_HOST } from './auth-test-fixture.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const output = path.resolve(root, process.env.STANDREAD_AUTH_TEST_RESULTS_DIR || 'docs/quality/auth-isolation')
const fixture = await createDatabaseFixture()
const results = []
const add = (name, details = {}) => { results.push({ name, status: 'PASS', ...details }); process.stdout.write(`PASS: ${name}\n`) }
const previewSecret = 'preview_public_fixture_7ea31a0d_never_deploy'
const productionSecret = '  production_public_fixture_keep_bytes_7ea31a0d  '
const configurations = {
  preview: resolveAuthEnvironment({
    VERCEL_ENV: 'preview', VERCEL_URL: PREVIEW_HOST, VERCEL_PROJECT_PRODUCTION_URL: PRODUCTION_HOST,
    PREVIEW_DATABASE_URL: fixture.connectionString('preview'), PREVIEW_DATABASE_CA_CERT: fixture.ca,
    PREVIEW_BETTER_AUTH_SECRET: previewSecret,
  }),
  production: resolveAuthEnvironment({
    VERCEL_ENV: 'production', BETTER_AUTH_URL: `https://${PRODUCTION_HOST}`,
    DATABASE_URL: fixture.connectionString('production'), DATABASE_CA_CERT: fixture.ca,
    BETTER_AUTH_SECRET: productionSecret,
  }),
}
const pools = Object.fromEntries(Object.entries(configurations).map(([side, configuration]) => [side, fixture.pool(configuration.database)]))
const auth = Object.fromEntries(Object.entries(configurations).map(([side, configuration]) => [side, createStandreadAuth(configuration, pools[side])]))
const serverLogs = []
const serverWarnings = []
const originalConsoleError = console.error
const originalConsoleWarn = console.warn
console.error = (...args) => { serverLogs.push(format(...args)) }
console.warn = (...args) => { serverWarnings.push(format(...args)) }

async function request(side, endpoint, body, cookie, origin = configurations[side].baseURL, headers = {}) {
  return auth[side].handler(new globalThis.Request(`${configurations[side].baseURL}/api/auth/${endpoint}`, {
    method: body ? 'POST' : 'GET',
    headers: { ...(body ? { 'content-type': 'application/json', origin } : {}), ...(cookie ? { cookie } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }))
}
function sessionCookie(response) {
  const cookie = response.headers.getSetCookie().find(header => header.split(';')[0].includes('.session_token='))
  assert.ok(cookie, 'real handler must issue a session cookie')
  return cookie
}
function pair(cookie) { return cookie.split(';')[0] }
function renamed(cookie, target) { return `${target.split('=')[0]}=${pair(cookie).slice(pair(cookie).indexOf('=') + 1)}` }

try {
  for (const side of ['preview', 'production']) {
    const client = await pools[side].connect()
    try {
      const row = (await client.query('SELECT current_database() AS database, current_user AS role, ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()')).rows[0]
      assert.equal(row.database, `standread_${side}_fixture`)
      assert.equal(row.role, `standread_${side}_fixture`)
      assert.equal(row.ssl, true)
      assert.equal(client.connection.stream.authorized, true)
      add(`${side} uses its own database and role over certificate-verified TLS`)
    } finally { client.release() }
  }
  const untrusted = fixture.pool({ ...configurations.preview.database, ssl: { rejectUnauthorized: true } })
  await assert.rejects(untrusted.query('SELECT 1'), error => /certificate|self.signed|unable.to.verify/i.test(error.message))
  add('untrusted database certificate is rejected by a real TLS handshake')
  const wrongHostname = new URL(fixture.connectionString('preview'))
  wrongHostname.hostname = 'wrong-host.example.test'
  const wrongSAN = fixture.pool({ ...configurations.preview.database, connectionString: wrongHostname.toString() })
  await assert.rejects(wrongSAN.query('SELECT 1'), error => error.code === 'ERR_TLS_CERT_ALTNAME_INVALID')
  add('trusted CA with a wrong database hostname is rejected by a real TLS handshake')
  const forbiddenDatabase = new URL(fixture.connectionString('preview'))
  forbiddenDatabase.hostname = 'production-db.example.test'
  forbiddenDatabase.pathname = '/standread_production_fixture'
  const forbidden = fixture.pool({ ...configurations.preview.database, connectionString: forbiddenDatabase.toString() })
  await assert.rejects(forbidden.query('SELECT 1'), error => error.code === '42501')
  add('Preview fixture role cannot connect to the Production fixture database')

  const cookies = {}
  for (const side of ['preview', 'production']) {
    const response = await request(side, 'sign-up/email', { name: `${side} Gate A Fixture`, email: 'same-person@example.test', password: FIXTURE_PASSWORD })
    assert.equal(response.status, 200, `${side} sign-up must succeed independently`)
    cookies[side] = sessionCookie(response)
    assert.ok(/;\s*Secure/i.test(cookies[side]), 'Secure cookie required')
    assert.ok(/;\s*HttpOnly/i.test(cookies[side]), 'HttpOnly cookie required')
    assert.ok(/;\s*SameSite=Lax/i.test(cookies[side]), 'SameSite=Lax cookie required')
    assert.ok(/;\s*Path=\//i.test(cookies[side]), 'cookie path required')
    assert.ok(!/;\s*Domain=/i.test(cookies[side]), 'cookie must be host-only')
    const ownSession = await request(side, 'get-session', null, pair(cookies[side]))
    assert.equal((await ownSession.json()).user.name, `${side} Gate A Fixture`)
  }
  assert.ok(pair(cookies.preview).startsWith('__Secure-standread-preview.session_token='))
  assert.ok(pair(cookies.production).startsWith('__Secure-better-auth.session_token='))
  add('real Set-Cookie is Secure, HttpOnly, SameSite=Lax, host-only and separately named')
  add('same synthetic email can independently register and authenticate in both databases')

  for (const [source, target] of [['production', 'preview'], ['preview', 'production']]) {
    for (const cookie of [pair(cookies[source]), renamed(cookies[source], cookies[target])]) {
      const response = await request(target, 'get-session', null, cookie)
      assert.ok(await response.json() === null, 'cross-environment session must be rejected')
    }
    add(`${source} sessions are rejected in ${target}, including forced cookie-name substitution`)
  }

  for (const [side, other] of [['preview', 'production'], ['production', 'preview']]) {
    const rejectedOrigin = await request(side, 'sign-in/email', { email: 'same-person@example.test', password: FIXTURE_PASSWORD }, pair(cookies[side]), configurations[other].baseURL)
    assert.equal(rejectedOrigin.status, 403)
    assert.ok(!(await rejectedOrigin.text()).includes(FIXTURE_PASSWORD), 'error response must not contain credentials')
    const rejectedCallback = await request(side, 'sign-in/email', { email: 'same-person@example.test', password: FIXTURE_PASSWORD, callbackURL: configurations[other].baseURL }, pair(cookies[side]))
    assert.equal(rejectedCallback.status, 403)
  }
  add('actual handlers reject cross-environment Origin and callback URLs in both directions')
  const proxyAttempt = await request('preview', 'get-session', null, pair(cookies.preview), undefined, { 'x-forwarded-host': PRODUCTION_HOST, 'x-forwarded-proto': 'https' })
  assert.equal((await proxyAttempt.json()).user.name, 'preview Gate A Fixture')
  assert.equal((await auth.preview.$context).baseURL, `https://${PREVIEW_HOST}/api/auth`)
  add('spoofed proxy headers cannot select the Production origin')
  const oauth = await request('preview', 'sign-in/social', { provider: 'google', callbackURL: `https://${PREVIEW_HOST}/account` })
  assert.ok(oauth.status >= 400)
  assert.equal(oauth.headers.get('location'), null)
  assert.deepEqual((await auth.preview.$context).socialProviders, [])
  add('OAuth remains disabled without external callback redirects')

  // Evaluate the exact committed pre-change config with synthetic dependencies only.
  const baseline = spawnSync('git', ['show', 'a677b55810769fe88fab84dc279246a8b32a834a:lib/auth.ts'], { cwd: root, encoding: 'utf8' })
  assert.equal(baseline.status, 0)
  const body = stripTypeScriptTypes(baseline.stdout).replace(/^import .*\n/gm, '').replace(/export const /g, 'const ')
  const legacyOptions = new Function('betterAuth', 'pool', 'process', `${body}\nreturn auth;`)(options => options, pools.production, {
    env: { NODE_ENV: 'production', BETTER_AUTH_SECRET: productionSecret, BETTER_AUTH_URL: `https://${PRODUCTION_HOST}` },
  })
  const legacy = betterAuth({ ...legacyOptions, secret: productionSecret })
  const legacyLogin = await legacy.handler(new globalThis.Request(`https://${PRODUCTION_HOST}/api/auth/sign-in/email`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: `https://${PRODUCTION_HOST}` },
    body: JSON.stringify({ email: 'same-person@example.test', password: FIXTURE_PASSWORD }),
  }))
  assert.equal(legacyLogin.status, 200)
  const continued = await request('production', 'get-session', null, pair(sessionCookie(legacyLogin)))
  assert.equal((await continued.json()).user.name, 'production Gate A Fixture')
  add('sessions issued by the exact pre-change Production config remain valid after remediation')

  const shortLegacy = 'short-legacy-fixture'
  const oldShort = betterAuth({ ...legacyOptions, secret: shortLegacy })
  const oldShortLogin = await oldShort.handler(new globalThis.Request(`https://${PRODUCTION_HOST}/api/auth/sign-in/email`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: `https://${PRODUCTION_HOST}` },
    body: JSON.stringify({ email: 'same-person@example.test', password: FIXTURE_PASSWORD }),
  }))
  assert.equal(oldShortLogin.status, 200)
  const shortConfiguration = resolveAuthEnvironment({ VERCEL_ENV: 'production', BETTER_AUTH_URL: `https://${PRODUCTION_HOST}`,
    DATABASE_URL: fixture.connectionString('production'), DATABASE_CA_CERT: fixture.ca, BETTER_AUTH_SECRET: shortLegacy,
  })
  const newShort = createStandreadAuth(shortConfiguration, pools.production)
  const shortSession = await newShort.handler(new globalThis.Request(`https://${PRODUCTION_HOST}/api/auth/get-session`, {
    headers: { cookie: pair(sessionCookie(oldShortLogin)) },
  }))
  assert.equal((await shortSession.json()).user.name, 'production Gate A Fixture')
  add('old Production sessions signed by short legacy keys remain valid without rotating credentials')

  const rotations = '3:public_production_current_rotation_fixture_7ea31a0d,2:old-short-fixture'
  const previousRotations = process.env.BETTER_AUTH_SECRETS
  try {
    process.env.BETTER_AUTH_SECRETS = rotations
    const legacyRotating = betterAuth({ ...legacyOptions, secret: productionSecret })
    const oldLogin = await legacyRotating.handler(new globalThis.Request(`https://${PRODUCTION_HOST}/api/auth/sign-in/email`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: `https://${PRODUCTION_HOST}` },
      body: JSON.stringify({ email: 'same-person@example.test', password: FIXTURE_PASSWORD }),
    }))
    assert.equal(oldLogin.status, 200)
    const selected = resolveAuthEnvironment({ VERCEL_ENV: 'production', BETTER_AUTH_URL: `https://${PRODUCTION_HOST}`,
      DATABASE_URL: fixture.connectionString('production'), DATABASE_CA_CERT: fixture.ca,
      BETTER_AUTH_SECRET: productionSecret, BETTER_AUTH_SECRETS: rotations })
    const rotating = createStandreadAuth(selected, pools.production)
    const continuedRotation = await rotating.handler(new globalThis.Request(`https://${PRODUCTION_HOST}/api/auth/get-session`, {
      headers: { cookie: pair(sessionCookie(oldLogin)) },
    }))
    assert.equal((await continuedRotation.json()).user.name, 'production Gate A Fixture')
    const context = await rotating.$context
    assert.equal(context.secretConfig.currentVersion, 3)
    assert.deepEqual([...context.secretConfig.keys.keys()], [3, 2])
    assert.equal(context.secretConfig.legacySecret, productionSecret)
    add('pre-change Production rotation configuration and its issued session remain compatible')
    const previewUnderAmbientRotation = await createStandreadAuth(configurations.preview, pools.preview).$context
    assert.equal(previewUnderAmbientRotation.secret, previewSecret)
    add('actual Preview SDK ignores ambient Production rotation keys')
  } finally {
    if (previousRotations === undefined) delete process.env.BETTER_AUTH_SECRETS
    else process.env.BETTER_AUTH_SECRETS = previousRotations
  }

  for (const sensitive of [previewSecret, productionSecret, shortLegacy, FIXTURE_PASSWORD,
    'public_production_current_rotation_fixture_7ea31a0d', 'old-short-fixture', fixture.connectionString('preview'), fixture.connectionString('production')]) {
    assert.ok([...serverLogs, ...serverWarnings].every(line => !line.includes(sensitive)), 'server logs must not contain credential values')
  }
  assert.ok(serverLogs.every(line => /Invalid origin|Invalid callbackURL|Provider not found/.test(line)), 'all server error logs must be explained by negative tests')
  assert.ok(serverWarnings.every(line => /secret.*(entropy|characters)/i.test(line)), 'all warnings must be explained by the short legacy-key compatibility fixture')
  add('server logs contain only expected negative errors and legacy-key warnings, without credentials', { expectedNegativeLogs: serverLogs.length, expectedLegacyKeyWarnings: serverWarnings.length })

  await mkdir(output, { recursive: true })
  if (!process.argv.includes('--api-only')) {
    const { runAuthBrowser } = await import('./test-auth-browser.mjs')
    results.push(...await runAuthBrowser({ root, output, fixture, previewSecret, auth, cookies }))
  }
  await writeFile(path.join(output, 'results.json'), `${JSON.stringify({
    classification: 'Gate A local synthetic fixtures only; no hosted production or preview accessed',
    node: process.version, results, browser: process.argv.includes('--api-only') ? 'NOT RUN: API-only invocation' : 'executed',
    hostedProvisioning: 'NOT RUN / NOT AUTHORIZED', hostedDeployment: 'NOT RUN / NOT AUTHORIZED',
  }, null, 2)}\n`)
} finally { console.error = originalConsoleError; console.warn = originalConsoleWarn; await fixture.close() }

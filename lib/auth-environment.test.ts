import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveAuthEnvironment } from './auth-environment.ts'

// Public, fixed test fixtures. These are not deployment credentials.
const preview = {
  NODE_ENV: 'production', VERCEL_ENV: 'preview',
  VERCEL_URL: 'pr-1.example.test', VERCEL_PROJECT_PRODUCTION_URL: 'production.example.test',
  PREVIEW_DATABASE_URL: 'postgresql://preview_fixture:fixture_password@preview-db.example.test/pr1?sslmode=verify-full',
  PREVIEW_BETTER_AUTH_SECRET: 'preview-only-public-test-fixture-never-deploy',
}

test('Preview uses only the verified deployment origin and its own credential keys', () => {
  const selected = resolveAuthEnvironment(preview)
  assert.equal(selected.baseURL, 'https://pr-1.example.test')
  assert.deepEqual(selected.trustedOrigins, ['https://pr-1.example.test'])
  assert.equal(selected.secret, preview.PREVIEW_BETTER_AUTH_SECRET)
  assert.equal(new URL(selected.database.connectionString).hostname, 'preview-db.example.test')
})

test('Preview rejects inherited Production credentials and a Production URL override', () => {
  assert.throws(() => resolveAuthEnvironment({ ...preview, DATABASE_URL: preview.PREVIEW_DATABASE_URL }))
  assert.throws(() => resolveAuthEnvironment({ ...preview, BETTER_AUTH_SECRET: 'production-fixture' }))
  assert.throws(() => resolveAuthEnvironment({ ...preview, BETTER_AUTH_SECRETS: '1:production_public_rotation_fixture_never_deploy' }))
  assert.throws(() => resolveAuthEnvironment({ ...preview, AUTH_SECRET: 'production-fixture' }))
  assert.throws(() => resolveAuthEnvironment({ ...preview, BETTER_AUTH_URL: 'https://production.example.test' }))
  assert.throws(() => resolveAuthEnvironment({ ...preview, VERCEL_URL: 'production.example.test' }))
})

test('Preview never falls back when an origin, database, or secret is missing', () => {
  for (const key of ['VERCEL_URL', 'PREVIEW_DATABASE_URL', 'PREVIEW_BETTER_AUTH_SECRET'] as const) {
    assert.throws(() => resolveAuthEnvironment({ ...preview, [key]: undefined }))
  }
  assert.throws(() => resolveAuthEnvironment({ ...preview, NEXT_PUBLIC_APP_ENV: 'development', PREVIEW_DATABASE_URL: undefined }))
  assert.throws(() => resolveAuthEnvironment({ ...preview, VERCEL_ENV: 'unreviewed-staging' }))
  assert.throws(() => resolveAuthEnvironment({ ...preview, VERCEL: '1', VERCEL_ENV: undefined }))
  assert.throws(() => resolveAuthEnvironment({
    ...preview, PREVIEW_DATABASE_URL: undefined, PREVIEW_BETTER_AUTH_SECRET: undefined,
    DATABASE_URL: 'postgresql://production_fixture:fixture_password@production-db.example.test/app',
    BETTER_AUTH_SECRET: 'production-only-public-test-fixture-never-deploy',
  }))
})

test('origins reject wildcards, paths, URL credentials, malformed hosts and non-HTTPS', () => {
  for (const host of ['*.example.test', 'pr-1.example.test/path', 'user@pr-1.example.test', 'https://pr-1.example.test']) {
    assert.throws(() => resolveAuthEnvironment({ ...preview, VERCEL_URL: host }))
  }
  assert.throws(() => resolveAuthEnvironment({ ...preview, BETTER_AUTH_URL: 'http://pr-1.example.test' }))
})

test('Preview cookies remain host-only and retain Better Auth validation', () => {
  const selected = resolveAuthEnvironment(preview)
  assert.equal(selected.advanced.crossSubDomainCookies.enabled, false)
  assert.equal(selected.advanced.cookiePrefix, 'standread-preview')
  assert.equal(selected.advanced.useSecureCookies, true)
  assert.equal(selected.advanced.defaultCookieAttributes.httpOnly, true)
  assert.equal(selected.advanced.defaultCookieAttributes.sameSite, 'lax')
  assert.equal('domain' in selected.advanced.defaultCookieAttributes, false)
  assert.equal(selected.advanced.disableCSRFCheck, false)
  assert.equal(selected.advanced.disableOriginCheck, false)
  assert.equal(selected.advanced.trustedProxyHeaders, false)
})

test('database configuration rejects query overrides and cannot disable certificate validation', () => {
  for (const query of ['sslmode=disable', 'sslmode=no-verify', 'host=production-db.example.test', 'sslmode=verify-full&sslmode=disable']) {
    assert.throws(() => resolveAuthEnvironment({ ...preview, PREVIEW_DATABASE_URL: preview.PREVIEW_DATABASE_URL.split('?')[0] + '?' + query }))
  }
  const selected = resolveAuthEnvironment(preview)
  assert.notEqual(selected.database.ssl, false)
  assert.equal(selected.database.ssl && selected.database.ssl.rejectUnauthorized, true)
  assert.deepEqual(selected.database.ssl, { rejectUnauthorized: true })
  assert.equal(new URL(selected.database.connectionString).search, '')
})

test('Production requires its own explicit configuration and retains the existing cookie prefix', () => {
  const selected = resolveAuthEnvironment({
    NODE_ENV: 'production', VERCEL_ENV: 'production',
    BETTER_AUTH_URL: 'https://production.example.test',
    DATABASE_URL: 'postgresql://production_fixture:fixture_password@production-db.example.test/app',
    BETTER_AUTH_SECRET: 'production-only-public-test-fixture-never-deploy',
    ...{ PREVIEW_DATABASE_URL: preview.PREVIEW_DATABASE_URL, PREVIEW_BETTER_AUTH_SECRET: preview.PREVIEW_BETTER_AUTH_SECRET },
  })
  assert.deepEqual(selected.trustedOrigins, ['https://production.example.test'])
  assert.equal(selected.advanced.cookiePrefix, 'better-auth')
  assert.equal(new URL(selected.database.connectionString).hostname, 'production-db.example.test')
  assert.throws(() => resolveAuthEnvironment({ ...preview, VERCEL_ENV: 'production' }))
})

test('configuration errors do not reveal credentials', () => {
  const bad = 'postgresql://fixture_user:private_fixture_value@preview-db.example.test/pr1?sslmode=disable'
  assert.throws(() => resolveAuthEnvironment({ ...preview, PREVIEW_DATABASE_URL: bad }), error => {
    assert.ok(error instanceof Error)
    assert.ok(!error.message.includes('private_fixture_value'))
    assert.ok(!error.message.includes(bad))
    return true
  })
})

test('malformed rotation configuration rejects before SDK parsing without exposing its contents', () => {
  for (const scope of ['production', 'preview']) {
    assert.throws(() => resolveAuthEnvironment({ ...preview, VERCEL_ENV: scope,
      BETTER_AUTH_URL: 'https://production.example.test', DATABASE_URL: preview.PREVIEW_DATABASE_URL,
      BETTER_AUTH_SECRET: 'production_only_public_fixture_never_deploy',
      BETTER_AUTH_SECRETS: 'private_rotation_fixture_without_version',
    }), error => {
      assert.ok(error instanceof Error)
      assert.ok(!error.message.includes('private_rotation_fixture_without_version'))
      return true
    })
  }
})

test('Production rotation parsing preserves SDK key order and historical previous keys', () => {
  const selected = resolveAuthEnvironment({ VERCEL_ENV: 'production', BETTER_AUTH_URL: 'https://production.example.test',
    DATABASE_URL: preview.PREVIEW_DATABASE_URL, BETTER_AUTH_SECRET: 'production_only_public_fixture_never_deploy',
    BETTER_AUTH_SECRETS: ' 3: production_current_public_fixture_never_deploy , 2: old-short-fixture ',
  })
  assert.deepEqual(selected.secrets, [
    { version: 3, value: 'production_current_public_fixture_never_deploy' },
    { version: 2, value: 'old-short-fixture' },
  ])
})

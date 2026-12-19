import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Pool } from 'pg'
import { resolveAuthEnvironment } from './auth-environment.ts'
import { createStandreadAuth } from './auth-factory.ts'

const preview = {
  VERCEL_ENV: 'preview', VERCEL_URL: 'preview.example.test',
  PREVIEW_DATABASE_URL: 'postgresql://fixture:public_fixture@database.example.test/preview',
  PREVIEW_BETTER_AUTH_SECRET: 'preview_public_fixture_7ea31a0d_never_deploy',
}

test('real Better Auth context receives the selected secret, isolated cookies and no OAuth providers', async () => {
  const configuration = resolveAuthEnvironment(preview)
  const pool = new Pool(configuration.database)
  try {
    const auth = createStandreadAuth(configuration, pool)
    const context = await auth.$context
    assert.equal(context.secret, configuration.secret)
    assert.equal(context.baseURL, 'https://preview.example.test/api/auth')
    assert.deepEqual(context.socialProviders, [])
    assert.ok(context.authCookies.sessionToken.name.includes('standread-preview'))
    assert.deepEqual(context.authCookies.sessionToken.attributes, {
      secure: true, sameSite: 'lax', path: '/', httpOnly: true, maxAge: 604800,
    })
    assert.deepEqual([...new Set(context.trustedOrigins)], ['https://preview.example.test'])
  } finally { await pool.end() }
})

test('Production keeps the existing secret bytes, cookie name and session lifetime', async () => {
  const secret = '  production_public_fixture_keep_bytes_7ea31a0d  '
  const configuration = resolveAuthEnvironment({
    VERCEL_ENV: 'production', BETTER_AUTH_URL: 'https://production.example.test',
    DATABASE_URL: 'postgresql://fixture:public_fixture@database.example.test/production',
    BETTER_AUTH_SECRET: secret,
  })
  const pool = new Pool(configuration.database)
  try {
    const context = await createStandreadAuth(configuration, pool).$context
    assert.equal(context.secret, secret)
    assert.equal(context.authCookies.sessionToken.name, '__Secure-better-auth.session_token')
    assert.deepEqual(context.authCookies.sessionToken.attributes, {
      secure: true, sameSite: 'lax', path: '/', httpOnly: true, maxAge: 604800,
    })
    assert.equal(context.options.session?.updateAge, 86400)
  } finally { await pool.end() }
})

test('ambient rotation keys cannot override the actual Preview SDK secret', async () => {
  const previous = process.env.BETTER_AUTH_SECRETS
  process.env.BETTER_AUTH_SECRETS = 'private_malformed_ambient_fixture'
  const configuration = resolveAuthEnvironment(preview)
  const pool = new Pool(configuration.database)
  try {
    const context = await createStandreadAuth(configuration, pool).$context
    assert.equal(context.secret, preview.PREVIEW_BETTER_AUTH_SECRET)
    assert.ok(typeof context.secretConfig !== 'string')
    assert.equal(context.secretConfig.currentVersion, 1)
  } finally {
    if (previous === undefined) delete process.env.BETTER_AUTH_SECRETS
    else process.env.BETTER_AUTH_SECRETS = previous
    await pool.end()
  }
})

test('existing short Production legacy secrets retain SDK compatibility; Preview still rejects short keys', async () => {
  const secret = 'short-legacy-fixture'
  const configuration = resolveAuthEnvironment({ VERCEL_ENV: 'production', BETTER_AUTH_URL: 'https://production.example.test',
    DATABASE_URL: 'postgresql://fixture:public_fixture@database.example.test/production', BETTER_AUTH_SECRET: secret,
  })
  const pool = new Pool(configuration.database)
  try {
    const context = await createStandreadAuth(configuration, pool).$context
    assert.equal(context.secret, secret)
    assert.equal(context.authCookies.sessionToken.name, '__Secure-better-auth.session_token')
    assert.throws(() => resolveAuthEnvironment({ ...preview, PREVIEW_BETTER_AUTH_SECRET: secret }))
  } finally { await pool.end() }
})

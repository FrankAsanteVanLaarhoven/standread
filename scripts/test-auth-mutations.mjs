import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const cases = [
  ['missing Preview secret accepted', 'auth-environment.ts', 'Preview never falls back', s => s.replace('const value = env[key]', "const value = env[key] ?? (key === 'PREVIEW_BETTER_AUTH_SECRET' ? 'public_mutant_fixture_never_deploy_77a1' : undefined)")],
  ['missing Preview database accepted', 'auth-environment.ts', 'Preview never falls back', s => s.replace('const value = env[key]', "const value = env[key] ?? (key === 'PREVIEW_DATABASE_URL' ? 'postgresql://fixture:fixture@production-db.example.test/app' : undefined)")],
  ['generic Production credential fallback', 'auth-environment.ts', 'Preview never falls back', s => s
    .replace('preview && (env.DATABASE_URL || env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRETS || env.AUTH_SECRET)', 'false')
    .replace('const value = env[key]', "const value = env[key] ?? (key === 'PREVIEW_DATABASE_URL' ? env.DATABASE_URL : key === 'PREVIEW_BETTER_AUTH_SECRET' ? env.BETTER_AUTH_SECRET : undefined)")],
  ['Production auth URL selected in Preview', 'auth-environment.ts', 'Preview uses only', s => s
    .replace('`https://${deploymentHost}`', '`https://${env.VERCEL_PROJECT_PRODUCTION_URL || deploymentHost}`')
    .replace("env.VERCEL_PROJECT_PRODUCTION_URL && baseURL === origin(`https://${env.VERCEL_PROJECT_PRODUCTION_URL}`, 'VERCEL_PROJECT_PRODUCTION_URL', true)", 'false')],
  ['Production origin inherited as trusted', 'auth-environment.ts', 'Preview uses only', s => s.replace('trustedOrigins: [baseURL]', 'trustedOrigins: [baseURL, `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`]')],
  ['Secure cookies disabled', 'auth-environment.ts', 'real Better Auth context', s => s.replace('useSecureCookies: secure', 'useSecureCookies: false').replace('defaultCookieAttributes: { secure,', 'defaultCookieAttributes: { secure: false,')],
  ['HttpOnly cookies disabled', 'auth-environment.ts', 'real Better Auth context', s => s.replace('httpOnly: true', 'httpOnly: false')],
  ['SameSite cookie weakened', 'auth-environment.ts', 'real Better Auth context', s => s.replace("sameSite: 'lax'", "sameSite: 'none'")],
  ['cookie Domain shared across hosts', 'auth-environment.ts', 'real Better Auth context', s => s.replace("httpOnly: true, sameSite:", "httpOnly: true, domain: '.example.test', sameSite:")],
  ['Preview shares Production cookie prefix', 'auth-environment.ts', 'real Better Auth context', s => s.replace("preview ? 'standread-preview' : 'better-auth'", "'better-auth'")],
  ['SDK uses a shared secret', 'auth-factory.ts', 'real Better Auth context', s => s.replace('secret: configuration.secret', "secret: 'public_shared_mutant_fixture_never_deploy_77a1'").replace('secrets: configuration.secrets', "secrets: [{ version: 1, value: 'public_shared_mutant_fixture_never_deploy_77a1' }]")],
  ['ambient rotation overrides Preview SDK key', 'auth-factory.ts', 'ambient rotation keys cannot', s => s.replace('secrets: configuration.secrets', "secrets: [{ version: 3, value: 'public_shared_rotation_mutant_fixture_77a1' }]")],
  ['OAuth provider enabled', 'auth-factory.ts', 'real Better Auth context', s => s.replace('socialProviders: {}', "socialProviders: { google: { clientId: 'public-fixture', clientSecret: 'public-fixture' } }")],
  ['TLS certificate verification disabled', 'auth-environment.ts', 'database configuration rejects', s => s.replace('rejectUnauthorized: true as const', 'rejectUnauthorized: false as const')],
  ['TLS hostname verification bypassed', 'auth-environment.ts', 'database configuration rejects', s => s.replace('rejectUnauthorized: true as const', 'rejectUnauthorized: true as const, checkServerIdentity: () => undefined')],
  ['TLS disabled through connection string', 'auth-environment.ts', 'database configuration rejects', s => s
    .replace("parameters.some(([name, mode]) => name !== 'sslmode' || mode !== 'verify-full') || parameters.length > 1", 'false')
    .replace('const tls = hosted || !loopback(url.hostname)', "const tls = url.searchParams.get('sslmode') !== 'disable' && (hosted || !loopback(url.hostname))")],
  ['database credentials exposed in error', 'auth-environment.ts', 'configuration errors do not reveal', s => s.replace('fail(`${key} only permits the optional sslmode=verify-full parameter`)', 'fail(value)')],
]

for (const [name, file, test, transform] of cases) {
  const directory = await mkdtemp(path.join(root, '.auth-mutation-'))
  try {
    for (const filename of ['auth-environment.ts', 'auth-environment.test.ts', 'auth-factory.ts', 'auth-factory.test.ts']) {
      await copyFile(path.join(root, 'lib', filename), path.join(directory, filename))
    }
    const target = path.join(directory, file)
    const original = await readFile(target, 'utf8')
    const changed = transform(original)
    assert.notEqual(changed, original, `${name}: mutation must apply`)
    await writeFile(target, changed)
    const result = spawnSync(process.execPath, ['--experimental-strip-types', '--test', `--test-name-pattern=${test}`,
      path.join(directory, 'auth-environment.test.ts'), path.join(directory, 'auth-factory.test.ts')], { encoding: 'utf8', timeout: 30000 })
    assert.equal(result.error, undefined, `${name}: runner error`)
    assert.equal(result.status, 1, `${name}: mutant survived`)
    assert.match(`${result.stdout}\n${result.stderr}`, /ERR_ASSERTION/, `${name}: failure must be an invariant assertion`)
    process.stdout.write(`KILLED: ${name}\n`)
  } finally { await rm(directory, { recursive: true, force: true }) }
}

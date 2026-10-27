type Environment = Record<string, string | undefined>

function fail(message: string): never {
  // Configuration errors must not contain URLs, passwords, or secret values.
  throw new Error(`Standread auth configuration: ${message}`)
}

function required(env: Environment, key: string): string {
  const value = env[key]
  if (!value?.trim()) fail(`${key} is required`)
  return value
}

function parsedURL(value: string, key: string): URL {
  try { return new URL(value) } catch { return fail(`${key} must be a valid URL`) }
}

function loopback(hostname: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
}

function origin(value: string, key: string, hosted: boolean): string {
  const url = parsedURL(value, key)
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    fail(`${key} must contain an origin only`)
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && !hosted && loopback(url.hostname))) {
    fail(`${key} must use HTTPS, except for local loopback development`)
  }
  if (url.hostname.includes('*') || (hosted && (loopback(url.hostname) || url.port))) {
    fail(`${key} must be an exact hosted origin`)
  }
  return url.origin
}

function database(value: string, key: string, hosted: boolean, ca?: string) {
  const url = parsedURL(value, key)
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hash || url.pathname.length < 2) {
    fail(`${key} must name a PostgreSQL database`)
  }
  if (hosted && (!url.username || !url.password || loopback(url.hostname))) {
    fail(`${key} must supply dedicated hosted database credentials`)
  }
  // Do not allow connection-string parameters to override host/user/database or TLS.
  const parameters = [...url.searchParams.entries()]
  if (parameters.some(([name, mode]) => name !== 'sslmode' || mode !== 'verify-full') || parameters.length > 1) {
    fail(`${key} only permits the optional sslmode=verify-full parameter`)
  }
  const tls = hosted || !loopback(url.hostname)
  url.search = ''
  return {
    connectionString: url.toString(),
    ssl: tls ? { rejectUnauthorized: true as const, ...(ca ? { ca } : {}) } : false as const,
  }
}

function rotationSecrets(raw: string | undefined) {
  if (!raw) return undefined
  const seen = new Set<number>()
  return raw.split(',').map(entry => {
    const trimmed = entry.trim()
    const colon = trimmed.indexOf(':')
    const versionText = trimmed.slice(0, colon)
    const value = trimmed.slice(colon + 1).trim()
    // Preserve the installed SDK's Production rotation parsing/legacy-key behavior.
    const version = Number.parseInt(versionText, 10)
    if (colon < 1 || !Number.isInteger(version) || version < 0 || seen.has(version) || !value) {
      fail('BETTER_AUTH_SECRETS must contain unique nonnegative versions and valid secret values')
    }
    seen.add(version)
    return { version, value }
  })
}

/** Configuration adapter only: Better Auth remains the sole auth implementation. */
export function resolveAuthEnvironment(env: Environment) {
  if (env.VERCEL === '1' && !env.VERCEL_ENV) fail('hosted Vercel authentication requires VERCEL_ENV')
  const scope = env.VERCEL_ENV || (env.NODE_ENV === 'production' ? 'production' : 'development')
  if (!['production', 'preview', 'development'].includes(scope)) fail('unsupported deployment environment')
  if (scope === 'development' && env.VERCEL === '1' && env.NODE_ENV === 'production') {
    fail('a hosted production build cannot select development authentication')
  }
  const hosted = scope !== 'development'
  const preview = scope === 'preview'
  const secretKey = preview ? 'PREVIEW_BETTER_AUTH_SECRET' : 'BETTER_AUTH_SECRET'
  const databaseKey = preview ? 'PREVIEW_DATABASE_URL' : 'DATABASE_URL'
  const caKey = preview ? 'PREVIEW_DATABASE_CA_CERT' : 'DATABASE_CA_CERT'

  // Fail closed if Production's generic credential keys leak into Preview.
  if (preview && (env.DATABASE_URL || env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRETS || env.AUTH_SECRET)) {
    fail('Preview must not inherit generic database, auth, or rotation credentials; use Preview-only keys')
  }

  let baseURL: string
  if (preview) {
    const deploymentHost = required(env, 'VERCEL_URL')
    if (/[\/@?#:]/.test(deploymentHost)) fail('VERCEL_URL must be a deployment hostname')
    baseURL = origin(`https://${deploymentHost}`, 'VERCEL_URL', true)
    if (env.BETTER_AUTH_URL && origin(env.BETTER_AUTH_URL, 'BETTER_AUTH_URL', true) !== baseURL) {
      fail('Preview BETTER_AUTH_URL must equal its verified deployment origin')
    }
    if (env.VERCEL_PROJECT_PRODUCTION_URL && baseURL === origin(`https://${env.VERCEL_PROJECT_PRODUCTION_URL}`, 'VERCEL_PROJECT_PRODUCTION_URL', true)) {
      fail('Preview cannot use the production auth origin')
    }
  } else {
    baseURL = origin(env.BETTER_AUTH_URL?.trim() || (hosted
      ? required(env, 'BETTER_AUTH_URL') : 'http://127.0.0.1:3210'), 'BETTER_AUTH_URL', hosted)
  }

  const secret = hosted ? required(env, secretKey) : env[secretKey]
  const databaseURL = hosted ? required(env, databaseKey) : env[databaseKey]
  // Enforce new Preview strength without silently invalidating legacy Production keys.
  if (preview && secret && secret.length < 32) fail(`${secretKey} must contain at least 32 characters`)
  if (!hosted && Boolean(secret) !== Boolean(databaseURL)) fail('local database and auth secret must be configured together')
  const secure = new URL(baseURL).protocol === 'https:'
  const secrets = preview ? [{ version: 1, value: required(env, secretKey) }] : rotationSecrets(env.BETTER_AUTH_SECRETS)

  return {
    scope, baseURL, secret, secrets, configured: Boolean(secret && databaseURL),
    database: database(databaseURL || 'postgresql://127.0.0.1:5432/standread_local', databaseKey, hosted, env[caKey]),
    trustedOrigins: [baseURL],
    advanced: {
      trustedProxyHeaders: false,
      disableCSRFCheck: false,
      disableOriginCheck: false,
      crossSubDomainCookies: { enabled: false },
      cookiePrefix: preview ? 'standread-preview' : 'better-auth',
      useSecureCookies: secure,
      defaultCookieAttributes: { secure, httpOnly: true, sameSite: 'lax' as const, path: '/' },
    },
  }
}

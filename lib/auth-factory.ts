import { betterAuth } from 'better-auth'
import type { Pool } from 'pg'
import type { resolveAuthEnvironment } from './auth-environment.ts'

/** The app and local integration fixtures use this same Better Auth construction. */
export function createStandreadAuth(configuration: ReturnType<typeof resolveAuthEnvironment>, database: Pool) {
  // The SDK otherwise consults ambient rotation keys even with an explicit secret.
  if (!configuration.secrets && process.env.BETTER_AUTH_SECRETS) {
    throw new Error('Standread auth configuration: ambient rotation keys are not in the validated configuration')
  }
  return betterAuth({
    database,
    baseURL: configuration.baseURL,
    secret: configuration.secret,
    secrets: configuration.secrets,
    trustedOrigins: configuration.trustedOrigins,
    advanced: configuration.advanced,
    socialProviders: {},
    emailAndPassword: { enabled: true, autoSignIn: true },
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
  })
}

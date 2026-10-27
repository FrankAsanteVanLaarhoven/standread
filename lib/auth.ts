import { betterAuth } from "better-auth"
import { pool } from "@/lib/db"

/**
 * Whether auth is fully wired. Better Auth needs BETTER_AUTH_SECRET to sign
 * sessions; when it is missing we still build the app but surface a setup
 * notice on the auth pages instead of crashing the preview.
 */
/**
 * Whether this is a production deployment.
 *
 * `NEXT_PUBLIC_APP_ENV` wins when set, because `next build` sets `NODE_ENV` to
 * "production" for previews too, and a preview held to production rules would
 * refuse to boot rather than degrade.
 */
const isProduction =
  (process.env.NEXT_PUBLIC_APP_ENV?.trim().toLowerCase() || process.env.NODE_ENV) === "production"

const isDevelopment = process.env.NODE_ENV === "development"

/**
 * Whether auth is fully wired. Better Auth needs BETTER_AUTH_SECRET to sign
 * sessions; outside production we still build the app and surface a setup
 * notice on the auth pages instead of crashing the preview.
 *
 * In production a missing secret is fatal. It used to mean every visitor was
 * served as an anonymous free user with a working interface — a deployment that
 * looks healthy, signs nobody in, and silently treats the whole world as one
 * logged-out person. Failing at boot is the only place that is cheap to notice.
 */
export const isAuthConfigured = Boolean(process.env.BETTER_AUTH_SECRET)

if (isProduction && !isAuthConfigured) {
  throw new Error(
    "BETTER_AUTH_SECRET is not set. Refusing to start in production: without it " +
      "every visitor is served as an anonymous free user and no session can be signed.",
  )
}

/**
 * Origins Better Auth will accept a state-changing request from.
 *
 * Wildcards are development-only, and deliberately so. The v0 preview runs the
 * browser on a `*.vercel.run` sandbox origin while `V0_RUNTIME_URL` names a
 * `*.v0.build` domain, so neither alone is enough and sign-up fails with an
 * invalid-origin error until both are trusted.
 *
 * Production trusts exact configured origins only. Better Auth matches these as
 * wildcard HOST PATTERNS, not regular expressions — a pattern written as a
 * regex silently matches nothing, which fails open into "invalid origin" rather
 * than into over-trust, but fails all the same.
 */
const previewOrigins = isDevelopment
  ? ["https://*.vercel.run", "https://*.v0.build", "http://localhost:*", "http://127.0.0.1:*"]
  : []

export const auth = betterAuth({
  database: pool,
  baseURL:
    process.env.BETTER_AUTH_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : process.env.V0_RUNTIME_URL),
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
  },
  trustedOrigins: [
    // Exact origins, in every environment. V0_RUNTIME_URL is a full URL the
    // sandbox supplies; the two Vercel variables are bare hosts.
    ...(process.env.V0_RUNTIME_URL ? [process.env.V0_RUNTIME_URL] : []),
    ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
    ...(process.env.VERCEL_PROJECT_PRODUCTION_URL ? [`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`] : []),
    // Wildcard preview hosts. Empty outside development — see `previewOrigins`.
    ...previewOrigins,
  ],
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // 1 day
  },
  ...(process.env.NODE_ENV === "development" && (process.env.V0_RUNTIME_URL || process.env.VERCEL_URL)
    ? {
        advanced: {
          // The v0 preview iframe is a different HTTPS host from this app.
          // A local http://127.0.0.1 session keeps the default cookie so the
          // browser will store it.
          defaultCookieAttributes: {
            sameSite: "none" as const,
            secure: true,
          },
        },
      }
    : {}),
})

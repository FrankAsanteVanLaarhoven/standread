import { betterAuth } from "better-auth"
import { pool } from "@/lib/db"

/**
 * Whether auth is fully wired. Better Auth needs BETTER_AUTH_SECRET to sign
 * sessions; when it is missing we still build the app but surface a setup
 * notice on the auth pages instead of crashing the preview.
 */
export const isAuthConfigured = Boolean(process.env.BETTER_AUTH_SECRET)

console.log("[v0] auth origin env check", {
  V0_RUNTIME_URL: process.env.V0_RUNTIME_URL,
  VERCEL_URL: process.env.VERCEL_URL,
  VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
  NODE_ENV: process.env.NODE_ENV,
})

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
    ...(process.env.V0_RUNTIME_URL ? [process.env.V0_RUNTIME_URL] : []),
    ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
    ...(process.env.VERCEL_PROJECT_PRODUCTION_URL ? [`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`] : []),
    // The v0 preview iframe and the underlying sandbox dev server can each be
    // reached directly on localhost at various ports — trust all of them in
    // development so "Invalid origin" doesn't block sign-up/sign-in locally.
    // Better Auth matches these as wildcard host patterns (not regex).
    ...(process.env.NODE_ENV === "development" ? ["http://localhost:*", "http://127.0.0.1:*"] : []),
  ],
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // 1 day
  },
  ...(process.env.NODE_ENV === "development"
    ? {
        advanced: {
          // In dev (v0 preview iframe), force cross-site cookies so the
          // session cookie is stored by the browser.
          defaultCookieAttributes: {
            sameSite: "none" as const,
            secure: true,
          },
        },
      }
    : {}),
})

/**
 * Where NQ-FIN is, and the guarantee that only the server knows.
 * --------------------------------------------------------------
 * One origin, read from one environment variable, resolved in one place. No
 * component, hook or client bundle learns the backend hostname: the variable is
 * deliberately NOT prefixed `NEXT_PUBLIC_`, so Next.js will not inline it, and
 * `assertServerOnly()` turns an accidental client import into a loud failure
 * rather than a silent leak.
 *
 * Fails closed. An unset origin raises rather than defaulting to localhost —
 * a default would let a misconfigured deployment quietly serve a developer's
 * machine, which is the failure mode `lib/auth.ts:9` already has and which this
 * layer exists not to repeat.
 */

/** The only environment variable this layer reads. */
export const API_BASE_URL_VAR = "NQFIN_API_BASE_URL"

export class ConfigurationError extends Error {
  readonly code = "NQFIN_CONFIGURATION"

  constructor(message: string) {
    super(message)
    this.name = "ConfigurationError"
  }
}

export class ClientBoundaryError extends Error {
  readonly code = "NQFIN_CLIENT_BOUNDARY"

  constructor(message: string) {
    super(message)
    this.name = "ClientBoundaryError"
  }
}

/**
 * Throw if this module tree is evaluated in a browser.
 *
 * The backend keeps `SameSite=Lax` on its session cookie, which is only safe
 * while the browser never calls it directly. A direct browser fetch would have
 * required `SameSite=None` — discarding the protection being relied upon. This
 * guard is the cheap enforcement of that architecture; `server-only` would be
 * the idiomatic one but is not a dependency of this repository and INT-1 adds
 * none.
 */
export function assertServerOnly(context: string): void {
  if (typeof window !== "undefined") {
    throw new ClientBoundaryError(
      `${context} is server-only: NQ-FIN must be reached through the BFF, never from the browser.`,
    )
  }
}

/**
 * Whatever carries the environment. Deliberately not `NodeJS.ProcessEnv`: this
 * module has no reason to depend on Node's global type shape, and a plain
 * record is what a test can construct.
 */
export type EnvSource = Record<string, string | undefined>

export interface NqFinConfig {
  /** Origin only, no trailing slash. Paths are appended by the transport. */
  readonly apiBaseUrl: string
}

/**
 * Resolve the backend origin, or explain precisely what is missing.
 *
 * Not memoised: the cost is one environment read, and caching would make a
 * changed value in a long-lived server process invisible until restart.
 */
export function loadConfig(env: EnvSource = process.env): NqFinConfig {
  const raw = env[API_BASE_URL_VAR]
  if (!raw || raw.trim().length === 0) {
    throw new ConfigurationError(
      `${API_BASE_URL_VAR} is not set. NQ-FIN cannot be reached, and this layer will not guess an origin.`,
    )
  }

  const trimmed = raw.trim()
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new ConfigurationError(`${API_BASE_URL_VAR} is not a valid absolute URL: ${trimmed}`)
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ConfigurationError(`${API_BASE_URL_VAR} must be http(s), got ${parsed.protocol}`)
  }

  // Strip any trailing slash so `${apiBaseUrl}${path}` never doubles it.
  return { apiBaseUrl: trimmed.replace(/\/+$/, "") }
}

/** True when an origin is configured, without throwing. For status surfaces. */
export function isConfigured(env: EnvSource = process.env): boolean {
  try {
    loadConfig(env)
    return true
  } catch {
    return false
  }
}

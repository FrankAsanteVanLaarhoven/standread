/**
 * The only path from NQ-FIN-UI to NQ-FIN.
 * ---------------------------------------
 * Server-side. Every call forwards the member's session cookie from the
 * incoming request; the browser never holds a token and never reaches the
 * backend itself. That is what lets NQ-FIN keep `SameSite=Lax` on its session
 * cookie — a cross-origin call from the browser would have forced
 * `SameSite=None`, discarding the protection being relied upon
 * (`NQ-FIN/apps/public-web/src/lib/client.ts:33-40` makes the same argument).
 *
 * Dependencies are injected rather than imported. `next/headers` is bound in
 * `client.ts`, so this module stays loadable under
 * `node --experimental-strip-types --test` with a stub fetch — a transport that
 * cannot be tested without a running Next server is a transport whose failure
 * paths never get tested.
 */
import { assertServerOnly } from "./config.ts"
import type { NqFinConfig } from "./config.ts"
import { NqFinApiError } from "./errors.ts"

/** Ten seconds. Longer than any audited endpoint needs, short enough that a
 *  hung backend surfaces as a failure rather than a spinner. */
export const TIMEOUT_MS = 10_000

export const PREFIX = "/v1"

export interface TransportDeps {
  readonly config: NqFinConfig
  readonly fetchImpl: typeof fetch
  /** The `Cookie` header to relay, already serialised. Empty string when none. */
  readonly cookieHeader: () => Promise<string>
}

export interface CallOptions {
  readonly method?: "GET" | "POST" | "DELETE"
  readonly body?: unknown
  /** CSRF token from `/v1/customers/me`. Required by every audited mutation
   *  except `/rights/decide`, which the backend does not currently demand it
   *  for — see worksheet §3, open item 1. */
  readonly csrf?: string
  readonly headers?: Record<string, string>
  /** Set-Cookie values the backend returned, for a caller that must relay them. */
  readonly collectCookies?: string[]
}

/**
 * Issue one request and return its parsed body, or throw `NqFinApiError`.
 *
 * No retry, anywhere. Retrying a login multiplies rate-limit consumption;
 * retrying a reservation could take a second slot against the member's capacity;
 * retrying a one-time token replays it and turns a success into a confusing
 * failure. A caller that genuinely wants a second attempt can make one.
 */
export async function call<T>(path: string, options: CallOptions, deps: TransportDeps): Promise<T> {
  assertServerOnly("nqfin transport")

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  const headers: Record<string, string> = { Accept: "application/json" }
  if (options.body !== undefined) headers["Content-Type"] = "application/json"
  if (options.csrf) headers["X-NQFIN-CSRF"] = options.csrf
  Object.assign(headers, options.headers ?? {})

  const cookie = await deps.cookieHeader()
  if (cookie) headers.Cookie = cookie

  let response: Response
  try {
    response = await deps.fetchImpl(`${deps.config.apiBaseUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
      cache: "no-store",
    })
  } catch (error) {
    throw new NqFinApiError(
      "UPSTREAM_UNREACHABLE",
      503,
      error instanceof Error && error.name === "AbortError"
        ? "NQ-FIN did not respond in time"
        : "NQ-FIN is unreachable",
    )
  } finally {
    clearTimeout(timer)
  }

  if (options.collectCookies) {
    for (const value of response.headers.getSetCookie?.() ?? []) {
      options.collectCookies.push(value)
    }
  }

  if (!response.ok) {
    // FastAPI nests the domain failure under `detail`. Preserving `code` from
    // that body is the whole point of this branch: it is what keeps
    // STREAM_CAPACITY_REACHED distinguishable from COMPETITION_NOT_COVERED
    // three layers up.
    let code = "UPSTREAM_ERROR"
    let detail: Record<string, unknown> = {}
    try {
      const parsed = (await response.json()) as { detail?: unknown }
      if (parsed && typeof parsed.detail === "object" && parsed.detail !== null) {
        detail = parsed.detail as Record<string, unknown>
        if (typeof detail.code === "string" && detail.code.length > 0) code = detail.code
      }
    } catch {
      // A non-JSON error body carries nothing the status does not.
    }
    throw new NqFinApiError(code, response.status, `NQ-FIN returned ${response.status}`, detail)
  }

  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

/**
 * Run a call and return either its value or the failure, without throwing.
 *
 * For surfaces that must render a refusal rather than crash — a wall tile
 * refused for capacity is a normal outcome, not an exception.
 */
export async function attempt<T>(
  run: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; error: NqFinApiError }> {
  try {
    return { ok: true, value: await run() }
  } catch (error) {
    if (error instanceof NqFinApiError) return { ok: false, error }
    throw error
  }
}

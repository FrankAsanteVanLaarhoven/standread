import "server-only"

/**
 * Shared low-level provider helpers, kept in their own module so both the
 * live seam (`live.ts`) and individual provider implementations can import
 * them without creating a circular dependency.
 */

export class NotWiredError extends Error {
  constructor(domain: string) {
    super(`Live provider for "${domain}" is configured but not yet implemented.`)
    this.name = "NotWiredError"
  }
}

/**
 * Fetch helper for JSON providers. Uses Next.js fetch caching so live routes
 * get ISR-style revalidation for free. Adjust `revalidate` per domain SLA
 * (tracking = 0, fixtures = 15s, graph = 60s, etc.).
 */
export async function providerFetch<T>(
  url: string,
  init: RequestInit & { revalidate?: number } = {},
): Promise<T> {
  const { revalidate = 15, ...rest } = init
  const res = await fetch(url, {
    ...rest,
    next: { revalidate },
  } as RequestInit & { next: { revalidate: number } })
  if (!res.ok) throw new Error(`Provider ${url} responded ${res.status}`)
  return (await res.json()) as T
}

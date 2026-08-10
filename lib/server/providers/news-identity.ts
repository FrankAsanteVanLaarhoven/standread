/**
 * Stable identity for a news item.
 * --------------------------------
 * Extracted from `rss.ts` and kept dependency-free (only `node:crypto`, which
 * is built in) so it can be unit-tested with
 * `node --experimental-strip-types --test`, the same reasoning as
 * `lib/contracts/invariants.ts`.
 *
 * THE DEFECT THIS REPLACES. Identity used to be
 *
 *     `news-${source}-${Buffer.from(url || title).toString("base64").slice(0, 20)}`
 *
 * Twenty base64 characters encode fifteen bytes, so the id was decided by the
 * first fifteen characters of the URL. For The Guardian that is
 * `https://www.the` — the same for every article on the site. Every Guardian
 * headline therefore received the same id, the title-based dedupe upstream kept
 * them all (different titles), and React rendered a list whose keys collided.
 *
 * A prefix of a URL is not an identity. This hashes the whole thing.
 */
import { createHash } from "node:crypto"

/**
 * Query parameters that identify a referral, not an article.
 *
 * Two links to the same piece that differ only in campaign tagging are the same
 * article, and treating them as different items shows a reader the same
 * headline twice.
 */
const TRACKING_PARAMS = /^(utm_.*|fbclid|gclid)$/i

/**
 * A URL reduced to the article it points at.
 *
 * Drops the fragment and any tracking parameters, and leaves everything else
 * alone — host case, path, ordering and remaining query are all preserved,
 * because normalising further risks merging two genuinely different articles,
 * which is a worse failure than showing one twice.
 *
 * An unparseable URL is returned unchanged rather than discarded: it is still
 * the best identity available, and dropping it would fall back to the title,
 * where two different articles can legitimately share one.
 */
export function canonicaliseUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ""
  try {
    const url = new URL(trimmed)
    url.hash = ""
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAMS.test(key)) url.searchParams.delete(key)
    }
    return url.toString()
  } catch {
    return trimmed
  }
}

/**
 * The identity string an id is derived from.
 *
 * `source` is part of it deliberately: the same URL syndicated by two feeds is
 * two rows in the panel, and they need distinct keys. The separator is a
 * newline because it cannot appear in either component, so no pair of
 * (source, url) values can collide by concatenating differently.
 *
 * Falls back to the title only when there is no URL at all.
 */
export function newsIdentity(source: string, url: string, title: string): string {
  const canonical = canonicaliseUrl(url)
  return `${source}\n${canonical || title}`
}

/**
 * A deterministic id for one news item.
 *
 * SHA-256 over the full identity, truncated to 24 hex characters (96 bits).
 * Truncation is safe here in a way the old prefix was not: every input byte
 * affects every output byte, so two inputs differing anywhere produce unrelated
 * digests. Ninety-six bits leaves a collision effectively impossible across a
 * wire of a few dozen headlines.
 */
export function newsId(source: string, url: string, title: string): string {
  const digest = createHash("sha256").update(newsIdentity(source, url, title), "utf8").digest("hex")
  return `news-${digest.slice(0, 24)}`
}

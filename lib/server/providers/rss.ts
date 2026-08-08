import "server-only"

import type { NewsItem } from "@/lib/contracts"

/**
 * RSS news provider — genuinely FREE, open football headlines.
 * ------------------------------------------------------------
 * Sources are public RSS feeds (BBC Sport, The Guardian). No key, no signup.
 * We fetch + parse server-side (no dependency) and hand the UI clean
 * `NewsItem`s tagged REAL_DATA. Everything renders IN-APP — the UI never
 * navigates the user out to an external site.
 *
 * Add more feeds via the NEWS_RSS_EXTRA env var (comma-separated URLs).
 */

interface Feed {
  url: string
  source: string
}

const FEEDS: Feed[] = [
  { url: "https://feeds.bbci.co.uk/sport/football/rss.xml", source: "BBC Sport" },
  { url: "https://www.theguardian.com/football/rss", source: "The Guardian" },
]

function extraFeeds(): Feed[] {
  const raw = process.env.NEWS_RSS_EXTRA?.trim()
  if (!raw) return []
  return raw
    .split(",")
    .map((u) => u.trim())
    .filter(Boolean)
    .map((url) => {
      let host = "Custom feed"
      try {
        host = new URL(url).hostname.replace(/^www\./, "")
      } catch {
        /* keep default label */
      }
      return { url, source: host }
    })
}

/* ------------------------------------------------------------------ */
/* Tiny, dependency-free XML helpers                                   */
/* ------------------------------------------------------------------ */

function stripCdata(s: string): string {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
}

function stripTags(s: string): string {
  return s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
}

function tag(block: string, name: string): string {
  const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"))
  return m ? decodeEntities(stripCdata(m[1])).trim() : ""
}

function parseItems(xml: string, source: string): NewsItem[] {
  const items: NewsItem[] = []
  const blocks = xml.match(/<item[\s\S]*?<\/item>/gi) ?? []
  for (const block of blocks) {
    const title = stripTags(tag(block, "title"))
    if (!title) continue
    const rawDesc = tag(block, "description")
    const summary = stripTags(rawDesc).slice(0, 320)
    const url = tag(block, "link") || tag(block, "guid")
    const pub = tag(block, "pubDate") || tag(block, "dc:date")
    let publishedAt: string | null = null
    if (pub) {
      const t = Date.parse(pub)
      publishedAt = Number.isFinite(t) ? new Date(t).toISOString() : null
    }
    items.push({
      id: `news-${source}-${Buffer.from(url || title).toString("base64").slice(0, 20)}`,
      title,
      summary,
      source,
      url,
      publishedAt,
      dataState: "REAL_DATA",
    })
  }
  return items
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

let cache: { at: number; items: NewsItem[] } | null = null

async function fetchFeed(feed: Feed): Promise<NewsItem[]> {
  try {
    const res = await fetch(feed.url, {
      headers: { "user-agent": "NQ-FIN/1.0 (+https://vercel.com)" },
      next: { revalidate: 180 },
    })
    if (!res.ok) return []
    const xml = await res.text()
    return parseItems(xml, feed.source)
  } catch {
    return []
  }
}

/**
 * Real football headlines. Optionally filtered by a free-text query (team or
 * competition name) — when nothing matches we fall back to the full wire so
 * the panel is never empty.
 */
export async function getRealNews(query?: string, limit = 24): Promise<NewsItem[]> {
  if (!cache || Date.now() - cache.at > 120_000) {
    const feeds = [...FEEDS, ...extraFeeds()]
    const batches = await Promise.all(feeds.map(fetchFeed))
    const merged = batches.flat()
    // Dedupe by title, newest first.
    const seen = new Set<string>()
    const deduped: NewsItem[] = []
    for (const n of merged) {
      const k = n.title.toLowerCase()
      if (seen.has(k)) continue
      seen.add(k)
      deduped.push(n)
    }
    deduped.sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""))
    cache = { at: Date.now(), items: deduped }
  }

  const all = cache.items
  if (all.length === 0) throw new Error("No RSS items returned")

  const q = query?.trim().toLowerCase()
  if (q) {
    // Match any significant token from the query against title/summary.
    const tokens = q.split(/\s+/).filter((t) => t.length > 2)
    const scored = all
      .map((n) => {
        const hay = `${n.title} ${n.summary}`.toLowerCase()
        const score = tokens.reduce((s, t) => (hay.includes(t) ? s + 1 : s), 0)
        return { n, score }
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
    if (scored.length > 0) return scored.slice(0, limit).map((x) => x.n)
    // No topical hits → fall back to the general wire rather than an empty panel.
  }
  return all.slice(0, limit)
}

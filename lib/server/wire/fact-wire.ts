import "server-only"

import {
  FACT_FILE,
  acceptWirePost,
  reporterByHandle,
  twitchLogins,
  wireNote,
  type FactReporter,
  type FactWire,
  type WireStream,
} from "@/lib/news/fact-file"
import { readFactSnapshot, writeFactSnapshot } from "./redis-bus"

const MEMORY_MS = 45_000
const REDIS_TTL_S = 90

let memory: { at: number; wire: FactWire } | null = null
const authorIds = new Map<string, string>()

function redisUrl(): string {
  return process.env.REDIS_URL?.trim() ?? ""
}

function xToken(): string {
  return process.env.X_BEARER_TOKEN?.trim() || process.env.TWITTER_BEARER_TOKEN?.trim() || ""
}

async function xGet(path: string, token: string): Promise<unknown | null> {
  try {
    const res = await fetch(`https://api.x.com${path}`, {
      headers: { authorization: `Bearer ${token}`, "user-agent": "Standread/1.0", accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

async function loadAuthors(token: string): Promise<boolean> {
  if (authorIds.size === FACT_FILE.length) return true
  const names = FACT_FILE.map((reporter) => reporter.handle).join(",")
  const body = await xGet(`/2/users/by?usernames=${encodeURIComponent(names)}`, token)
  const data = body && typeof body === "object" && "data" in body ? (body as { data?: unknown }).data : null
  if (!Array.isArray(data)) return false
  for (const row of data) {
    if (!row || typeof row !== "object") continue
    const id = "id" in row && typeof row.id === "string" ? row.id : ""
    const username = "username" in row && typeof row.username === "string" ? row.username : ""
    const reporter = FACT_FILE.find((item) => item.handle.toLowerCase() === username.toLowerCase())
    if (reporter && /^\d+$/.test(id)) authorIds.set(reporter.handle, id)
  }
  return authorIds.size > 0
}

async function postsFor(reporter: FactReporter, token: string): Promise<FactWire["posts"]> {
  const authorId = authorIds.get(reporter.handle)
  if (!authorId) return []
  const body = await xGet(
    `/2/users/${authorId}/tweets?max_results=5&exclude=retweets,replies&tweet.fields=created_at,author_id`,
    token,
  )
  const data = body && typeof body === "object" && "data" in body ? (body as { data?: unknown }).data : null
  if (!Array.isArray(data)) return []
  const posts: FactWire["posts"] = []
  for (const row of data) {
    if (!row || typeof row !== "object") continue
    const id = "id" in row && typeof row.id === "string" ? row.id : ""
    const text = "text" in row && typeof row.text === "string" ? row.text : ""
    const author = "author_id" in row && typeof row.author_id === "string" ? row.author_id : null
    const created = "created_at" in row && typeof row.created_at === "string" ? row.created_at : null
    const post = acceptWirePost(reporter, { id, text, authorId: author, createdAt: created }, authorId)
    if (post) posts.push(post)
  }
  return posts
}

async function fetchPosts(token: string): Promise<{ x: FactWire["connections"]["x"]; posts: FactWire["posts"] }> {
  if (token.length < 20) return { x: "not_connected", posts: [] }
  const known = await loadAuthors(token)
  if (!known) return { x: "failed", posts: [] }
  const posts: FactWire["posts"] = []
  for (const reporter of FACT_FILE) {
    posts.push(...(await postsFor(reporter, token)))
  }
  posts.sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""))
  return { x: "connected", posts }
}

async function fetchStreams(): Promise<{ twitch: FactWire["connections"]["twitch"]; streams: WireStream[] }> {
  const logins = twitchLogins()
  if (logins.length === 0) return { twitch: "no_channel", streams: [] }
  const clientId = process.env.TWITCH_CLIENT_ID?.trim() ?? ""
  const secret = process.env.TWITCH_CLIENT_SECRET?.trim() ?? ""
  if (!clientId || !secret) return { twitch: "not_connected", streams: [] }
  try {
    const tokenRes = await fetch("https://id.twitch.tv/oauth2/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "Standread/1.0" },
      body: new URLSearchParams({ client_id: clientId, client_secret: secret, grant_type: "client_credentials" }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    })
    if (!tokenRes.ok) return { twitch: "failed", streams: [] }
    const tokenBody = (await tokenRes.json()) as { access_token?: string }
    if (!tokenBody.access_token) return { twitch: "failed", streams: [] }
    const query = logins.map((login) => `user_login=${encodeURIComponent(login)}`).join("&")
    const live = await fetch(`https://api.twitch.tv/helix/streams?${query}`, {
      headers: {
        authorization: `Bearer ${tokenBody.access_token}`,
        "client-id": clientId,
        "user-agent": "Standread/1.0",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    })
    if (!live.ok) return { twitch: "failed", streams: [] }
    const body = (await live.json()) as { data?: { user_login?: string; title?: string; viewer_count?: number; started_at?: string }[] }
    const allowed = new Set(logins.map((login) => login.toLowerCase()))
    const streams: WireStream[] = []
    for (const row of body.data ?? []) {
      const login = row.user_login?.trim() ?? ""
      if (!allowed.has(login.toLowerCase())) continue
      const reporter = FACT_FILE.find((item) => item.twitch?.toLowerCase() === login.toLowerCase())
      if (!reporter) continue
      streams.push({
        login,
        name: reporter.name,
        title: (row.title ?? "").replace(/\s+/g, " ").trim().slice(0, 180),
        viewerCount: typeof row.viewer_count === "number" && row.viewer_count >= 0 ? Math.round(row.viewer_count) : 0,
        startedAt: row.started_at && Number.isFinite(Date.parse(row.started_at)) ? new Date(row.started_at).toISOString() : null,
      })
    }
    return { twitch: "connected", streams }
  } catch {
    return { twitch: "failed", streams: [] }
  }
}

function withRedis(wire: Omit<FactWire, "note">, redis: FactWire["connections"]["redis"]): FactWire {
  const next: FactWire = { ...wire, connections: { ...wire.connections, redis }, note: "" }
  next.note = wireNote(next)
  return next
}

async function fetchFresh(): Promise<FactWire> {
  const [{ x, posts }, { twitch, streams }] = await Promise.all([fetchPosts(xToken()), fetchStreams()])
  return withRedis(
    {
      fetchedAt: new Date().toISOString(),
      reporters: [...FACT_FILE],
      posts,
      streams,
      connections: { x, redis: "not_connected", twitch },
    },
    "not_connected",
  )
}

function freshEnough(wire: FactWire, at: number): boolean {
  return Date.now() - at < MEMORY_MS && Date.now() - Date.parse(wire.fetchedAt) < MEMORY_MS
}

/** The correspondent list always comes from the file. A cached post has to match one of them. */
function trustedWire(parsed: FactWire): Omit<FactWire, "note"> | null {
  const x = parsed?.connections?.x
  const twitch = parsed?.connections?.twitch
  if (x !== "connected" && x !== "not_connected" && x !== "failed") return null
  if (twitch !== "connected" && twitch !== "not_connected" && twitch !== "failed" && twitch !== "no_channel") return null
  if (!Number.isFinite(Date.parse(parsed.fetchedAt))) return null
  const posts: FactWire["posts"] = []
  for (const post of parsed.posts ?? []) {
    const reporter = post?.handle ? reporterByHandle(post.handle) : null
    if (!reporter) continue
    const kept = acceptWirePost(reporter, { id: String(post.id ?? ""), text: String(post.text ?? ""), createdAt: post.publishedAt }, null)
    if (kept) posts.push(kept)
  }
  const allowed = new Set(twitchLogins().map((login) => login.toLowerCase()))
  const streams = (parsed.streams ?? []).filter(
    (stream) => typeof stream?.login === "string" && allowed.has(stream.login.toLowerCase()),
  )
  return {
    fetchedAt: new Date(parsed.fetchedAt).toISOString(),
    reporters: [...FACT_FILE],
    posts,
    streams,
    connections: { x, redis: "not_connected", twitch },
  }
}

export async function loadFactWire(): Promise<FactWire> {
  const url = redisUrl()
  if (url) {
    const cached = await readFactSnapshot(url)
    if (cached) {
      try {
        const parsed = trustedWire(JSON.parse(cached) as FactWire)
        if (parsed && freshEnough({ ...parsed, note: "" }, Date.parse(parsed.fetchedAt))) {
          return withRedis(parsed, "connected")
        }
      } catch {
        /* A bad snapshot is ignored and fetched again. */
      }
    }
  }
  if (memory && freshEnough(memory.wire, memory.at)) {
    return withRedis(memory.wire, url ? memory.wire.connections.redis : "not_connected")
  }
  const wire = await fetchFresh()
  const wrote = url ? await writeFactSnapshot(url, JSON.stringify(withRedis(wire, "connected")), REDIS_TTL_S) : false
  const stored = withRedis(wire, wrote ? "connected" : "not_connected")
  memory = { at: Date.now(), wire: stored }
  return stored
}

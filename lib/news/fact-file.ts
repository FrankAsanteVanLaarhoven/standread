/**
 * Named correspondents only. An anonymous account is not on this file.
 * A post is that correspondent's report, not a club announcement.
 * Alasdair Gold is the Tottenham correspondent. A similar surname is not added beside him.
 */

export type FactReporter = {
  id: string
  name: string
  handle: string
  outlet: string
  beat: string
  /** What a post from this correspondent means. */
  standard: string
  /** Twitch login, only when that correspondent publishes a channel. */
  twitch: string | null
}

export const FACT_FILE: readonly FactReporter[] = [
  {
    id: "romano",
    name: "Fabrizio Romano",
    handle: "FabrizioRomano",
    outlet: "Independent correspondent",
    beat: "Transfers",
    standard: "Here we go is his confirmation. It is not a club announcement.",
    twitch: null,
  },
  {
    id: "ornstein",
    name: "David Ornstein",
    handle: "David_Ornstein",
    outlet: "The Athletic",
    beat: "Football correspondent",
    standard: "A post is his report for The Athletic.",
    twitch: null,
  },
  {
    id: "gold",
    name: "Alasdair Gold",
    handle: "AlasdairGold",
    outlet: "football.london and the Daily Mirror",
    beat: "Tottenham Hotspur",
    standard: "A post is his report on Tottenham Hotspur.",
    twitch: null,
  },
  {
    id: "dimarzio",
    name: "Gianluca Di Marzio",
    handle: "DiMarzio",
    outlet: "Sky Sport",
    beat: "Transfers",
    standard: "A post is his report for Sky Sport.",
    twitch: null,
  },
  {
    id: "twomey",
    name: "Liam Twomey",
    handle: "liam_twomey",
    outlet: "The Athletic",
    beat: "Chelsea",
    standard: "A post is his report on Chelsea for The Athletic.",
    twitch: null,
  },
]

export type WireLink = "connected" | "not_connected" | "failed" | "no_channel"

export type WirePost = {
  id: string
  handle: string
  name: string
  text: string
  publishedAt: string | null
}

export type WireStream = {
  login: string
  name: string
  title: string
  viewerCount: number
  startedAt: string | null
}

export type FactWire = {
  fetchedAt: string
  reporters: FactReporter[]
  posts: WirePost[]
  streams: WireStream[]
  connections: {
    x: Exclude<WireLink, "no_channel">
    redis: "connected" | "not_connected"
    twitch: WireLink
  }
  note: string
}

const HANDLE = /^[A-Za-z0-9_]{1,15}$/

export function factHandles(): string[] {
  return FACT_FILE.map((reporter) => reporter.handle)
}

export function reporterByHandle(handle: string): FactReporter | null {
  const key = handle.toLowerCase()
  return FACT_FILE.find((reporter) => reporter.handle.toLowerCase() === key) ?? null
}

export function twitchLogins(reporters: readonly Pick<FactReporter, "twitch">[] = FACT_FILE): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const reporter of reporters) {
    const login = reporter.twitch?.trim()
    if (!login || !/^[A-Za-z0-9_]{1,25}$/.test(login)) continue
    const key = login.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(login)
  }
  return out
}

export function acceptWirePost(
  reporter: FactReporter,
  tweet: { id: string; text: string; authorId?: string | null; createdAt?: string | null },
  expectedAuthorId: string | null,
): WirePost | null {
  if (!HANDLE.test(reporter.handle)) return null
  if (!/^\d{1,25}$/.test(tweet.id)) return null
  if (expectedAuthorId && tweet.authorId && tweet.authorId !== expectedAuthorId) return null
  const text = tweet.text.replace(/\s+/g, " ").trim().slice(0, 2000)
  if (!text) return null
  const parsed = tweet.createdAt ? Date.parse(tweet.createdAt) : NaN
  return {
    id: tweet.id,
    handle: reporter.handle,
    name: reporter.name,
    text,
    publishedAt: Number.isFinite(parsed) ? new Date(parsed).toISOString() : null,
  }
}

export function wireNote(wire: Pick<FactWire, "connections" | "posts" | "streams">): string {
  const x =
    wire.connections.x === "connected" && wire.posts.length > 0
      ? "These are the correspondents' own posts. A post is their report, not a club announcement."
      : wire.connections.x === "connected"
        ? "X answered. This read had no original post from the file. Reposts and replies are left out."
        : wire.connections.x === "failed"
          ? "X did not return the fact file. Try again in a minute."
          : "The instant wire is not connected. The server needs an X token before these posts can be stored."
  const redis =
    wire.connections.redis === "connected"
      ? "Redis is holding this snapshot for the desk. Correspondents do not post to Redis."
      : "Redis is not connected. Correspondents do not post to Redis. This server keeps the latest fetch in memory until it restarts."
  const twitch =
    wire.connections.twitch === "no_channel"
      ? "No fact-file correspondent has a Twitch channel, so there is no live stream to show."
      : wire.connections.twitch === "not_connected"
        ? "Twitch is not connected. A channel on the file would be checked once the Twitch client is set."
        : wire.connections.twitch === "failed"
          ? "Twitch did not answer. Nothing live is shown."
          : wire.streams.length > 0
            ? "A correspondent on the file is live on Twitch."
            : "Twitch is connected. Nobody on the file is live."
  return `${x} ${redis} ${twitch}`
}

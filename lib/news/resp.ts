/** Redis RESP encode and decode for the few commands the fact wire uses. */

export function encodeCommand(args: readonly string[]): Buffer {
  const chunks: Buffer[] = [Buffer.from(`*${args.length}\r\n`)]
  for (const arg of args) {
    const body = Buffer.from(arg, "utf8")
    chunks.push(Buffer.from(`$${body.length}\r\n`), body, Buffer.from("\r\n"))
  }
  return Buffer.concat(chunks)
}

export type RespReply =
  | { ok: true; value: string | null; rest: Buffer }
  | { ok: false; rest: Buffer }
  | "incomplete"

/** Read one reply. Bulk strings keep embedded newlines. Error replies stay unlogged by the caller. */
export function decodeReply(buf: Buffer): RespReply {
  if (buf.length < 3) return "incomplete"
  const type = String.fromCharCode(buf[0])
  const lineEnd = buf.indexOf("\r\n")
  if (lineEnd < 0) return "incomplete"
  if (type === "+" || type === ":" || type === "-") {
    const line = buf.subarray(1, lineEnd).toString("utf8")
    const rest = buf.subarray(lineEnd + 2)
    if (type === "-") return { ok: false, rest }
    return { ok: true, value: line, rest }
  }
  if (type === "$") {
    const len = Number(buf.subarray(1, lineEnd).toString("utf8"))
    if (!Number.isInteger(len)) return { ok: false, rest: buf.subarray(lineEnd + 2) }
    if (len === -1) return { ok: true, value: null, rest: buf.subarray(lineEnd + 2) }
    const start = lineEnd + 2
    if (buf.length < start + len + 2) return "incomplete"
    return {
      ok: true,
      value: buf.subarray(start, start + len).toString("utf8"),
      rest: buf.subarray(start + len + 2),
    }
  }
  return { ok: false, rest: buf.subarray(lineEnd + 2) }
}

export type RedisTarget = {
  host: string
  port: number
  tls: boolean
  username: string | null
  password: string | null
  db: string
}

export function parseRedisUrl(raw: string | undefined | null): RedisTarget | null {
  const text = raw?.trim()
  if (!text) return null
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== "redis:" && url.protocol !== "rediss:") return null
  if (!url.hostname) return null
  const port = url.port ? Number(url.port) : url.protocol === "rediss:" ? 6380 : 6379
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  const db = url.pathname.replace(/^\//, "") || "0"
  if (!/^\d+$/.test(db)) return null
  return {
    host: url.hostname,
    port,
    tls: url.protocol === "rediss:",
    username: url.username ? decodeURIComponent(url.username) : null,
    password: url.password ? decodeURIComponent(url.password) : null,
    db,
  }
}

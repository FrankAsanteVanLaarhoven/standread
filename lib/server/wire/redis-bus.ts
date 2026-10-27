import "server-only"

import net from "node:net"
import tls from "node:tls"

import { decodeReply, encodeCommand, parseRedisUrl } from "@/lib/news/resp"

const KEY = "standread:fact-wire"
const CHANNEL = "standread:fact-wire"

export function factWireKey(): string {
  return KEY
}

/** One short Redis round trip. A failure is a missed cache, not a thrown desk. */
export async function redisCommands(url: string, commands: string[][]): Promise<Array<string | null> | null> {
  const target = parseRedisUrl(url)
  if (!target || commands.length === 0) return null
  const queue: string[][] = []
  if (target.password) {
    queue.push(target.username ? ["AUTH", target.username, target.password] : ["AUTH", target.password])
  }
  if (target.db !== "0") queue.push(["SELECT", target.db])
  queue.push(...commands)

  return new Promise((resolve) => {
    const socket: net.Socket = target.tls
      ? tls.connect({ host: target.host, port: target.port, servername: target.host })
      : net.connect({ host: target.host, port: target.port })
    const chunks: Buffer[] = []
    let settled = false
    const finish = (value: Array<string | null> | null) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), 500)
    socket.setTimeout(500, () => finish(null))
    socket.on("error", () => finish(null))
    socket.on("data", (chunk: Buffer) => {
      chunks.push(chunk)
      let buf = Buffer.concat(chunks)
      if (buf.length > 262144) {
        finish(null)
        return
      }
      const values: Array<string | null> = []
      for (let i = 0; i < queue.length; i++) {
        const reply = decodeReply(buf)
        if (reply === "incomplete") return
        if (!reply.ok) {
          clearTimeout(timer)
          finish(null)
          return
        }
        values.push(reply.value)
        buf = Buffer.from(reply.rest)
      }
      chunks.length = 0
      chunks.push(buf)
      clearTimeout(timer)
      finish(values.slice(values.length - commands.length))
    })
    socket.once(target.tls ? "secureConnect" : "connect", () => {
      socket.write(Buffer.concat(queue.map((command) => encodeCommand(command))))
    })
  })
}

export async function readFactSnapshot(url: string): Promise<string | null> {
  const values = await redisCommands(url, [["GET", KEY]])
  return values?.[0] ?? null
}

export async function writeFactSnapshot(url: string, json: string, ttlSeconds: number): Promise<boolean> {
  const values = await redisCommands(url, [
    ["SET", KEY, json, "EX", String(ttlSeconds)],
    ["PUBLISH", CHANNEL, JSON.stringify({ at: new Date().toISOString(), bytes: Buffer.byteLength(json) })],
  ])
  return values?.[0] === "OK"
}

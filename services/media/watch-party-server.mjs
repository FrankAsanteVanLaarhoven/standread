import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { createWsParser, encodeWsFrame } from '../sim-host/server.mjs'

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const BANNED_TERMS = ['scam-link', 'phishing-url']

/**
 * Standread Live Watch-Party WebSocket Server (local dev/CI sync engine).
 * Provides monotonic roomClockMs sync, moderated rate-limited chat, polls, and instant rights kill-switch.
 */
export function startWatchPartyServer(options = {}) {
  const port = options.port ?? 8788
  const host = options.host ?? '127.0.0.1'
  const roomId = options.roomId ?? 'room-tactical-1'
  const sockets = new Set()
  const rateState = new WeakMap()
  let mediaTimeMs = 0
  let eventSeq = 0
  let killed = false
  const polls = new Map([['poll-1', { question: 'Which tactical shift unlocks the half-space?', options: { a: 'Invert fullback', b: 'Overload wing', c: 'High press' }, votes: { a: 0, b: 0, c: 0 } }]])

  const broadcast = (msg) => {
    const frame = encodeWsFrame(JSON.stringify(msg))
    for (const s of sockets) if (!s.destroyed) s.write(frame)
  }

  const killStream = (reason = 'RIGHTS_REVOKED') => {
    killed = true
    broadcast({ type: 'rights_revoked', roomId, reason, serverTimeMs: Date.now() })
    for (const s of sockets) s.end()
    sockets.clear()
  }

  const server = createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true, roomId, killed, participants: sockets.size, eventSeq }))
      return
    }
    res.writeHead(404)
    res.end('Not Found')
  })

  server.on('upgrade', (req, socket) => {
    if (killed) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n')
      socket.destroy()
      return
    }
    const key = req.headers['sec-websocket-key']
    if (!key || !req.url?.startsWith('/watch-party')) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n')
      socket.destroy()
      return
    }
    const accept = createHash('sha1').update(`${key}${WS_GUID}`).digest('base64')
    socket.write([
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '\r\n',
    ].join('\r\n'))
    sockets.add(socket)
    rateState.set(socket, { lastMs: 0 })

    socket.write(encodeWsFrame(JSON.stringify({
      type: 'clock_sync',
      roomId,
      roomClockMs: Date.now(),
      mediaTimeMs,
      eventSeq,
    })))

    const parser = createWsParser((raw) => {
      let msg
      try { msg = JSON.parse(raw) } catch { return }
      if (msg.type === 'sync_ping') {
        socket.write(encodeWsFrame(JSON.stringify({
          type: 'clock_sync',
          roomId,
          roomClockMs: Date.now(),
          mediaTimeMs,
          eventSeq,
          echoSeq: msg.echoSeq ?? 0,
        })))
        return
      }
      if (msg.type === 'chat') {
        const now = Date.now()
        const prev = rateState.get(socket)
        if (now - prev.lastMs < 150) {
          socket.write(encodeWsFrame(JSON.stringify({ type: 'moderation', code: 'RATE_LIMITED' })))
          return
        }
        prev.lastMs = now
        const text = String(msg.text ?? '').slice(0, 280)
        if (BANNED_TERMS.some((t) => text.toLowerCase().includes(t))) {
          socket.write(encodeWsFrame(JSON.stringify({ type: 'moderation', code: 'BLOCKED_CONTENT' })))
          return
        }
        eventSeq += 1
        broadcast({ type: 'chat_message', roomId, eventSeq, author: String(msg.author ?? 'fan').slice(0, 32), text, serverTimeMs: now })
        return
      }
      if (msg.type === 'poll_vote' && polls.has(msg.pollId)) {
        const poll = polls.get(msg.pollId)
        if (msg.option in poll.votes) {
          poll.votes[msg.option] += 1
          eventSeq += 1
          broadcast({ type: 'poll_update', roomId, eventSeq, pollId: msg.pollId, votes: poll.votes })
        }
      }
    }, () => { sockets.delete(socket); socket.end() })

    socket.on('data', parser)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => sockets.delete(socket))
  })

  const timer = setInterval(() => {
    if (sockets.size === 0 || killed) return
    mediaTimeMs += 250
    broadcast({ type: 'clock_sync', roomId, roomClockMs: Date.now(), mediaTimeMs, eventSeq })
  }, 250)
  timer.unref?.()

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      const addr = server.address()
      resolve({
        url: `ws://${host}:${addr.port}/watch-party`,
        killStream,
        close: () => new Promise((done) => {
          clearInterval(timer)
          for (const s of sockets) s.destroy()
          sockets.clear()
          server.close(() => done())
        }),
      })
    })
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 8788)
  const host = process.env.HOST ?? '127.0.0.1'
  const roomId = process.env.ROOM_ID ?? 'room-tactical-1'
  startWatchPartyServer({ port, host, roomId }).then((srv) => {
    console.log(`Standread WatchPartyServer listening on ${srv.url} (room=${roomId})`)
    const shutdown = async () => {
      await srv.close()
      process.exit(0)
    }
    process.on('SIGINT', shutdown)
    process.on('SIGTERM', shutdown)
  }).catch((err) => {
    console.error('WatchPartyServer failed to start:', err)
    process.exit(1)
  })
}


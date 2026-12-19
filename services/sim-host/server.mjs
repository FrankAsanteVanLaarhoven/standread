import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import {
  M13_RULES,
  M21_RULES,
  NEUTRAL_INPUT,
  SIMULATION_RULES,
  STATE_PRECISION,
  TICK_HZ,
  TICK_SECONDS,
  createSimulation,
  normalizeInput,
  replaySimulation,
  stateHash,
  stepSimulation,
} from '../../lib/league/simulation.ts'
import { createTeamSetup } from '../../lib/league/team-contract.ts'
import { TRAINING_SETUP } from '../../lib/league/play-session.ts'

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const SUPPORTED_RULES = new Set([SIMULATION_RULES, M13_RULES, M21_RULES])

export function buildStateSnapshot(sessionId, state) {
  const roles = state.team?.roles ?? {}
  return {
    type: 'state_snapshot',
    proto: 'standread.simproto/1',
    rulesVersion: state.rulesVersion,
    sessionId,
    tick: state.tick,
    authorityHash: stateHash(state),
    provenance: state.provenance,
    paused: state.paused,
    holder: state.holder ? { side: state.holder.side, id: state.holder.id } : null,
    ball: { x: state.ball.x, y: state.ball.y, z: state.ball.z },
    players: state.setup.players.map((player) => ({
      id: player.id,
      side: player.side,
      ...(roles[player.id] ? { role: roles[player.id] } : {}),
      x: state.bodies[player.id].x,
      z: state.bodies[player.id].z,
      vx: state.bodies[player.id].vx,
      vz: state.bodies[player.id].vz,
      yaw: state.bodies[player.id].yaw,
    })),
    events: state.events.map((ev) => ({
      tick: ev.tick,
      kind: ev.kind,
      playerId: ev.playerId,
      ...(ev.targetId !== undefined ? { targetId: ev.targetId } : {}),
    })),
  }
}

export function encodeWsFrame(text) {
  const payload = Buffer.from(text, 'utf8')
  const len = payload.length
  let header
  if (len < 126) {
    header = Buffer.alloc(2)
    header[0] = 0x81 // FIN + text frame
    header[1] = len
  } else if (len < 65536) {
    header = Buffer.alloc(4)
    header[0] = 0x81
    header[1] = 126
    header.writeUInt16BE(len, 2)
  } else {
    header = Buffer.alloc(10)
    header[0] = 0x81
    header[1] = 127
    header.writeBigUInt64BE(BigInt(len), 2)
  }
  return Buffer.concat([header, payload])
}

export function createWsParser(onMessage, onClose) {
  let buf = Buffer.alloc(0)
  return (chunk) => {
    buf = Buffer.concat([buf, chunk])
    while (buf.length >= 2) {
      const opcode = buf[0] & 0x0f
      const masked = (buf[1] & 0x80) !== 0
      let payloadLen = buf[1] & 0x7f
      let offset = 2
      if (payloadLen === 126) {
        if (buf.length < 4) return
        payloadLen = buf.readUInt16BE(2)
        offset = 4
      } else if (payloadLen === 127) {
        if (buf.length < 10) return
        payloadLen = Number(buf.readBigUInt64BE(2))
        offset = 10
      }
      const maskOffset = offset
      if (masked) offset += 4
      if (buf.length < offset + payloadLen) return
      const payload = Buffer.alloc(payloadLen)
      if (masked) {
        const mask = buf.subarray(maskOffset, maskOffset + 4)
        for (let i = 0; i < payloadLen; i += 1) {
          payload[i] = buf[offset + i] ^ mask[i % 4]
        }
      } else {
        buf.copy(payload, 0, offset, offset + payloadLen)
      }
      buf = buf.subarray(offset + payloadLen)
      if (opcode === 0x08) {
        onClose()
        return
      }
      if (opcode === 0x01) onMessage(payload.toString('utf8'))
    }
  }
}

export function startSimHost(options = {}) {
  const port = options.port ?? Number(process.env.SIM_HOST_PORT ?? 8787)
  const host = options.host ?? '127.0.0.1'
  const rulesVersion = options.rulesVersion ?? M13_RULES
  const seed = options.seed ?? 334461
  const enableLiveTick = options.enableLiveTick ?? true

  if (!SUPPORTED_RULES.has(rulesVersion)) {
    throw new Error(`Unsupported rulesVersion: ${rulesVersion}`)
  }

  const sockets = new Set()
  const sessionId = options.sessionId ?? randomUUID()
  const makeSetup = (rv) => (rv === M21_RULES ? createTeamSetup('human') : TRAINING_SETUP)
  let state = createSimulation(makeSetup(rulesVersion), seed, rulesVersion)
  let latestInput = { ...NEUTRAL_INPUT }
  let telemetryCount = 0

  const broadcast = (obj) => {
    const frame = encodeWsFrame(JSON.stringify(obj))
    for (const sock of sockets) {
      if (!sock.destroyed) sock.write(frame)
    }
  }

  const send = (sock, obj) => {
    if (!sock.destroyed) sock.write(encodeWsFrame(JSON.stringify(obj)))
  }

  const handleMessage = (sock, raw) => {
    let msg
    try {
      msg = JSON.parse(raw)
    } catch {
      send(sock, { type: 'error', proto: 'standread.simproto/1', code: 'BAD_JSON', message: 'Invalid JSON frame' })
      return
    }
    if (!msg || typeof msg !== 'object' || msg.proto !== 'standread.simproto/1') {
      send(sock, { type: 'error', proto: 'standread.simproto/1', code: 'BAD_PROTO', message: 'Expected standread.simproto/1' })
      return
    }
    if (msg.type === 'input_command') {
      try {
        const rawInput = msg.input
        if (!rawInput || typeof rawInput !== 'object') throw new Error('Missing input payload')
        if (!Number.isFinite(rawInput.x) || !Number.isFinite(rawInput.z)) throw new Error('Input axes must be finite')
        if (Math.hypot(rawInput.x, rawInput.z) > 1 + 1 / STATE_PRECISION) {
          throw new Error('Input vector exceeds unit idempotency band')
        }
        const candidate = normalizeInput(rawInput)
        if (candidate.passTargetId !== null && !state.setup.players.some((p) => p.id === candidate.passTargetId)) {
          throw new Error(`Unknown passTargetId for rules ${state.rulesVersion}: ${candidate.passTargetId}`)
        }
        latestInput = candidate
        if (msg.stepNow === true) {
          state = stepSimulation(state, latestInput)
          send(sock, buildStateSnapshot(sessionId, state))
        }
      } catch (err) {
        send(sock, { type: 'error', proto: 'standread.simproto/1', code: 'BAD_INPUT', message: String(err.message ?? err) })
      }
      return
    }
    if (msg.type === 'replay_load') {
      try {
        const replay = msg.replay
        if (!replay || !SUPPORTED_RULES.has(replay.rulesVersion)) {
          throw new Error(`Unsupported replay rulesVersion: ${replay?.rulesVersion}`)
        }
        // Authoritatively validate replay before streaming any frame.
        replaySimulation(replay)
        let cursor = createSimulation(replay.initialState.setup, replay.seed, replay.rulesVersion)
        const frames = [buildStateSnapshot(sessionId, cursor)]
        for (const inp of replay.inputs) {
          cursor = stepSimulation(cursor, normalizeInput(inp))
          frames.push(buildStateSnapshot(sessionId, cursor))
        }
        state = cursor
        for (const frame of frames) send(sock, frame)
        send(sock, {
          type: 'replay_complete',
          proto: 'standread.simproto/1',
          sessionId,
          ticks: replay.inputs.length,
          finalStateHash: stateHash(cursor),
        })
      } catch (err) {
        send(sock, { type: 'error', proto: 'standread.simproto/1', code: 'BAD_REPLAY', message: String(err.message ?? err) })
      }
      return
    }
    if (msg.type === 'telemetry_sample') {
      telemetryCount += 1
      return
    }
    if (msg.type === 'session_mode') {
      const targetRules = msg.rulesVersion
      if (typeof targetRules !== 'string' || !SUPPORTED_RULES.has(targetRules)) {
        send(sock, {
          type: 'error',
          proto: 'standread.simproto/1',
          code: 'BAD_RULES_VERSION',
          message: `Unsupported rulesVersion: ${String(targetRules)}`,
        })
        return
      }
      state = createSimulation(makeSetup(targetRules), seed, targetRules)
      latestInput = { ...NEUTRAL_INPUT }
      broadcast(buildStateSnapshot(sessionId, state))
      return
    }
    if (msg.type === 'ping') {
      send(sock, { type: 'pong', proto: 'standread.simproto/1', t: msg.t ?? Date.now(), tick: state.tick })
      return
    }
    send(sock, { type: 'error', proto: 'standread.simproto/1', code: 'UNKNOWN_TYPE', message: `Unsupported message type: ${msg.type}` })
  }

  const server = createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({
        ok: true,
        proto: 'standread.simproto/1',
        rulesVersion: state.rulesVersion,
        supportedRules: [...SUPPORTED_RULES],
        tickHz: TICK_HZ,
        tick: state.tick,
        authorityHash: stateHash(state),
        clients: sockets.size,
        telemetryCount,
      }))
      return
    }
    res.writeHead(404)
    res.end('Not Found')
  })

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key']
    if (!key || (req.url && !req.url.startsWith('/sim'))) {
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
    send(socket, buildStateSnapshot(sessionId, state))
    const parser = createWsParser(
      (text) => handleMessage(socket, text),
      () => { sockets.delete(socket); socket.end() },
    )
    socket.on('data', parser)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => sockets.delete(socket))
  })

  let interval = null
  if (enableLiveTick) {
    interval = setInterval(() => {
      if (sockets.size === 0) return
      try {
        state = stepSimulation(state, latestInput)
        broadcast(buildStateSnapshot(sessionId, state))
      } catch {
        latestInput = { ...NEUTRAL_INPUT }
      }
    }, Math.round(TICK_SECONDS * 1000))
    interval.unref?.()
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      const addr = server.address()
      resolve({
        url: `ws://${host}:${addr.port}/sim`,
        healthUrl: `http://${host}:${addr.port}/health`,
        port: addr.port,
        close: () => new Promise((done) => {
          if (interval) clearInterval(interval)
          for (const sock of sockets) sock.destroy()
          sockets.clear()
          server.close(() => done())
        }),
      })
    })
  })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rv = process.env.SIM_RULES_VERSION ?? M13_RULES
  const srv = await startSimHost({ rulesVersion: rv })
  console.log(`STANDREAD SimHost listening at ${srv.url} (rules=${rv}, ${TICK_HZ}Hz)`)
  process.on('SIGINT', async () => { await srv.close(); process.exit(0) })
  process.on('SIGTERM', async () => { await srv.close(); process.exit(0) })
}


import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  M13_RULES,
  M21_RULES,
  NEUTRAL_INPUT,
  createSimulation,
  normalizeInput,
  recordReplay,
  stateHash,
  stepSimulation,
} from '../../lib/league/simulation.ts'
import { TRAINING_SETUP } from '../../lib/league/play-session.ts'
import { createTeamSetup } from '../../lib/league/team-contract.ts'
import { startSimHost } from './server.mjs'

async function connectWs(url) {
  const ws = new WebSocket(url)
  const queue = []
  let waiter = null
  ws.addEventListener('message', (ev) => {
    const data = JSON.parse(String(ev.data))
    if (waiter) {
      const fn = waiter
      waiter = null
      fn(data)
    } else {
      queue.push(data)
    }
  })
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  return {
    send: (obj) => ws.send(JSON.stringify(obj)),
    next: () => (queue.length ? Promise.resolve(queue.shift()) : new Promise((r) => { waiter = r })),
    close: () => new Promise((r) => { ws.addEventListener('close', r, { once: true }); ws.close() }),
  }
}

function expectedTickHashes(replay) {
  let s = createSimulation(replay.initialState.setup, replay.seed, replay.rulesVersion)
  const hashes = [stateHash(s)]
  for (const inp of replay.inputs) {
    s = stepSimulation(s, normalizeInput(inp))
    hashes.push(stateHash(s))
  }
  return hashes
}

async function assertReplayPerTickParity(client, replay, expectedPlayers) {
  const expected = expectedTickHashes(replay)
  client.send({ type: 'replay_load', proto: 'standread.simproto/1', replay })
  let received = 0
  let complete = null
  while (!complete) {
    const msg = await client.next()
    if (msg.type === 'state_snapshot') {
      assert.equal(msg.tick, received, `Tick mismatch at ${received}`)
      assert.equal(msg.authorityHash, expected[received], `FNV-1a hash mismatch at tick ${received} for ${replay.rulesVersion}`)
      assert.equal(msg.players.length, expectedPlayers)
      received += 1
    }
    if (msg.type === 'replay_complete') complete = msg
  }
  assert.equal(received, expected.length)
  assert.equal(complete.finalStateHash, expected[expected.length - 1])
}

test('SimHost streams V1 (m11-v1-replay.json), V2, and V3 with exact per-tick FNV-1a parity over real WebSocket', async () => {
  const srv = await startSimHost({ port: 0, enableLiveTick: false })
  const client = await connectWs(srv.url)
  try {
    const init = await client.next()
    assert.equal(init.type, 'state_snapshot')
    assert.match(init.authorityHash, /^[0-9a-f]{8}$/)

    // 1. V1 frozen 600-tick replay — EVERY tick verified (601 frames)
    const v1Fixture = JSON.parse(await readFile(new URL('../../lib/league/fixtures/m11-v1-replay.json', import.meta.url), 'utf8'))
    const v1 = v1Fixture.replay ?? v1Fixture
    await assertReplayPerTickParity(client, v1, v1.initialState.setup.players.length)

    // 2. V2 (M1.3 5-player) 600-tick replay — EVERY tick verified (601 frames)
    const v2Inputs = Array.from({ length: 600 }, (_, i) => ({
      ...NEUTRAL_INPUT,
      z: i < 180 ? -1 : 0,
      sprint: i < 120,
      passTargetId: i === 200 ? 'wing' : null,
    }))
    const v2 = recordReplay(TRAINING_SETUP, 334461, v2Inputs, M13_RULES)
    await assertReplayPerTickParity(client, v2, 5)

    // 3. V3 (M2.1 22-player) 120-tick replay — EVERY tick verified (121 frames)
    const v3Inputs = Array.from({ length: 120 }, () => ({ ...NEUTRAL_INPUT, z: -0.5 }))
    const v3 = recordReplay(createTeamSetup('human'), 4242, v3Inputs, M21_RULES)
    await assertReplayPerTickParity(client, v3, 22)

    // Negative controls
    client.send({ type: 'input_command', proto: 'standread.simproto/1', clientSeq: 1, input: { ...NEUTRAL_INPUT, x: 1, z: 1 } })
    const badVec = await client.next()
    assert.equal(badVec.type, 'error')
    assert.equal(badVec.code, 'BAD_INPUT')

    client.send({ type: 'input_command', proto: 'standread.simproto/99', clientSeq: 2, input: NEUTRAL_INPUT })
    const badProto = await client.next()
    assert.equal(badProto.type, 'error')
    assert.equal(badProto.code, 'BAD_PROTO')

    client.send({ type: 'replay_load', proto: 'standread.simproto/1', replay: { ...v1, rulesVersion: 'standread-bad-v9' } })
    const badReplay = await client.next()
    assert.equal(badReplay.type, 'error')
    assert.equal(badReplay.code, 'BAD_REPLAY')

    // Runtime session_mode switching (V3 22-player + negative control)
    client.send({ type: 'session_mode', proto: 'standread.simproto/1', rulesVersion: M21_RULES })
    const switched = await client.next()
    assert.equal(switched.type, 'state_snapshot')
    assert.equal(switched.rulesVersion, M21_RULES)
    assert.equal(switched.players.length, 22)
    assert.equal(switched.tick, 0)

    client.send({ type: 'session_mode', proto: 'standread.simproto/1', rulesVersion: 'standread-bad-v9' })
    const badMode = await client.next()
    assert.equal(badMode.type, 'error')
    assert.equal(badMode.code, 'BAD_RULES_VERSION')

    // Health endpoint check
    const health = await fetch(srv.healthUrl).then((r) => r.json())
    assert.equal(health.ok, true)
    assert.equal(health.proto, 'standread.simproto/1')
  } finally {
    await client.close()
    await srv.close()
  }
})

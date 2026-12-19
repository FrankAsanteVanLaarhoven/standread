import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = path.dirname(fileURLToPath(import.meta.url))
const schema = JSON.parse(await readFile(path.join(dir, 'simproto-v1.schema.json'), 'utf8'))
const openapi = await readFile(path.join(dir, 'openapi-v1.yaml'), 'utf8')
const asyncapi = await readFile(path.join(dir, 'asyncapi-v1.yaml'), 'utf8')

const RULES = new Set(schema.$defs.rulesVersion.enum)
const HASH_RE = new RegExp(schema.$defs.fnv1aHash.pattern)
const STATE_PRECISION = 1e9

export function validateSimMessage(msg) {
  if (!msg || typeof msg !== 'object') throw new Error('Message must be an object')
  if (msg.proto !== 'standread.simproto/1') throw new Error(`Unsupported proto: ${msg.proto}`)
  if (msg.type === 'state_snapshot') {
    if (!RULES.has(msg.rulesVersion)) throw new Error(`Unknown rulesVersion: ${msg.rulesVersion}`)
    if (!HASH_RE.test(msg.authorityHash)) throw new Error(`Invalid FNV-1a authorityHash: ${msg.authorityHash}`)
    if (msg.provenance !== 'synthetic-simulation') throw new Error('Invalid provenance')
    if (!Number.isInteger(msg.tick) || msg.tick < 0) throw new Error('Invalid tick')
    if (!msg.ball || !Number.isFinite(msg.ball.x) || !Number.isFinite(msg.ball.y) || !Number.isFinite(msg.ball.z)) {
      throw new Error('Ball coordinates must be finite')
    }
    if (!Array.isArray(msg.players) || msg.players.length < 1 || msg.players.length > 22) {
      throw new Error('Players array must contain 1..22 actors')
    }
    return true
  }
  if (msg.type === 'input_command') {
    if (!Number.isInteger(msg.clientSeq) || msg.clientSeq < 0) throw new Error('Invalid clientSeq')
    const i = msg.input
    if (!i || !Number.isFinite(i.x) || !Number.isFinite(i.z)) throw new Error('Input axes must be finite')
    if (Math.hypot(i.x, i.z) > 1 + 1 / STATE_PRECISION) throw new Error('Input vector exceeds unit idempotency band')
    return true
  }
  if (msg.type === 'replay_load') {
    if (!msg.replay || !RULES.has(msg.replay.rulesVersion)) throw new Error('Invalid replay rulesVersion')
    if (!HASH_RE.test(msg.replay.initialStateHash) || !HASH_RE.test(msg.replay.finalStateHash) || !HASH_RE.test(msg.replay.trajectoryHash)) {
      throw new Error('Invalid replay FNV-1a hashes')
    }
    return true
  }
  if (msg.type === 'session_mode') {
    if (!RULES.has(msg.rulesVersion)) throw new Error(`Unknown session_mode rulesVersion: ${msg.rulesVersion}`)
    return true
  }
  if (msg.type === 'telemetry_sample' || msg.type === 'error') return true
  throw new Error(`Unknown message type: ${msg.type}`)
}

// Positive checks
assert.ok(validateSimMessage({
  type: 'state_snapshot',
  proto: 'standread.simproto/1',
  rulesVersion: 'standread-football-m1.3-v2',
  sessionId: 'sess-1',
  tick: 0,
  authorityHash: '90be01ac',
  provenance: 'synthetic-simulation',
  ball: { x: 0, y: 0.11, z: 0 },
  players: [{ id: 'captain', side: 'home', x: 0, z: 0, vx: 0, vz: 0, yaw: 0 }],
}))
assert.ok(validateSimMessage({
  type: 'input_command',
  proto: 'standread.simproto/1',
  clientSeq: 1,
  input: { x: 0.6, z: -0.8, sprint: true, shoot: false, passTargetId: null, selectId: null, pause: false, reset: false },
}))

assert.ok(validateSimMessage({
  type: 'session_mode',
  proto: 'standread.simproto/1',
  rulesVersion: 'standread-football-m2.1-v3',
}))

// Negative controls
assert.throws(() => validateSimMessage({
  type: 'session_mode',
  proto: 'standread.simproto/1',
  rulesVersion: 'standread-invalid-v99',
}), /Unknown session_mode rulesVersion/)
assert.throws(() => validateSimMessage({
  type: 'state_snapshot', proto: 'standread.simproto/1', rulesVersion: 'standread-football-m1.3-v2',
  sessionId: 's', tick: 0, authorityHash: 'not-a-sha256-hash', provenance: 'synthetic-simulation',
  ball: { x: 0, y: 0.11, z: 0 }, players: [{ id: 'p', side: 'home', x: 0, z: 0, vx: 0, vz: 0, yaw: 0 }],
}), /Invalid FNV-1a/)
assert.throws(() => validateSimMessage({
  type: 'state_snapshot', proto: 'standread.simproto/1', rulesVersion: 'standread-unknown-v9',
  sessionId: 's', tick: 0, authorityHash: '90be01ac', provenance: 'synthetic-simulation',
  ball: { x: 0, y: 0.11, z: 0 }, players: [{ id: 'p', side: 'home', x: 0, z: 0, vx: 0, vz: 0, yaw: 0 }],
}), /Unknown rulesVersion/)
assert.throws(() => validateSimMessage({
  type: 'input_command', proto: 'standread.simproto/1', clientSeq: 2,
  input: { x: Number.NaN, z: 0, sprint: false, shoot: false, passTargetId: null, selectId: null, pause: false, reset: false },
}), /finite/)
assert.throws(() => validateSimMessage({
  type: 'input_command', proto: 'standread.simproto/1', clientSeq: 3,
  input: { x: 1, z: 1, sprint: false, shoot: false, passTargetId: null, selectId: null, pause: false, reset: false },
}), /unit idempotency band/)

// OpenAPI & AsyncAPI completeness checks covering all 13 mobile screens + all Standread Next v1 APIs
const requiredPaths = [
  '/api/v1/home', '/api/fixtures', '/api/match/{id}', '/api/v1/forecasts',
  '/api/entity/{kind}/{id}', '/api/v1/media/streams', '/api/v1/rooms',
  '/api/v1/sim/session', '/api/v1/competitions', '/api/v1/notifications',
  '/api/auth/{all}', '/api/v1/entitlements', '/api/status',
  '/api/v1/scouting/shortlist', '/api/v1/scouting/trailers', '/api/v1/scouting/evaluate',
  '/api/v1/tacticalmind/optimize', '/api/v1/tacticalmind/scenario',
  '/api/v1/tacticalmind/solve', '/api/v1/tacticalmind/matchups', '/api/v1/tacticalmind/scenarios',
  '/api/v1/intelligence/forecast', '/api/v1/intelligence/hypothesis',
  '/api/v1/coach/briefing',
  '/api/v1/academy/development',
  '/api/v1/studio/compose', '/api/v1/studio/replay',
  '/api/v1/director/model', '/api/v1/director/decisions',
  '/api/v1/motionfield/evaluate',
  '/api/v1/players/dossier',
  '/api/v1/enterprise/audit',
  '/api/v1/vision/search',
  '/api/v1/medical/restricted',
]
for (const p of requiredPaths) assert.ok(openapi.includes(p), `Missing OpenAPI path: ${p}`)
assert.ok(asyncapi.includes('simStream') && asyncapi.includes('watchPartyRoom'), 'Missing AsyncAPI channels')

console.log('PASS: packages/contracts validated (SimProto v1 positive + 4 negative controls, OpenAPI 13-screen paths, AsyncAPI channels)')


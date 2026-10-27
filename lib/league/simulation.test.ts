import assert from 'node:assert/strict'
import { test } from 'node:test'
import { advanceSquad, stepSquad } from './drive.ts'
import { bodyForward, recallBody, rememberBody, stepBody } from './motor.ts'
import { BALL, HALF_LENGTH, HALF_WIDTH } from './laws.ts'
import { passFlight } from './pass.ts'
import { touchFlight } from './touch.ts'
import { fromStadiumWorld, toStadiumWorld } from './simulation-space.ts'
import { leagueSnapshot, stadiumSnapshot } from './simulation-view.ts'
import {
  advanceClock, createClock, createSimulation, NEUTRAL_INPUT, normalizeInput,
  recordReplay, replaySimulation, SIMULATION_RULES, stateHash, stepSimulation, TICK_SECONDS,
  type SimulationInput, type SimulationSetup, type SimulationState,
} from './simulation.ts'

const SEED = 0x51a7d
export const setup: SimulationSetup = {
  players: [
    { id: 'm1-home', side: 'home', body: { x: 0, z: 0, vx: 0, vz: 0, yaw: 0 } },
    { id: 'm1-target', side: 'home', body: { x: 8, z: -4, vx: 0, vz: 0, yaw: 0 } },
  ],
  controlledId: 'm1-home', holder: { id: 'm1-home', side: 'home' }, ball: { x: 0, y: BALL.radius, z: 0 },
}
function start(): SimulationState { return createSimulation(setup, SEED) }
function input(over: Partial<SimulationInput> = {}): SimulationInput { return normalizeInput(over) }
function inputs(count: number): SimulationInput[] {
  return Array.from({ length: count }, (_, tick) => input({
    x: tick < 50 ? 0.6 : 0, z: tick < 50 ? -0.8 : 0, sprint: tick < 30,
    passTargetId: tick === 70 ? 'm1-target' : null, shoot: tick === 160,
    pause: tick === 180 || tick === 220, reset: tick === 280,
  }))
}
function freezeDeep<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.freeze(value)
    for (const child of Object.values(value)) freezeDeep(child)
  }
  return value
}

test('pure step preserves its arguments, uses existing movement, and avoids the global body cache', () => {
  const sentinel = { x: 9, z: 9, vx: 0, vz: 0, yaw: 0 }
  rememberBody('m1-home', sentinel)
  const initial = freezeDeep(start())
  const command = freezeDeep(input({ z: -1, sprint: true }))
  const hash = stateHash(initial)
  const next = stepSimulation(initial, command)
  assert.equal(stateHash(initial), hash)
  const legacy = stepBody(initial.bodies['m1-home'], 0, -1, true, TICK_SECONDS)
  for (const key of ['x', 'z', 'vx', 'vz', 'yaw'] as const) {
    assert.ok(Math.abs(next.bodies['m1-home'][key] - legacy[key]) <= 0.5e-9)
  }
  assert.strictEqual(recallBody('m1-home'), sentinel)
  assert.equal(next.playTicks, 1)
  assert.equal(next.ball.z, next.bodies['m1-home'].z)
  assert.equal(next.provenance, 'synthetic-simulation')
})

test('pure squad transition and legacy adapter produce identical bodies, actions and commits', () => {
  let bodies = start().bodies
  let action = start().action
  let movedId: string | null = null
  for (let tick = 0; tick < 180; tick += 1) {
    const anchors = Object.entries(bodies).map(([id, body]) => ({ id, x: body.x, z: body.z }))
    const wish = { id: tick < 100 ? 'm1-home' : 'm1-target', x: tick < 60 ? 1 : 0, z: -0.5, sprint: tick < 90 }
    const pure = stepSquad(anchors, freezeDeep(structuredClone(bodies)), wish, action, TICK_SECONDS, movedId)
    const legacy = structuredClone(bodies)
    const result = advanceSquad(anchors, legacy, wish, action, TICK_SECONDS, movedId)
    assert.deepEqual(legacy, pure.bodies)
    assert.deepEqual(result, { act: pure.act, movedId: pure.movedId, commit: pure.commit })
    bodies = pure.bodies; action = pure.act; movedId = pure.movedId
  }
})

test('30, 60, 144 Hz, jitter and a delayed render reproduce every state tick and event', () => {
  const commands = inputs(600)
  let reference = start()
  const hashes: string[] = []
  const events = []
  for (const command of commands) {
    reference = stepSimulation(reference, command)
    hashes.push(stateHash(reference)); events.push(...reference.events)
  }
  const jitter = Array.from({ length: 100 }, () => [0.003, 0.027, 0.07]).flat()
  for (const schedule of [
    Array(300).fill(1 / 30), Array(600).fill(1 / 60), Array(1440).fill(1 / 144),
    jitter, [4, 0, 0.2, 5.8],
  ]) {
    let clock = createClock(start())
    const actualEvents = []
    let visited = 0
    for (const delta of schedule) {
      clock = advanceClock(clock, delta, (tick, state) => {
        if (tick > 0) assert.equal(stateHash(state), hashes[tick - 1])
        visited += 1
        return commands[tick]
      })
      actualEvents.push(...clock.events)
    }
    assert.equal(visited, commands.length)
    assert.equal(clock.state.tick, 600)
    assert.deepEqual(clock.state, reference)
    assert.deepEqual(actualEvents, events)
  }
})

test('fixed clock preserves catch-up debt and rejects invalid timing', () => {
  const clock = advanceClock(createClock(start()), 1, () => input(), 3)
  assert.equal(clock.state.tick, 3)
  assert.ok(clock.pendingSeconds > 0.9)
  const caught = advanceClock(clock, 0, () => input())
  assert.equal(caught.state.tick, 60)
  assert.ok(caught.pendingSeconds < 1e-9)
  for (const invalid of [-1, NaN, Infinity]) assert.throws(() => advanceClock(clock, invalid, () => input()))
  assert.throws(() => advanceClock(clock, 0, () => input(), 0))
})

test('pause freezes all gameplay clocks and flight, reset restores the seeded initial state', () => {
  let state = stepSimulation(start(), input({ shoot: true }))
  state = stepSimulation(state, input({ pause: true }))
  const paused = state
  for (let i = 0; i < 90; i += 1) state = stepSimulation(state, input({ z: -1 }))
  assert.deepEqual(state.flight, paused.flight)
  assert.deepEqual(state.bodies, paused.bodies)
  assert.deepEqual(state.ball, paused.ball)
  assert.equal(state.playTicks, paused.playTicks)
  state = stepSimulation(state, input({ pause: true }))
  assert.equal(state.paused, false)
  assert.equal(state.flight?.ageTicks, (paused.flight?.ageTicks ?? 0) + 1)
  state = stepSimulation(state, input({ reset: true }))
  assert.deepEqual(state.bodies, start().bodies)
  assert.deepEqual(state.ball, start().ball)
  assert.equal(state.seed, SEED)
  assert.equal(state.playTicks, 0)
  assert.equal(state.events[0].kind, 'reset')
  const heldReset = stepSimulation(state, input({ reset: true }))
  assert.equal(heldReset.playTicks, 1)
})

test('shoot uses existing touch flight, progresses on ticks, and is edge-triggered', () => {
  let state = stepSimulation(start(), input({ shoot: true }))
  const trace = touchFlight(start().ball, bodyForward(0), 'shoot')
  const first = trace.at(TICK_SECONDS)
  for (const key of ['x', 'y', 'z'] as const) assert.ok(Math.abs(state.ball[key] - first[key]) <= 0.5e-9)
  assert.equal(state.action.move, 'shoot')
  assert.equal(state.holder, null)
  assert.deepEqual(state.events.map(event => event.kind), ['shoot'])
  for (let tick = 1; tick < 90; tick += 1) {
    state = stepSimulation(state, input({ shoot: true }))
    assert.ok(!state.events.some(event => event.kind === 'shoot'))
  }
  assert.equal(state.flight, null)
  const last = trace.at(trace.duration)
  for (const key of ['x', 'y', 'z'] as const) assert.ok(Math.abs(state.ball[key] - last[key]) <= 0.5e-9)
})

test('pass uses the shared pass law and transfers possession only within receiver reach', () => {
  let state = stepSimulation(start(), input({ passTargetId: 'm1-target' }))
  const trace = passFlight(setup.players[0].body, setup.players[1].body, 0.8)
  const first = trace.at(TICK_SECONDS)
  for (const key of ['x', 'y', 'z'] as const) assert.ok(Math.abs(state.ball[key] - first[key]) <= 0.5e-9)
  assert.equal(state.holder, null)
  for (let i = 0; i < 90; i += 1) state = stepSimulation(state, input())
  assert.deepEqual(state.holder, { id: 'm1-target', side: 'home' })
  assert.equal(state.controlledId, 'm1-target')
  assert.deepEqual(state.ball, { x: 8, y: BALL.radius, z: -4 })

  state = stepSimulation(start(), input({ passTargetId: 'm1-target' }))
  for (let i = 0; i < 90; i += 1) state = stepSimulation(state, input({ selectId: 'm1-target', x: 1, sprint: true }))
  assert.equal(state.holder, null, 'a receiver who ran away cannot receive remotely')
})

test('possession uses existing rival reach rules and cannot be controlled via selection', () => {
  const rivalSetup: SimulationSetup = { ...structuredClone(setup), players: [
    ...structuredClone(setup.players), { id: 'rival', side: 'away', body: { x: 0.5, z: 0, vx: 0, vz: 0, yaw: Math.PI } },
  ] }
  const next = stepSimulation(createSimulation(rivalSetup, SEED), input({ selectId: 'rival' }))
  assert.equal(next.controlledId, 'm1-home')
  assert.deepEqual(next.holder, { side: 'away', id: 'rival' })
  assert.equal(next.events[0].kind, 'possession')
})

test('normalization clips input and preserves speed across diagonals and device equivalents', () => {
  assert.deepEqual(input({ x: 9, z: -9 }), input({ x: 1, z: -1 }))
  assert.throws(() => input({ x: NaN }))
  assert.throws(() => input({ x: Infinity }))
  let straight = start(), diagonal = start()
  for (let i = 0; i < 30; i += 1) {
    straight = stepSimulation(straight, input({ z: -1 }))
    diagonal = stepSimulation(diagonal, input({ x: 1, z: -1 }))
  }
  const a = straight.bodies['m1-home'], b = diagonal.bodies['m1-home']
  assert.ok(Math.abs(Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z)) < 2e-8)
})

test('coordinate boundary aligns both goals, touchlines, up and a forward shot', () => {
  assert.deepEqual(toStadiumWorld({ x: 0, z: -HALF_LENGTH }), { x: HALF_LENGTH, y: 0, z: 0 })
  assert.deepEqual(toStadiumWorld({ x: 0, z: HALF_LENGTH }), { x: -HALF_LENGTH, y: 0, z: 0 })
  assert.deepEqual(toStadiumWorld({ x: HALF_WIDTH, y: 1.8, z: 0 }), { x: -0, y: 1.8, z: HALF_WIDTH })
  for (const point of [{ x: 7, y: 0.11, z: -18 }, { x: -34, y: 2.44, z: 52.5 }]) {
    assert.deepEqual(fromStadiumWorld(toStadiumWorld(point)), point)
  }
  const shot = stepSimulation(start(), input({ shoot: true }))
  assert.ok(toStadiumWorld(shot.ball).x > 0)
})

test('2D and 3D projections have one authority and cannot independently advance gameplay', () => {
  let state = start()
  for (const command of inputs(300)) {
    state = freezeDeep(stepSimulation(state, command))
    const hash = stateHash(state)
    const flat = leagueSnapshot(state)
    for (let frame = 0; frame < 3; frame += 1) {
      const scene = stadiumSnapshot(state)
      assert.equal(scene.authorityHash, flat.authorityHash)
      assert.equal(scene.tick, flat.tick)
      assert.deepEqual(scene.ball, toStadiumWorld(flat.ball))
      for (const player of scene.players) {
        const source = flat.players.find(item => item.id === player.id)!
        assert.deepEqual({ x: player.x, y: player.y, z: player.z }, toStadiumWorld(source))
        assert.equal(player.yaw, source.yaw - Math.PI / 2)
      }
      assert.equal(stateHash(state), hash)
    }
    // Projection copies cannot mutate the next render or authoritative simulation.
    flat.ball.x = 999
    flat.players[0].x = 999
    assert.equal(stateHash(state), hash)
  }
})

test('JSON replay preserves complete initial state, final hash and ordered events', () => {
  const commands = inputs(600)
  const recording = recordReplay(setup, SEED, commands)
  const decoded = JSON.parse(JSON.stringify(recording))
  const result = replaySimulation(decoded)
  let expected = start()
  const events = []
  for (const command of commands) { expected = stepSimulation(expected, command); events.push(...expected.events) }
  assert.deepEqual(result.state, expected)
  assert.deepEqual(result.events, events)
  assert.equal(stateHash(result.state), recording.finalStateHash)
  assert.equal(recording.rulesVersion, SIMULATION_RULES)
  assert.deepEqual(recording.initialState, start())
  assert.equal(recording.provenance, 'synthetic-simulation')
  assert.deepEqual(replaySimulation(decoded), result)
})

test('replay rejects missing or altered seed, rules, input and hash', () => {
  const replay = recordReplay(setup, SEED, inputs(60))
  const missingSeed: Partial<typeof replay> = { ...replay }
  delete missingSeed.seed
  assert.throws(() => replaySimulation(missingSeed))
  assert.throws(() => replaySimulation({ ...replay, seed: SEED + 1 }), /initial state mismatch/)
  assert.throws(() => replaySimulation({ ...replay, rulesVersion: 'future-rules' }))
  assert.throws(() => replaySimulation({ ...replay, inputs: [input(), ...replay.inputs.slice(1)] }), /final state mismatch/)
  assert.throws(() => replaySimulation({ ...replay, finalStateHash: '00000000' }), /final state mismatch/)
  assert.throws(() => replaySimulation({ ...replay, provenance: 'observed' }))
  assert.throws(() => replaySimulation({ ...replay, initialState: { ...replay.initialState, playTicks: 1 } }), /initial state mismatch/)
})

test('invalid setups and non-JSON hash data fail closed', () => {
  assert.throws(() => createSimulation({ ...setup, players: [...setup.players, setup.players[0]] }, SEED))
  assert.throws(() => createSimulation({ ...setup, controlledId: 'missing' }, SEED))
  assert.throws(() => createSimulation({ ...setup, holder: { side: 'away', id: 'm1-home' } }, SEED))
  assert.throws(() => createSimulation(setup, -1))
  assert.throws(() => createSimulation({ ...setup, players: [{ ...setup.players[0], body: { ...setup.players[0].body, yaw: 1e308 } }] }, SEED))
  assert.throws(() => stateHash({ position: NaN }))
  assert.throws(() => stateHash({ position: undefined }))
  assert.equal(stateHash({ z: 1, x: 2 }), stateHash({ x: 2, z: 1 }))
  assert.deepEqual(NEUTRAL_INPUT, input())
})

test('trajectory checksum catches altered movement or events even when reset erases the final difference', () => {
  const commands = [input({ z: -1 }), input(), input({ reset: true })]
  const replay = recordReplay(setup, SEED, commands)
  assert.throws(() => replaySimulation({ ...replay, inputs: [input({ shoot: true }), ...commands.slice(1)] }), /trajectory mismatch/)
  assert.throws(() => replaySimulation({ ...replay, inputs: [input({ z: 1 }), ...commands.slice(1)] }), /trajectory mismatch/)
})

test('seeded analog inputs normalize idempotently and remain replayable through turns and boundaries', () => {
  let seed = SEED
  const axis = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5
    return (seed >>> 0) / 0xffffffff * 2 - 1
  }
  const commands = Array.from({ length: 1200 }, () => {
    const normalized = input({ x: axis(), z: axis(), sprint: true })
    assert.deepEqual(normalizeInput(normalized), normalized)
    return normalized
  })
  const recording = recordReplay(setup, SEED, commands)
  let state = start()
  for (const command of commands) state = stepSimulation(state, command)
  assert.deepEqual(replaySimulation(recording).state, state)
  for (let i = 0; i < 1200; i += 1) state = stepSimulation(state, input({ x: 1, z: -1, sprint: true }))
  const body = state.bodies['m1-home']
  assert.equal(body.x, HALF_WIDTH - 1.2)
  assert.equal(body.z, -HALF_LENGTH + 1.2)
})

test('initializer rejects unsupported airborne loose balls both above a player and away from players', () => {
  for (const x of [0, 20]) {
    assert.throws(() => createSimulation({
      ...setup, holder: null, ball: { x, y: 10, z: 0 },
    }, SEED), /airborne setup is unsupported/)
  }
  const grounded = createSimulation({ ...setup, holder: null, ball: { x: 20, y: BALL.radius, z: 0 } }, SEED)
  const next = stepSimulation(grounded, input())
  assert.equal(next.holder, null)
  assert.deepEqual(next.ball, grounded.ball)
  const underPlayer = createSimulation({ ...setup, holder: null, ball: { x: 0, y: BALL.radius, z: 0 } }, SEED)
  assert.deepEqual(stepSimulation(underPlayer, input()).holder, { side: 'home', id: 'm1-home' })
})

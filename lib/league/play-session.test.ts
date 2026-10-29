import test from 'node:test'
import assert from 'node:assert/strict'
import { PlaySession, deviceInput } from './play-session.ts'
import { NEUTRAL_INPUT, replaySimulation, stateHash } from './simulation.ts'
import { leagueSnapshot, stadiumSnapshot } from './simulation-view.ts'
import { fromStadiumWorld } from './simulation-space.ts'
import { playerPose } from './player-pose.ts'

test('one session has equivalent 2D/3D positions, authority and replay across frame schedules', () => {
  const hashes = [30, 60, 144].map(hz => {
    const session = new PlaySession(); session.running = true
    for (let i = 0; i < hz * 4; i++) session.advance(1 / hz, s => ({ ...NEUTRAL_INPUT, x: s.tick < 60 ? 1 : 0, z: -1, shoot: s.tick === 90 }))
    const flat = leagueSnapshot(session.state), spatial = stadiumSnapshot(session.state)
    assert.equal(flat.authorityHash, spatial.authorityHash)
    assert.deepEqual(fromStadiumWorld(spatial.ball), flat.ball)
    for (const player of spatial.players) {
      const flatPlayer = flat.players.find(p => p.id === player.id)!
      const position = fromStadiumWorld(player)
      assert.equal(position.x, flatPlayer.x); assert.equal(position.z, flatPlayer.z)
      const rendered = playerPose(session.state, player.id)
      assert.equal(rendered.x, player.x); assert.equal(rendered.z, player.z)
    }
    const expected = stateHash(session.state)
    session.replay()
    for (let i = 0; i < hz * 4 + 2; i++) session.advance(1 / hz, () => { throw new Error('Live input must not alter playback') })
    assert.equal(stateHash(session.state), expected)
    assert.equal(session.finished, true)
    return expected
  })
  assert.equal(new Set(hashes).size, 1)
})

test('rendered articulated pose is stable while paused and cannot advance player position', () => {
  const session = new PlaySession(); session.running = true
  session.advance(1 / 60, () => ({ ...NEUTRAL_INPUT, shoot: true }))
  const hash = stateHash(session.state), pose = playerPose(session.state, 'captain', { tick: session.state.tick - 4, kind: 'shoot' })
  assert.equal(pose.animation, 'shoot')
  session.running = false
  session.advance(3, () => NEUTRAL_INPUT)
  assert.deepEqual(playerPose(session.state, 'captain', { tick: session.state.tick - 4, kind: 'shoot' }), pose)
  assert.equal(stateHash(session.state), hash)
})

test('pause, reset and device boundaries do not add a second simulation authority', () => {
  const session = new PlaySession(), before = stateHash(session.state)
  session.advance(1, () => NEUTRAL_INPUT)
  assert.equal(stateHash(session.state), before)
  session.running = true
  session.advance(1 / 60, s => deviceInput(new Set(['KeyW', 'KeyE']), null, s, session.passAction))
  assert.ok(session.state.events.some(e => e.kind === 'kick-start'))
  const pad = { mapping: 'standard', axes: [0.05, -0.8], buttons: Array.from({ length: 8 }, (_, i) => ({ pressed: i === 2 })) }
  const input = deviceInput(new Set(), pad, session.state, session.passAction)
  assert.equal(input.x, 0); assert.equal(input.z, -0.8); assert.equal(input.shoot, true)
  assert.equal(deviceInput(new Set(), { ...pad, mapping: '' }, session.state, session.passAction).z, 0)
  session.reset(); assert.equal(stateHash(session.state), before); assert.equal(session.inputs.length, 0)
})

const heldPassDevices = ['keyboard', 'touch', 'gamepad'] as const
function passInput(session: PlaySession, state: Parameters<typeof deviceInput>[2], held: boolean, device: typeof heldPassDevices[number], consume = true) {
  // Touch Pass is normalized to KeyE by the same on-screen input boundary.
  const pad = device === 'gamepad' ? { mapping: 'standard', axes: [0, 0], buttons: [{ pressed: held }] } : null
  return deviceInput(new Set(held && device !== 'gamepad' ? ['KeyE'] : []), pad, state, session.passAction, {}, consume)
}

for (const device of heldPassDevices) {
  test(`${device}: held Pass and possession changes allow exactly one activation`, () => {
    const session = new PlaySession(); session.running = true
    const passes: number[] = [], holders = new Set<string>()
    for (let i = 0; i < 180; i++) {
      session.advance(1 / 60, state => passInput(session, state, true, device))
      passes.push(...session.state.events.filter(e => e.kind === 'pass').map(e => e.tick))
      if (session.state.holder) holders.add(session.state.holder.id)
      if (i === 0) { assert.deepEqual(passes, [], 'no release before contact'); assert.equal(session.state.interaction?.kick?.kind, 'pass') }
    }
    assert.ok(holders.has('support'), 'receiver must gain possession during the hold')
    assert.deepEqual(passes, [11], 'possession changes must not rearm held Pass')
    assert.equal(session.state.controlledId, 'support')
  })

  test(`${device}: releasing Pass rearms exactly one second press`, () => {
    const session = new PlaySession(); session.running = true
    for (let i = 0; i < 180; i++) session.advance(1 / 60, state => passInput(session, state, true, device))
    session.advance(1 / 60, state => passInput(session, state, false, device))
    assert.equal(session.state.previousInput.passTargetId, null)
    session.advance(1 / 60, state => passInput(session, state, true, device))
    for (let i = 0; i < 10; i++) session.advance(1 / 60, state => passInput(session, state, true, device))
    assert.deepEqual(session.state.events.filter(e => e.kind === 'pass').map(e => e.tick), [192], 'release/repress must rearm')
    assert.equal(replaySimulation(session.record()).events.filter(e => e.kind === 'pass').length, 2)
  })

  test(`${device}: pause and camera/view projection never rearm held Pass`, () => {
    const session = new PlaySession(); session.running = true
    for (let i = 0; i < 60; i++) session.advance(1 / 60, state => passInput(session, state, true, device))
    assert.equal(session.state.holder?.id, 'support')
    const paused = stateHash(session.state)
    session.running = false
    session.advance(2, () => { throw new Error('Paused transport must not sample new input') })
    // Camera/render choice only reads snapshots/poses; it owns no input state.
    for (let cameraOrView = 0; cameraOrView < 4; cameraOrView++) {
      leagueSnapshot(session.state); stadiumSnapshot(session.state)
      playerPose(session.state, session.state.controlledId)
    }
    assert.equal(stateHash(session.state), paused)
    session.running = true
    for (let i = 0; i < 120; i++) session.advance(1 / 60, state => passInput(session, state, true, device))
    assert.equal(replaySimulation(session.record()).events.filter(e => e.kind === 'pass').length, 1, 'resume/camera must not cause a phantom pass')
    session.reset(); session.running = true
    session.advance(1 / 60, state => passInput(session, state, true, device))
    assert.equal(session.state.events.filter(e => e.kind === 'kick-start').length, 1, 'explicit input-session reset starts a new activation')
  })

  test(`${device}: release/repress while paused rearms on recorded ticks only`, () => {
    const session = new PlaySession(); session.running = true
    for (let i = 0; i < 180; i++) session.advance(1 / 60, state => passInput(session, state, true, device))
    session.running = false
    const before = stateHash(session.state)
    passInput(session, session.state, false, device, false)
    passInput(session, session.state, true, device, false)
    assert.equal(stateHash(session.state), before, 'device releases cannot mutate canonical state')
    session.running = true
    for (let i = 0; i < 60; i++) session.advance(1 / 60, state => passInput(session, state, true, device))
    const recording = session.record(), replay = replaySimulation(JSON.parse(JSON.stringify(recording)))
    assert.deepEqual(replay.events.filter(e => e.kind === 'pass').map(e => e.tick), [11, 192])
    assert.equal(stateHash(replay.state), stateHash(session.state))
  })
}

test('held Pass complete trajectories and JSON replay match across 2D/3D render schedules', () => {
  const traces = []
  for (const view of ['2d', '3d', 'switching']) for (const hz of [30, 60, 144]) {
    const session = new PlaySession(); session.running = true
    const hashes = [stateHash(session.state)], events = []
    for (let frame = 0; frame < hz * 10; frame++) {
      if (frame === hz * 2) {
        session.running = false
        const before = stateHash(session.state)
        passInput(session, session.state, false, 'keyboard', false)
        passInput(session, session.state, true, 'keyboard', false)
        session.advance(2, () => { throw new Error('Paused clock must not consume device state') })
        assert.equal(stateHash(session.state), before)
        session.running = true
      }
      session.advance(1 / hz, state => {
        if (state.tick) hashes.push(stateHash(state))
        events.push(...state.events)
        const before = stateHash(state)
        if (view === '2d' || (view === 'switching' && state.tick % 2)) leagueSnapshot(state)
        else stadiumSnapshot(state)
        assert.equal(stateHash(state), before)
        return passInput(session, state, state.tick < 180 || state.tick >= 181, 'keyboard')
      })
    }
    hashes.push(stateHash(session.state)); events.push(...session.state.events)
    assert.equal(session.state.tick, 600)
    assert.equal(hashes.length, 601)
    assert.equal(events.filter(e => e.kind === 'pass').length, 3)
    const recording = session.record(), verified = replaySimulation(JSON.parse(JSON.stringify(recording)))
    assert.equal(stateHash(verified.state), stateHash(session.state))
    assert.deepEqual(verified.events, events)
    traces.push({ hashes, events, trajectory: recording.trajectoryHash })
  }
  for (const trace of traces) assert.deepEqual(trace, traces[0], 'all intermediate states/events must match')
})

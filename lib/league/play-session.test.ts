import test from 'node:test'
import assert from 'node:assert/strict'
import { PlaySession, deviceInput } from './play-session.ts'
import { NEUTRAL_INPUT, stateHash } from './simulation.ts'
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
  session.advance(0.4, () => ({ ...NEUTRAL_INPUT, z: -1 }))
  const hash = stateHash(session.state), pose = playerPose(session.state, 'captain', { tick: session.state.tick - 4, kind: 'shoot' })
  assert.ok(pose.kick > 0)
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
  session.advance(1 / 60, s => deviceInput(new Set(['KeyW', 'KeyE']), null, s))
  assert.ok(session.state.events.some(e => e.kind === 'pass'))
  const pad = { mapping: 'standard', axes: [0.05, -0.8], buttons: Array.from({ length: 8 }, (_, i) => ({ pressed: i === 2 })) }
  const input = deviceInput(new Set(), pad, session.state)
  assert.equal(input.x, 0); assert.equal(input.z, -0.8); assert.equal(input.shoot, true)
  assert.equal(deviceInput(new Set(), { ...pad, mapping: '' }, session.state).z, 0)
  session.reset(); assert.equal(stateHash(session.state), before); assert.equal(session.inputs.length, 0)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { Group, Vector3 } from 'three'
import { CONTACT, footContact, ANIMATION_STATES } from './football-interaction.ts'
import { stepBody } from './motor.ts'
import { BALL } from './laws.ts'
import { playerPose, RIG } from './player-pose.ts'
import { TRAINING_SETUP, PlaySession, deviceInput } from './play-session.ts'
import { toStadiumWorld } from './simulation-space.ts'
import { advanceClock, createClock, createSimulation, M13_RULES, NEUTRAL_INPUT, normalizeInput, recordReplay, replaySimulation, stateHash, stepSimulation, type SimulationState } from './simulation.ts'
const input = (over = {}) => normalizeInput(over)
const start = () => createSimulation(TRAINING_SETUP, 334461, M13_RULES)
function ticks(state: SimulationState, count: number, raw = NEUTRAL_INPUT) {
  for (let i = 0; i < count; i++) state = stepSimulation(state, raw)
  return state
}
function toeWorld(state: SimulationState, id: string) {
  const p = playerPose(state, id), root = new Group(), hip = new Group(), knee = new Group(), boot = new Group()
  root.position.set(p.x, p.y, p.z); root.rotation.y = p.yaw
  hip.position.set(CONTACT.lateral, RIG.hipY + p.bob, 0); hip.rotation.x = p.right.hip
  knee.position.y = -RIG.upper; knee.rotation.x = p.right.knee
  boot.position.y = -RIG.lower; boot.rotation.x = p.right.ankle
  root.add(hip); hip.add(knee); knee.add(boot); root.updateMatrixWorld(true)
  return boot.localToWorld(new Vector3(0, RIG.toeY, -RIG.toeForward))
}
test('M1.3 bounded acceleration braking turning and pitch velocity constraints', () => {
  let b = { x: 0, z: 0, vx: 0, vz: 0, yaw: 0 }
  for (let i = 0; i < 150; i++) {
    const next = stepBody(b, 0, -1, true, 1 / 60, true)
    assert.ok(Math.hypot(next.vx - b.vx, next.vz - b.vz) <= 9 / 60 + 1e-8)
    assert.ok(Math.hypot(next.vx, next.vz) <= 7.6 + 1e-8); b = next
  }
  const turning = stepBody(b, 0, 1, true, 1 / 60, true)
  assert.ok(Math.abs(turning.yaw - b.yaw) <= 3.4 / 60 + 1e-8)
  assert.ok(turning.vz < 0, 'momentum cannot instantly reverse')
  for (let i = 0; i < 40; i++) b = stepBody(b, 0, 0, false, 1 / 60, true)
  assert.equal(b.vx, 0); assert.equal(b.vz, 0)
})
test('M1.3 release occurs exactly at contact with actual rig toe aligned for pass and shot', () => {
  for (const kind of ['pass', 'shoot'] as const) for (const yaw of [0, -1.5, 2.9]) {
    const setup = structuredClone(TRAINING_SETUP); setup.players[0].body.yaw = yaw
    let s = createSimulation(setup, 1, M13_RULES)
    const command = input(kind === 'shoot' ? { shoot: true } : { passTargetId: 'support' })
    const contactTick = kind === 'shoot' ? CONTACT.shootTicks : CONTACT.passTicks
    for (let i = 0; i < contactTick; i++) {
      s = stepSimulation(s, command)
      assert.ok(s.holder, 'ball stays attached throughout wind-up')
      assert.ok(!s.events.some(e => e.kind === kind), 'no early release')
    }
    s = stepSimulation(s, command)
    assert.equal(s.tick, contactTick + 1)
    assert.equal(s.holder, null)
    assert.equal(s.events.filter(e => e.kind === 'contact').length, 1)
    assert.equal(s.events.filter(e => e.kind === kind).length, 1)
    const contact = footContact(s.bodies.captain)
    for (const key of ['x', 'y', 'z'] as const) assert.ok(Math.abs(s.ball[key] - contact[key]) < 2e-9, 'contact quantization bounded by two nanometres')
    const toe = toeWorld(s, 'captain'), ball = toStadiumWorld(s.ball)
    assert.ok(Math.abs(toe.distanceTo(new Vector3(ball.x, ball.y, ball.z)) - BALL.radius) < 1e-6, 'release and toe-contact timing must align')
    const speed = s.interaction!.velocity
    if (kind === 'shoot') assert.ok(speed.x * -Math.sin(yaw) + speed.z * -Math.cos(yaw) > 21.9, 'shot follows authoritative facing')
  }
})
test('M1.3 animation blends idle walk run sprint turn kick recovery without render time', () => {
  let s = start(); const seen = new Set<string>(['idle'])
  for (const [command, count] of [[input({ z: -1, sprint: true }), 100], [input({ z: 1, sprint: true }), 30], [input(), 60], [input({ shoot: true }), 50]] as const) {
    for (let i = 0; i < count; i++) {
      s = stepSimulation(s, command); const pose = playerPose(s, 'captain')
      seen.add(pose.animation)
      assert.ok(Math.abs(pose.weights.reduce((a,b) => a+b, 0) - 1) < 1e-7)
      assert.ok(pose.weights.every(v => v >= 0 && v <= 1))
      const hash = stateHash(s)
      assert.deepEqual(playerPose(s, 'captain'), pose); assert.equal(stateHash(s), hash)
    }
  }
  for (const name of ANIMATION_STATES.filter(x => x !== 'pass')) assert.ok(seen.has(name), `animation transition missing: ${name}`)
})
test('M1.3 ball/player collisions and low-only possession remain deterministic', () => {
  let s = start(); s.holder = null; s.ball = { x: 0, y: 0.8, z: -1 }
  s.interaction!.velocity = { x: 0, y: 0, z: 22 }
  const next = ticks(s, 3)
  assert.equal(next.holder, null, 'airborne ball cannot be claimed')
  assert.ok(next.interaction!.velocity.z < 0, 'player collision reflects incoming ball')
  s = start(); s.holder = null; s.ball = { x: 33.88, y: 0.11, z: 20 }; s.interaction!.velocity.x = 20
  const wall = stepSimulation(s, input()); assert.ok(wall.interaction!.velocity.x < 0)
  s = start(); s.bodies.wing = { ...s.bodies.wing, x: 0.1, z: 0 }
  const separated = stepSimulation(s, input())
  assert.ok(Math.hypot(separated.bodies.captain.x - separated.bodies.wing.x, separated.bodies.captain.z - separated.bodies.wing.z) >= 0.64 - 1e-8)
  assert.equal(stateHash(stepSimulation(s, input())), stateHash(separated))
})
test('M1.3 held shots release once and wind-up pause/reset cannot release early', () => {
  let s = start(), shots = 0
  for (let i = 0; i < 180; i++) { s = stepSimulation(s, input({ shoot: true })); shots += s.events.filter(e => e.kind === 'shoot').length }
  assert.equal(shots, 1)
  s = stepSimulation(start(), input({ shoot: true })); s = stepSimulation(s, input({ pause: true }))
  const kick = s.interaction!.kick; s = ticks(s, 80)
  assert.deepEqual(s.interaction!.kick, kick)
  s = stepSimulation(s, input({ reset: true })); assert.equal(s.interaction!.kick, null)
})
test('M1.3 replay every tick matches 30/60/144 Hz and jitter, preserving V1 replay support', () => {
  const commands = Array.from({ length: 600 }, (_, i) => input({ z: i < 90 ? -1 : 0, sprint: i < 60, shoot: i === 100, passTargetId: i === 400 ? 'support' : null }))
  const record = recordReplay(TRAINING_SETUP, 334461, commands, M13_RULES)
  const reference: string[] = []; let s = start()
  for (const c of commands) { s = stepSimulation(s,c); reference.push(stateHash(s)) }
  for (const schedule of [Array(300).fill(1/30),Array(600).fill(1/60),Array(1440).fill(1/144),Array.from({length:100},()=>[0.003,0.027,0.07]).flat()]) {
    let clock = createClock(start())
    for (const delta of schedule) clock = advanceClock(clock,delta,(tick,state)=>{ if(tick) assert.equal(stateHash(state),reference[tick-1]);return commands[tick] })
    assert.equal(stateHash(clock.state),record.finalStateHash,'replay trajectory divergence')
  }
  assert.equal(stateHash(replaySimulation(JSON.parse(JSON.stringify(record))).state),record.finalStateHash)
  const corrupted = { ...record, trajectoryHash: '00000000' }; assert.throws(()=>replaySimulation(corrupted),/trajectory/)
  const legacy = recordReplay(TRAINING_SETUP,334461,commands); assert.ok(!replaySimulation(legacy).state.interaction)
})
test('M1.3 held Pass survives possession changes with one contact, release/repress rearms', () => {
  const session = new PlaySession(); session.running = true
  const read = (held: boolean) => (s: SimulationState) => deviceInput(new Set(held ? ['KeyE'] : []),null,s,session.passAction)
  for(let i=0;i<180;i++) session.advance(1/60,read(true))
  let events = replaySimulation(session.record()).events
  assert.equal(events.filter(e=>e.kind==='pass').length,1,'held pass rearmed')
  assert.equal(session.state.controlledId,'support')
  session.advance(1/60,read(false)); for(let i=0;i<90;i++) session.advance(1/60,read(true))
  events = replaySimulation(session.record()).events; assert.equal(events.filter(e=>e.kind==='pass').length,2)
})

test('M1.3 measured posts collide while an unobstructed goal-mouth shot crosses the goal line', () => {
  let s = start(); s.holder = null; s.ball = { x: 3.72, y: 0.8, z: -52.1 }; s.interaction!.velocity = { x: 0, y: 0, z: -22 }
  const post = stepSimulation(s,input()); assert.ok(post.interaction!.velocity.z > 0, 'post reflects shot')
  s = start(); s.holder = null; s.ball = { x: 0, y: 0.11, z: -52.25 }; s.interaction!.velocity = { x: 0, y: 0, z: -15 }
  const goal = ticks(s,3); assert.ok(goal.ball.z < -52.5, 'no invisible wall across the goal mouth')
})

test('review regression: goal side and roof collisions never teleport longitudinally', () => {
  for (const [ball,velocity] of [
    [{x:3.53,y:0.11,z:-53.5},{x:12,y:0,z:0}],
    [{x:0,y:2.32,z:-53.5},{x:0,y:6,z:0}],
  ] as const) {
    const s=start();s.holder=null;s.ball={...ball};s.interaction!.velocity={...velocity}
    const next=stepSimulation(s,input())
    assert.equal(next.ball.z,ball.z,'goal-volume surfaces must not shrink the z boundary')
    assert.ok(next.ball.x<=3.55 && next.ball.y<=2.33)
  }
})
test('review regression: receiver moves its ball and can kick during original player recovery', () => {
  const setup=structuredClone(TRAINING_SETUP);setup.players[2].body={...setup.players[2].body,x:0,z:-1.2}
  let s=createSimulation(setup,1,M13_RULES)
  for(let i=0;i<30 && s.holder?.id!=='support';i++)s=stepSimulation(s,input({passTargetId:'support'}))
  assert.equal(s.holder?.id,'support');assert.ok(s.interaction!.recoveries.captain)
  const prior=s.ball.z;s=stepSimulation(s,input({z:-1}))
  assert.notEqual(s.ball.z,prior,'new carrier ball cannot freeze')
  s=stepSimulation(s,input({shoot:true}));assert.ok(s.events.some(e=>e.kind==='kick-start'&&e.playerId==='support'),'new carrier action must not be consumed by another recovery')
})
test('review regression: release tick obeys the same possession reach as wind-up', () => {
  const setup=structuredClone(TRAINING_SETUP);setup.players[3].body={...setup.players[3].body,x:0,z:-1.27}
  let s=createSimulation(setup,1,M13_RULES),shots=0
  for(let i=0;i<15;i++){s=stepSimulation(s,input({z:-1,sprint:true,shoot:true}));shots+=s.events.filter(e=>e.kind==='shoot').length}
  assert.equal(shots,0,'no release through opponent reach');assert.equal(s.holder?.side,'away')
})
test('review regression: interrupted kick blends out without a foot snap', () => {
  const setup=structuredClone(TRAINING_SETUP);setup.players[3].body={...setup.players[3].body,x:0,z:-1.1}
  let s=createSimulation(setup,1,M13_RULES),previous=toeWorld(s,'captain'),cancelled=false
  for(let i=0;i<40;i++){
    s=stepSimulation(s,input({z:-1,sprint:true,shoot:true}));const toe=toeWorld(s,'captain')
    assert.ok(toe.distanceTo(previous)<0.16,'foot continuity during cancellation/recovery')
    cancelled ||= !!s.interaction!.recoveries.captain?.cancelAt;previous=toe
  }
  assert.ok(cancelled,'fixture must exercise interrupted wind-up')
})

test('M1.3 decodes frozen V1 replay produced by the reviewed pre-M1.3 commit', () => {
  const fixture=JSON.parse(readFileSync(new URL('./fixtures/m11-v1-replay.json',import.meta.url),'utf8'))
  assert.equal(fixture.sourceCommit,'7dab0f524c8515a38930f62ce3950b15ed229531')
  const result=replaySimulation(fixture.replay)
  assert.equal(stateHash(result.state),fixture.replay.finalStateHash)
  assert.ok(!result.state.interaction)
})

test('review regression: pass aiming precedes the release-tick rival reach check', () => {
  const setup=structuredClone(TRAINING_SETUP);setup.players[3].body={...setup.players[3].body,x:-0.59,z:-0.66}
  let s=createSimulation(setup,1,M13_RULES),passes=0
  for(let i=0;i<11;i++){s=stepSimulation(s,input({z:-1,sprint:true,passTargetId:'support'}));passes+=s.events.filter(e=>e.kind==='pass').length}
  assert.equal(passes,0,'aimed contact inside rival reach must cancel pass')
  assert.equal(s.holder?.side,'away')
})

test('M1.3 non-cardinal initial foot-ball offsets obey versioned numeric precision', () => {
  const setup=structuredClone(TRAINING_SETUP);setup.players[0].body.yaw=0.123456789
  const s=createSimulation(setup,1,M13_RULES)
  const raw=footContact(setup.players[0].body)
  for(const key of ['x','y','z'] as const) assert.equal(s.ball[key],Math.round(raw[key]*1e9)/1e9)
  assert.equal(stateHash(replaySimulation(recordReplay(setup,1,[input()],M13_RULES)).state),stateHash(stepSimulation(s,input())))
})

test('M1.3 control handoff decelerates the old player instead of erasing momentum', () => {
  let s=ticks(start(),30,input({z:-1,sprint:true}))
  const speed=Math.hypot(s.bodies.captain.vx,s.bodies.captain.vz)
  s=stepSimulation(s,input({selectId:'wing'}))
  const slowing=Math.hypot(s.bodies.captain.vx,s.bodies.captain.vz)
  assert.ok(slowing>0 && slowing<speed,'handoff preserves bounded braking')
  s=ticks(s,40);assert.equal(s.bodies.captain.vx,0);assert.equal(s.bodies.captain.vz,0)
})

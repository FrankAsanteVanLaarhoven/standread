import { BALL, HALF_LENGTH, HALF_WIDTH, PITCH, goalFrame } from './laws.ts'
import { bodyForward, turnTo, type Body } from './motor.ts'
import {resolveSeparation} from './team-collision.ts'
import { takeBall } from './possession.ts'
import type { SimulationEvent, SimulationInput, SimulationSetup } from './simulation.ts'

export const CONTACT = { lateral: 0.13, forward: 0.42, passTicks: 10, shootTicks: 14, recoveryTicks: 20 } as const
export const ANIMATION_STATES = ['idle', 'walk', 'run', 'sprint', 'turn', 'pass', 'shoot', 'recover'] as const
export type AnimationState = typeof ANIMATION_STATES[number]
export type Motion = { state: AnimationState; weights: number[]; phase: number; speed: number; turn: number }
export type Kick = { cancelAt: number | null; cancelFeet: FootGoals | null; kind: 'pass' | 'shoot'; playerId: string; targetId: string | null; start: number; contact: number; released: boolean }
export type Interaction = {
  kick: Kick | null; recoveries: Record<string, Kick>; releaseOwner: string | null; releaseUntil: number; velocity: { x: number; y: number; z: number }; roll: number
  blockedClaims?: string[]
  receiving?: {id:string;until:number;point:{x:number;z:number}}|null
  motions: Record<string, Motion>; lastContact: { tick: number; playerId: string; kind: 'pass' | 'shoot' } | null
}
export const RIG = { hipY: 0.91, upper: 0.43, lower: 0.43, ankleY: 0.075, toeY: 0.035, toeForward: 0.19 } as const
export type FootGoals = { leftY: number; leftZ: number; rightY: number; rightZ: number; bob: number; contactBlend: number }
const smooth = (x: number) => { const p = Math.max(0, Math.min(1, x)); return p * p * (3 - 2 * p) }
const mix = (a: number, b: number, t: number) => a + (b - a) * t
export function footGoals(motion: Motion, active: Kick | null, playTicks: number): FootGoals {
  const speed = motion.speed
  const phase = motion.phase
  const weights = motion.weights
  const locomotion = weights[1] * 0.45 + weights[2] * 0.8 + weights[3] + weights[4] * 0.65
  const swing = Math.sin(phase) * Math.min(0.30, speed * 0.045) * locomotion
  let leftZ = swing, rightZ = -swing
  let leftY = RIG.ankleY + Math.max(0, -Math.cos(phase)) * 0.10 * locomotion
  let rightY = RIG.ankleY + Math.max(0, Math.cos(phase)) * 0.10 * locomotion
  let contactBlend = 0
  if (active?.cancelAt !== null && active?.cancelFeet) {
    const blend = smooth((playTicks - active.cancelAt) / 12)
    leftY = mix(active.cancelFeet.leftY, leftY, blend); leftZ = mix(active.cancelFeet.leftZ, leftZ, blend)
    rightY = mix(active.cancelFeet.rightY, rightY, blend); rightZ = mix(active.cancelFeet.rightZ, rightZ, blend)
    contactBlend = active.cancelFeet.contactBlend * (1 - blend)
  } else if (active) {
    const contactZ = -(CONTACT.forward - RIG.toeForward - 0.11)
    const elapsed = playTicks - active.start, windup = active.contact - active.start
    if (elapsed <= windup) {
      const p = Math.max(0, elapsed / windup)
      contactBlend = smooth(p)
      // Continuous backswing, then exact contact at the authoritative release tick.
      const targetZ = p < 0.5 ? mix(0, 0.27, smooth(p * 2)) : mix(0.27, contactZ, smooth((p - 0.5) * 2))
      rightZ = mix(rightZ, targetZ, Math.min(1, p * 4))
      rightY = mix(rightY, RIG.ankleY + Math.sin(Math.PI * p) * 0.15, Math.min(1, p * 4))
    } else {
      const p = Math.min(1, (playTicks - active.contact) / CONTACT.recoveryTicks)
      const followZ = p < 0.35 ? mix(contactZ, -0.48, smooth(p / 0.35)) : mix(-0.48, rightZ, smooth((p - 0.35) / 0.65))
      rightZ = followZ; rightY = mix(RIG.ankleY, rightY, smooth(p)) + Math.sin(Math.PI * p) * 0.22
      contactBlend = 1 - smooth(p)
    }
    leftZ = mix(leftZ, 0.025, contactBlend); leftY = mix(leftY, RIG.ankleY, contactBlend)
  }
  const bob = Math.abs(Math.sin(phase)) * 0.015 * locomotion * (1 - contactBlend)
  return { leftY, leftZ, rightY, rightZ, bob: active?.cancelFeet && active.cancelAt !== null ? mix(active.cancelFeet.bob, bob, smooth((playTicks - active.cancelAt) / 12)) : bob, contactBlend }
}
const DT = 1 / 60
export function footContact(body: Body) {
  const f = bodyForward(body.yaw)
  return { x: body.x + f.x * CONTACT.forward + Math.cos(body.yaw) * CONTACT.lateral,
    y: BALL.radius, z: body.z + f.z * CONTACT.forward - Math.sin(body.yaw) * CONTACT.lateral }
}
export function initialInteraction(setup: SimulationSetup): Interaction {
  return { kick: null, recoveries: {}, releaseOwner: null, releaseUntil: 0, velocity: { x: 0, y: 0, z: 0 }, roll: 0, lastContact: null,
    motions: Object.fromEntries(setup.players.map(p => [p.id, { state: 'idle', weights: [1, 0, 0, 0, 0, 0, 0, 0], phase: 0, speed: 0, turn: 0 }])) }
}
export function precise<T>(value: T): T {
  if (typeof value === 'number') return (Math.round(value * 1e9) / 1e9) as T
  if (Array.isArray(value)) return value.map(item => precise(item)) as T
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, precise(v)])) as T
  return value
}

/** Deterministic equal-mass disks; setup order is the stable tie-breaker. */
export function separatePlayers(bodies: Record<string, Body>, ids: readonly string[]) {
  for (let iteration = 0; iteration < 3; iteration++) for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) {
    const left = bodies[ids[a]], right = bodies[ids[b]]
    const dx = right.x - left.x, dz = right.z - left.z, distance = Math.hypot(dx, dz)
    if (distance >= 0.64) continue
    const nx = distance ? dx / distance : 1, nz = distance ? dz / distance : 0
    const correction = (0.64 - distance) / 2
    left.x -= nx * correction; left.z -= nz * correction
    right.x += nx * correction; right.z += nz * correction
    const closing = (right.vx - left.vx) * nx + (right.vz - left.vz) * nz
    if (closing < 0) {
      left.vx += closing * nx / 2; left.vz += closing * nz / 2
      right.vx -= closing * nx / 2; right.vz -= closing * nz / 2
    }
    for (const body of [left, right]) {
      body.x = Math.max(-HALF_WIDTH + 1.2, Math.min(HALF_WIDTH - 1.2, body.x))
      body.z = Math.max(-HALF_LENGTH + 1.2, Math.min(HALF_LENGTH - 1.2, body.z))
    }
  }
}


/** Swept sphere against the existing measured posts/bar, bounded by kick speed. */
export function collideFrame(from: { x: number; y: number; z: number }, ball: { x: number; y: number; z: number }, velocity: { x: number; y: number; z: number }) {
  const travel = Math.hypot(ball.x-from.x, ball.y-from.y, ball.z-from.z)
  const samples = Math.min(32, Math.max(1, Math.ceil(travel / 0.07)))
  for (let i=1;i<=samples;i++) for (const sign of [-1,1]) for (const frame of goalFrame(sign * HALF_LENGTH)) {
    const u=i/samples, p={x:from.x+(ball.x-from.x)*u,y:from.y+(ball.y-from.y)*u,z:from.z+(ball.z-from.z)*u}
    const dx=frame.b.x-frame.a.x,dy=frame.b.y-frame.a.y,dz=frame.b.z-frame.a.z
    const t=Math.max(0,Math.min(1,((p.x-frame.a.x)*dx+(p.y-frame.a.y)*dy+(p.z-frame.a.z)*dz)/(dx*dx+dy*dy+dz*dz)))
    const q={x:frame.a.x+dx*t,y:frame.a.y+dy*t,z:frame.a.z+dz*t}
    const distance=Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z), radius=BALL.radius+frame.radius
    if(distance>=radius)continue
    const nx=distance?(p.x-q.x)/distance:0,ny=distance?(p.y-q.y)/distance:0,nz=distance?(p.z-q.z)/distance:sign * -1
    ball.x=q.x+nx*(radius+0.001);ball.y=q.y+ny*(radius+0.001);ball.z=q.z+nz*(radius+0.001)
    const dot=velocity.x*nx+velocity.y*ny+velocity.z*nz
    if(dot<0){velocity.x-=1.6*dot*nx;velocity.y-=1.6*dot*ny;velocity.z-=1.6*dot*nz}
    return true
  }
  return false
}

export function stepInteraction(args: {
  previous: Interaction; setup: SimulationSetup; bodies: Record<string, Body>; before: Readonly<Record<string, Body>>
  holder: SimulationSetup['holder']; ball: SimulationSetup['ball']; controlledId: string
  input: SimulationInput; previousInput: SimulationInput; tick: number; playTick: number
  team?: {actorId:string;input:SimulationInput;previousInput:SimulationInput}
}) {
  const { setup, bodies, before, tick, playTick } = args
  const input=args.team?.input??args.input,previousInput=args.team?.previousInput??args.previousInput
  let actorId=args.team?.actorId??args.controlledId
  const actingSide=args.team?setup.players.find(p=>p.id===actorId)!.side:'home'
  const interaction = structuredClone(args.previous)
  let holder = args.holder ? { ...args.holder } : null, ball = { ...args.ball }, controlledId = args.controlledId
  const events: SimulationEvent[] = []
  const emit = (kind: SimulationEvent['kind'], playerId: string | null, targetId?: string) => events.push({ tick, kind, playerId, ...(targetId ? { targetId } : {}) })
  if(args.team)resolveSeparation(bodies,setup.players.map(p=>p.id));else separatePlayers(bodies, setup.players.map(p => p.id))
  if(args.team){
    interaction.blockedClaims=(interaction.blockedClaims??[]).filter(id=>Math.hypot(bodies[id].x-ball.x,bodies[id].z-ball.z)<=1.2)
    if(holder||(interaction.receiving&&playTick>interaction.receiving.until))interaction.receiving=null
  }
  const blockContest=(point:{x:number;z:number},winner:string)=>{
    if(!args.team)return
    const blocked=new Set(interaction.blockedClaims)
    for(const p of setup.players)if(p.id!==winner&&Math.hypot(bodies[p.id].x-point.x,bodies[p.id].z-point.z)<=1.2)blocked.add(p.id)
    interaction.blockedClaims=setup.players.filter(p=>blocked.has(p.id)).map(p=>p.id)
  }
  // Aim first: possession and release must adjudicate the identical foot point.
  const requestedTarget = setup.players.find(p => p.id === input.passTargetId && p.side === actingSide && p.id !== actorId)
  const aimId = interaction.kick?.targetId ?? (!interaction.recoveries[actorId] && holder?.id === actorId && !(input.shoot && !previousInput.shoot) && input.passTargetId !== previousInput.passTargetId ? requestedTarget?.id : null)
  if (aimId && holder) {
    const body = bodies[holder.id], receiver = bodies[aimId]
    body.yaw = turnTo(body.yaw, Math.atan2(body.x-receiver.x,body.z-receiver.z),9,DT)
    body.yaw = Math.atan2(Math.sin(body.yaw),Math.cos(body.yaw))
  }
  if (holder) {
    const desired = footContact(bodies[holder.id])
    const ownWindup = interaction.kick?.playerId === holder.id
    const candidate = ownWindup ? desired : { x: ball.x + (desired.x-ball.x)*0.65, y: BALL.radius, z: ball.z+(desired.z-ball.z)*0.65 }
    const rival = setup.players.find(p => p.side !== holder?.side && (!args.team||!interaction.blockedClaims!.includes(p.id)) && Math.hypot(bodies[p.id].x-candidate.x,bodies[p.id].z-candidate.z)<0.60)
    if (rival) { blockContest(candidate,rival.id);holder={id:rival.id,side:rival.side};ball=candidate;emit('possession',rival.id);if(!args.team&&rival.side==='home'){controlledId=rival.id;actorId=rival.id} }
  }
  if (interaction.kick && holder?.id !== interaction.kick.playerId) {
    const cancelled = interaction.kick
    cancelled.cancelAt = playTick
    cancelled.cancelFeet = footGoals(args.previous.motions[cancelled.playerId], cancelled, playTick-1)
    interaction.recoveries[cancelled.playerId] = cancelled; interaction.kick = null
  }
  const target = setup.players.find(p => p.id === input.passTargetId && p.side === actingSide && p.id !== actorId)
  if (!interaction.kick && !interaction.recoveries[actorId] && holder?.id === actorId) {
    const shoot = input.shoot && !previousInput.shoot
    const pass = !shoot && target && input.passTargetId !== previousInput.passTargetId
    if (shoot || pass) {
      const kind = shoot ? 'shoot' : 'pass'
      interaction.kick = { cancelAt: null, cancelFeet: null, kind, playerId: actorId, targetId: pass ? target.id : null, start: playTick,
        contact: playTick + (shoot ? CONTACT.shootTicks : CONTACT.passTicks), released: false }
      emit('kick-start', actorId, pass ? target.id : undefined)
    }
  }
  const kick = interaction.kick
  let releasedNow = false
  if (kick && !kick.released) {
    if (holder?.id !== kick.playerId) interaction.kick = null // Lost possession cancels wind-up.
    else {
      const body = bodies[kick.playerId]
      ball = footContact(body)
      if (playTick >= kick.contact) {
        const destination = kick.targetId ? bodies[kick.targetId] : null
        const f = bodyForward(body.yaw)
        const dx = destination ? destination.x - ball.x : f.x, dz = destination ? destination.z - ball.z : f.z
        const distance = Math.hypot(dx, dz), pace = destination ? Math.min(24, Math.max(10, distance / 0.65 + 1)) : 22
        interaction.velocity = { x: dx / (distance || 1) * pace, y: destination ? 0.6 : 4.2, z: dz / (distance || 1) * pace }
        if(args.team&&kick.targetId&&destination){const window=arrivalWindow(distance,pace);interaction.receiving={id:kick.targetId,until:playTick+window.exit,point:{x:destination.x,z:destination.z}}}
        kick.released = true; releasedNow = true; holder = null
        interaction.recoveries[kick.playerId] = kick; interaction.kick = null
        interaction.releaseOwner = kick.playerId; interaction.releaseUntil = playTick + 12
        interaction.lastContact = { tick, playerId: kick.playerId, kind: kick.kind }
        emit('contact', kick.playerId, kick.targetId ?? undefined); emit(kick.kind, kick.playerId, kick.targetId ?? undefined)
      }
    }
  }
  for (const [id, recovery] of Object.entries(interaction.recoveries)) if (playTick >= (recovery.cancelAt !== null ? recovery.cancelAt + 12 : recovery.contact + CONTACT.recoveryTicks)) delete interaction.recoveries[id]
  if (holder) {
    const desired = footContact(bodies[holder.id])
    if (interaction.kick?.playerId !== holder.id) ball = { x: ball.x + (desired.x - ball.x) * 0.65, y: BALL.radius, z: ball.z + (desired.z - ball.z) * 0.65 }
    interaction.velocity = { x: 0, y: 0, z: 0 }
  } else if (!releasedNow) {
    const v = interaction.velocity, old = { ...ball }
    ball.x += v.x * DT; ball.z += v.z * DT; ball.y += v.y * DT
    v.y -= 9.81 * DT
    if (ball.y <= BALL.radius) {
      ball.y = BALL.radius; v.y = Math.abs(v.y) > 0.8 ? -v.y * 0.42 : 0
      const speed = Math.hypot(v.x, v.z), gain = speed ? Math.max(0, speed - 3 * DT) / speed : 0
      v.x *= gain; v.z *= gain
    } else { v.x *= 0.9975; v.z *= 0.9975 }
    if (collideFrame(old, ball, v)) emit('collision', null)
    const inMouth = Math.abs(ball.x) < PITCH.goalWidth / 2 - BALL.radius && ball.y < PITCH.goalHeight - BALL.radius
    const inGoal = Math.abs(ball.z) > HALF_LENGTH && (Math.abs(old.z) > HALF_LENGTH || inMouth)
    if (inGoal) {
      const side = PITCH.goalWidth / 2 - BALL.radius, roof = PITCH.goalHeight - BALL.radius
      if (Math.abs(ball.x) > side) { ball.x = Math.sign(ball.x)*side; v.x *= -0.55; emit('collision',null) }
      if (ball.y > roof) { ball.y = roof; v.y = -Math.abs(v.y)*0.55; emit('collision',null) }
    }
    for (const axis of ['x', 'z'] as const) {
      const limit = (axis === 'x' ? HALF_WIDTH : HALF_LENGTH + (inGoal || inMouth ? 1.5 : 0)) - BALL.radius
      if (Math.abs(ball[axis]) > limit) { ball[axis] = Math.sign(ball[axis]) * limit; v[axis] *= -0.55; emit('collision', null) }
    }
    const canReclaim = playTick > interaction.releaseUntil
    if (ball.y < 0.35) {
      const candidates = setup.players.filter(p => (!args.team||!interaction.blockedClaims!.includes(p.id))&&(canReclaim || p.id !== interaction.releaseOwner))
      const claimed = takeBall(ball, null,
        candidates.filter(p => p.side === 'home').map(p => ({ id: p.id, ...bodies[p.id] })),
        candidates.filter(p => p.side === 'away').map(p => ({ id: p.id, ...bodies[p.id] })), 0, 0.6)
      if (claimed.holder) { blockContest(ball,claimed.holder.id);holder = claimed.holder; interaction.velocity = { x: 0, y: 0, z: 0 }; emit('possession', holder.id); if (!args.team&&holder.side === 'home') controlledId = holder.id }
    }
    if (!holder) for (const player of setup.players) {
      if (!canReclaim && player.id === interaction.releaseOwner) continue
      const body = bodies[player.id], dx = ball.x - old.x, dz = ball.z - old.z
      const denominator = dx * dx + dz * dz
      const t = denominator ? Math.max(0, Math.min(1, ((body.x - old.x) * dx + (body.z - old.z) * dz) / denominator)) : 0
      const px = old.x + dx * t - body.x, pz = old.z + dz * t - body.z, distance = Math.hypot(px, pz)
      if (ball.y > 1.15 || distance >= 0.43) continue
      const nx = distance ? px / distance : 1, nz = distance ? pz / distance : 0
      ball.x = body.x + nx * 0.431; ball.z = body.z + nz * 0.431
      const dot = v.x * nx + v.z * nz
      if (dot < 0) { v.x -= 1.45 * dot * nx; v.z -= 1.45 * dot * nz }
      emit('collision', player.id); break
    }
    interaction.roll += Math.hypot(ball.x - old.x, ball.z - old.z) / BALL.radius
  }
  if(args.team&&(holder||events.some(e=>e.kind==='collision')))interaction.receiving=null
  for (const p of setup.players) {
    const b = bodies[p.id], prior = before[p.id], speed = Math.hypot(b.vx, b.vz)
    const angular = Math.atan2(Math.sin(b.yaw - prior.yaw), Math.cos(b.yaw - prior.yaw)) / DT
    const active = interaction.kick?.playerId === p.id ? interaction.kick : interaction.recoveries[p.id] ?? null
    const state: AnimationState = active ? (active.cancelAt === null && playTick < active.contact ? active.kind : 'recover')
      : speed < 0.08 ? 'idle' : Math.abs(angular) > 1.5 ? 'turn' : speed < 2.4 ? 'walk' : speed < 5.5 ? 'run' : 'sprint'
    const old = interaction.motions[p.id], selected = ANIMATION_STATES.indexOf(state)
    const weights = old.weights.map((v, i) => v + ((i === selected ? 1 : 0) - v) * 0.22)
    interaction.motions[p.id] = { state, weights, phase: old.phase + Math.hypot(b.x - prior.x, b.z - prior.z) * 2.7, speed, turn: angular }
  }
  return precise({ interaction, bodies, holder, ball, controlledId, events })
}

/** Unimpeded receiving window from the same fixed-step gravity/drag/friction rules. */
export function arrivalWindow(distance:number,speed:number){
 let travelled=0,y=.11,vy=.6,enter=0
 for(let tick=1;tick<=600;tick++){
  travelled+=speed/60;y+=vy/60;vy-=9.81/60
  if(y<=.11){y=.11;vy=Math.abs(vy)>.8?-vy*.42:0;speed=Math.max(0,speed-3/60)}else speed*=.9975
  if(!enter&&travelled>=distance-.6)enter=tick
  if(travelled>=distance+.6)return {enter,exit:tick+1}
  if(speed===0)break
 }
 return {enter,exit:600}
}

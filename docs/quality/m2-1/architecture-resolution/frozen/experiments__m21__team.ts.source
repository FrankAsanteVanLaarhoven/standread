import { stepBody } from './motor.ts'
import { stepInteraction } from './interaction.ts'
import { createSimulation, M13_RULES, NEUTRAL_INPUT, stateHash, type SimulationState, type SimulationInput } from '../../lib/league/simulation.ts'
import {pursuitTarget,avoidWish,chooseReceiver,LIMIT_X,LIMIT_Z} from './tactics.ts'
import { z } from 'zod'

export const TEAM_RULES = 'standread-experimental-m2.1-fixed60-v3' as const
export const CONFIG = { hz: 60, formation: '4-4-2', passPeriod: 120, realistic: true } as const
export type TeamState = { rulesVersion: typeof TEAM_RULES; seed: number; config: typeof CONFIG; simulation: SimulationState }
export type Role = 'GK' | 'D' | 'M' | 'F'
export const FORMATION: readonly { x: number; z: number; role: Role }[] = [
  {x:0,z:49,role:'GK'}, ...[-23,-8,8,23].map(x=>({x,z:32,role:'D' as const})),
  ...[-23,-8,8,23].map(x=>({x,z:15,role:'M' as const})), ...[-9,9].map(x=>({x,z:3,role:'F' as const})),
]
export function createTeamSimulation(seed: number): TeamState {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('Seed must be uint32')
  const players = (['home','away'] as const).flatMap(side => FORMATION.map((a,i)=>({
    id:`${side}-${i}`,side,body:{x:side==='home'?a.x:-a.x,z:side==='home'?a.z:-a.z,vx:0,vz:0,yaw:side==='home'?0:Math.PI},
  })))
  const simulation = createSimulation({players,controlledId:'home-9',holder:{id:'home-9',side:'home'},ball:{x:-9,y:0.11,z:3}},seed,M13_RULES)
  return {rulesVersion:TEAM_RULES,seed,config:{...CONFIG},simulation}
}

/** One motor step for each body, then one existing interaction adjudication for all 22.
 * Only an away holder relabels sides for passing; loose balls use canonical home-first claims.
 * Canonical sides are restored by ID; coordinates and setup array order never change.
 * Experimental v3 uses geometric eligibility, pressure-aware targets and converged separation.
 * No score, offside, fouls, throw-ins, substitutions or keeper catching are added.
 */
export function stepTeamSimulation(state: TeamState): TeamState {
  if (state.rulesVersion !== TEAM_RULES || state.simulation.rulesVersion !== M13_RULES || state.seed !== state.simulation.seed || Object.keys(state.config).length!==Object.keys(CONFIG).length || Object.entries(CONFIG).some(([key,value])=>state.config[key as keyof typeof CONFIG]!==value)) throw new Error('Experimental identity mismatch')
  const s=state.simulation, tick=s.tick+1
  const chasers = (['home','away'] as const).map(side => s.setup.players
    .filter(p=>p.side===side && !p.id.endsWith('-0'))
    .reduce((best,p)=>Math.hypot(s.bodies[p.id].x-s.ball.x,s.bodies[p.id].z-s.ball.z)<Math.hypot(s.bodies[best.id].x-s.ball.x,s.bodies[best.id].z-s.ball.z)?p:best).id)
  const bodies = Object.fromEntries(s.setup.players.map((p,i)=>{
    const b=s.bodies[p.id], a=FORMATION[i%11], sign=p.side==='home'?1:-1
    const phase=((state.seed + i*17)%31-15)/100
    const keeper=a.role==='GK'
    let tx=keeper?Math.max(-3,Math.min(3,s.ball.x*0.45)):sign*a.x + Math.max(-3,Math.min(3,s.ball.x*0.08))+phase
    let tz=keeper?sign*a.z:sign*a.z+Math.max(-5,Math.min(5,s.ball.z*0.08))-sign*1.5
    if (!keeper) {
      if (s.holder?.id===p.id) { tx=b.x; tz=b.z-sign*8 }
      else if (s.holder?.side!==p.side && chasers.includes(p.id)) { const target=pursuitTarget(s,p.id);tx=target.x;tz=target.z }
      else if (s.holder?.side===p.side) { tz-=sign*4 }
      tx=Math.max(-LIMIT_X,Math.min(LIMIT_X,tx));tz=Math.max(-LIMIT_Z,Math.min(LIMIT_Z,tz))
    }
    const wish=keeper?{x:(tx-b.x)*.5,z:(tz-b.z)*.5}:avoidWish(s.bodies,p.id,(tx-b.x)*.5,(tz-b.z)*.5)
    return [p.id,stepBody(b,wish.x,wish.z,false,1 / 60,!keeper)]
  }))
  // A loose ball must retain canonical home-first equal-distance claim priority.
  // Pending kicks with no holder cancel inside the shared interaction.
  const actor=s.holder?.id ?? s.setup.players.find(p=>p.side==='home')!.id
  const swap=s.holder?.side==='away'
  const view={...s.setup,players:s.setup.players.map(p=>({...p,side:swap?(p.side==='home'?'away':'home'):p.side}))}
  const holder=s.holder?{...s.holder,side:swap?(s.holder.side==='home'?'away':'home') as 'home'|'away':s.holder.side}:null
  const target=chooseReceiver(s,actor,bodies)
  const input: SimulationInput={...NEUTRAL_INPUT,passTargetId:tick%CONFIG.passPeriod===1?target:null}
  const result=stepInteraction({previous:s.interaction!,setup:view,bodies,before:s.bodies,holder,ball:s.ball,controlledId:actor,input,previousInput:s.previousInput,tick,playTick:s.playTicks+1})
  const canonicalHolder=result.holder?{id:result.holder.id,side:s.setup.players.find(p=>p.id===result.holder!.id)!.side}:null
  return {...state,config:{...state.config},simulation:{...s,...result,setup:structuredClone(s.setup),holder:canonicalHolder,tick,playTicks:s.playTicks+1,previousInput:input}}
}

export type TeamClock = {state:TeamState; pending:number}
export function advanceTeamClock(clock:TeamClock, elapsed:number, budget=600):TeamClock {
  if (!Number.isFinite(elapsed)||elapsed<0||!Number.isSafeInteger(budget)||budget<1) throw new Error('Invalid clock input')
  let pending=clock.pending+elapsed, state=clock.state, count=0
  while(pending+1e-10>=1/60 && count++<budget){state=stepTeamSimulation(state);pending=Math.max(0,pending-1/60)}
  return {state,pending}
}
const hash=z.string().regex(/^[a-f0-9]{8}$/)
const replaySchema=z.object({rulesVersion:z.literal(TEAM_RULES),seed:z.number().int().min(0).max(0xffffffff),config:z.object({hz:z.literal(60),formation:z.literal('4-4-2'),passPeriod:z.literal(120),realistic:z.literal(true)}).strict(),initialStateHash:hash,inputs:z.array(z.object({tick:z.number().int().min(1),mode:z.literal('automatic')}).strict()).max(36000),finalStateHash:hash,trajectoryHash:hash}).strict()
export function recordTeamReplay(seed:number,ticks:number){
  if(!Number.isSafeInteger(ticks)||ticks<0||ticks>36000)throw new Error('Replay bounded to 36000 ticks')
  let state=createTeamSimulation(seed),trajectoryHash=stateHash(state)
  const initialStateHash=trajectoryHash,inputs=[]
  for(let tick=1;tick<=ticks;tick++){inputs.push({tick,mode:'automatic' as const});state=stepTeamSimulation(state);trajectoryHash=stateHash([trajectoryHash,inputs[tick-1],stateHash(state)])}
  return {rulesVersion:TEAM_RULES,seed,config:{...CONFIG},initialStateHash,inputs,finalStateHash:stateHash(state),trajectoryHash}
}
export function replayTeamSimulation(raw:unknown){
  const r=replaySchema.parse(raw)
  const expected=recordTeamReplay(r.seed,r.inputs.length)
  if(stateHash(r)!==stateHash(expected))throw new Error('Replay identity or trajectory mismatch')
  let state=createTeamSimulation(r.seed)
  for(const _ of r.inputs)state=stepTeamSimulation(state)
  return state
}

import type {Body} from './motor.ts'
import {HALF_WIDTH,HALF_LENGTH} from './laws.ts'
import type {SimulationState} from './simulation.ts'
export const LIMIT_X=HALF_WIDTH-.32, LIMIT_Z=HALF_LENGTH-.32
const clamp=(v:number,limit:number)=>Math.max(-limit,Math.min(limit,v))
export function pursuitTarget(s:SimulationState,id:string){
 const b=s.bodies[id],v=s.interaction!.velocity
 const horizon=Math.min(1,Math.hypot(b.x-s.ball.x,b.z-s.ball.z)/4.8)
 return {x:clamp(s.ball.x+v.x*horizon*.5,LIMIT_X),z:clamp(s.ball.z+v.z*horizon*.5,LIMIT_Z)}
}
export function avoidWish(bodies:Readonly<Record<string,Body>>,id:string,x:number,z:number){
 const b=bodies[id]
 let ax=0,az=0
 for(const [other,p] of Object.entries(bodies)){
  if(other===id)continue
  const dx=b.x-p.x,dz=b.z-p.z,d=Math.hypot(dx,dz)
  if(d>=1.2||d===0)continue
  const gain=(1.2-d)*.45
  ax+=dx/d*gain;az+=dz/d*gain
 }
 return {x:x+ax,z:z+az}
}
export function scoreReceivers(s:SimulationState,actor:string,bodies:Record<string,Body>){
 const side=s.setup.players.find(p=>p.id===actor)!.side,origin=bodies[actor],sign=side==='home'?1:-1
 const rivals=s.setup.players.filter(p=>p.side!==side).map(p=>bodies[p.id])
 return s.setup.players.filter(p=>p.side===side&&p.id!==actor&&(s.team?.roles[p.id]??'M')!=='GK').map(p=>{
  const target=bodies[p.id],dx=target.x-origin.x,dz=target.z-origin.z,distance=Math.hypot(dx,dz)
  let pressure=Infinity,lane=Infinity
  for(const rival of rivals){
   pressure=Math.min(pressure,Math.hypot(rival.x-target.x,rival.z-target.z))
   const t=distance?Math.max(0,Math.min(1,((rival.x-origin.x)*dx+(rival.z-origin.z)*dz)/(distance*distance))):0
   lane=Math.min(lane,Math.hypot(rival.x-origin.x-t*dx,rival.z-origin.z-t*dz))
  }
  const space=Math.min(6,pressure),progress=-sign*dz
  const viable=distance>=1.5&&distance<=35&&pressure>=1.2&&lane>=.8
  const score=space+Math.min(4,lane)*.7+progress*.08-distance*.03
  return {id:p.id,pressure,lane,space,progress,distance,viable,score}
 })
}
export function chooseReceiver(s:SimulationState,actor:string,bodies:Record<string,Body>){
 const candidates=scoreReceivers(s,actor,bodies).filter(p=>p.viable)
 let best:typeof candidates[number]|undefined
 for(const p of candidates)if(!best||p.score>best.score)best=p
 return best?.id??null
}

import type {ActorIntent} from './team-contract.ts'
import {NEUTRAL_INPUT,type SimulationInput} from './simulation.ts'
export function resolveTeamIntents(s:SimulationState,input:SimulationInput):ActorIntent[]{
 const team=s.team!
 const chasers=(['home','away'] as const).map(side=>s.setup.players.filter(p=>p.side===side&&team.roles[p.id]!=='GK').reduce((best,p)=>Math.hypot(s.bodies[p.id].x-s.ball.x,s.bodies[p.id].z-s.ball.z)<Math.hypot(s.bodies[best.id].x-s.ball.x,s.bodies[best.id].z-s.ball.z)?p:best).id)
 const receivingId=s.interaction?.kick&&s.holder&&s.interaction.kick.playerId===s.holder.id?s.interaction?.kick?.targetId:(!s.holder&&s.interaction?.receiving&&s.playTicks+1<=s.interaction.receiving.until?s.interaction.receiving.id:null)
 const ordinal={home:0,away:0}
 return s.setup.players.map(p=>{
  const b=s.bodies[p.id],a=p.body,sign=p.side==='home'?1:-1,keeper=team.roles[p.id]==='GK',phase=sign*((s.seed+ordinal[p.side]++*17)%31-15)/100
  let tx=keeper?Math.max(-3,Math.min(3,s.ball.x*.45)):a.x+Math.max(-3,Math.min(3,s.ball.x*.08))+phase
  let tz=keeper?a.z:a.z+Math.max(-5,Math.min(5,s.ball.z*.08))-sign*1.5
  if(!keeper){if(s.holder?.id===p.id){tx=b.x;tz=b.z-sign*8}else if(s.holder?.side!==p.side&&chasers.includes(p.id)){const target=pursuitTarget(s,p.id);tx=target.x;tz=target.z}else if(s.holder?.side===p.side)tz-=sign*4}
  tx=Math.max(-LIMIT_X,Math.min(LIMIT_X,tx));tz=Math.max(-LIMIT_Z,Math.min(LIMIT_Z,tz))
  let wish=keeper?{x:(tx-b.x)*.5,z:(tz-b.z)*.5}:avoidWish(s.bodies,p.id,(tx-b.x)*.5,(tz-b.z)*.5)
  if(p.id===receivingId)wish={x:0,z:0}
  if(team.control==='neutral'||(team.activeIds&&!team.activeIds.includes(p.id)))wish={x:0,z:0}
  const human=team.control!=='automatic'&&p.id===s.controlledId
  const normalized=human?input:NEUTRAL_INPUT
  const length=Math.max(1,Math.hypot(wish.x,wish.z))
  return {id:p.id,x:human?input.x:wish.x/length,z:human?input.z:wish.z/length,sprint:human&&input.sprint,shoot:human&&normalized.shoot,passTargetId:human?normalized.passTargetId:(team.control!=='neutral'&&!input.selectId&&(!team.activeIds||team.activeIds.includes(p.id))&&p.id===s.holder?.id&&(s.playTicks+1)%120===1?chooseReceiver(s,p.id,s.bodies):null)}
 })
}

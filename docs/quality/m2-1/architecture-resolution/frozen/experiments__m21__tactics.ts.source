import type {Body} from './motor.ts'
import {HALF_WIDTH,HALF_LENGTH} from '../../lib/league/laws.ts'
import type {SimulationState} from '../../lib/league/simulation.ts'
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
/** Stable projection in canonical player order; early exit makes sparse starts cheap. */
export function resolveSeparation(bodies:Record<string,Body>,ids:readonly string[]){
 for(const id of ids){bodies[id].x=clamp(bodies[id].x,LIMIT_X);bodies[id].z=clamp(bodies[id].z,LIMIT_Z)}
 // A singular full-squad pile-up has no meaningful pair normals. Seed a
 // compact canonical lattice inside the pitch before relaxation; unlike a
 // collinear push chain, it has a bounded footprint even at a corner.
 if(ids.length>=3){
  const first=bodies[ids[0]]
  if(ids.every(id=>Math.hypot(bodies[id].x-first.x,bodies[id].z-first.z)<.05)){
   const spacing=.6400002,columns=Math.ceil(Math.sqrt(ids.length)),rows=Math.ceil(ids.length/columns)
   const cx=clamp(ids.reduce((sum,id)=>sum+bodies[id].x,0)/ids.length,LIMIT_X-(columns-1)*spacing/2)
   const cz=clamp(ids.reduce((sum,id)=>sum+bodies[id].z,0)/ids.length,LIMIT_Z-(rows-1)*spacing/2)
   ids.forEach((id,i)=>{bodies[id].x=cx+(i%columns-(columns-1)/2)*spacing;bodies[id].z=cz+(Math.floor(i/columns)-(rows-1)/2)*spacing})
  }
 }
 for(let iteration=0;iteration<512;iteration++){
  let penetration=0
  for(let a=0;a<ids.length;a++)for(let b=a+1;b<ids.length;b++){
   const p=bodies[ids[a]],q=bodies[ids[b]],dx=q.x-p.x,dz=q.z-p.z,d=Math.hypot(dx,dz)
   if(d>=.6400002)continue
   penetration=Math.max(penetration,.6400002-d)
   const angle=(a*31+b*17)*2.399963229728653
   const nx=d>.01?dx/d:Math.cos(angle),nz=d>.01?dz/d:Math.sin(angle),correction=(.6400002-d)/2
   p.x=clamp(p.x-nx*correction,LIMIT_X);p.z=clamp(p.z-nz*correction,LIMIT_Z)
   q.x=clamp(q.x+nx*correction,LIMIT_X);q.z=clamp(q.z+nz*correction,LIMIT_Z)
   const closing=(q.vx-p.vx)*nx+(q.vz-p.vz)*nz
   if(closing<0){p.vx+=closing*nx/2;p.vz+=closing*nz/2;q.vx-=closing*nx/2;q.vz-=closing*nz/2}
  }
  if(penetration<1e-8)break
 }
}
export function scoreReceivers(s:SimulationState,actor:string,bodies:Record<string,Body>){
 const side=s.setup.players.find(p=>p.id===actor)!.side,origin=bodies[actor],sign=side==='home'?1:-1
 const rivals=s.setup.players.filter(p=>p.side!==side).map(p=>bodies[p.id])
 return s.setup.players.filter(p=>p.side===side&&p.id!==actor&&!p.id.endsWith('-0')).map(p=>{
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

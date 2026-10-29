import {writeFileSync} from 'node:fs'
import {createTeamSimulation,stepTeamSimulation} from './team.baseline.ts'
import {footContact} from '../../lib/league/football-interaction.ts'
const traces=[]
for(const seed of [4,42,43]){
 let state=createTeamSimulation(seed)
 const transitions=[],samples=[]
 for(let tick=1;tick<=1800;tick++){
  const before=state.simulation;state=stepTeamSimulation(state);const after=state.simulation
  if(before.holder?.id!==after.holder?.id||after.events.length){
   const candidate=before.holder?footContact(after.bodies[before.holder.id]):after.ball
   transitions.push({tick,from:before.holder,to:after.holder,ballBefore:before.ball,ballAfter:after.ball,candidate,events:after.events,nearby:after.setup.players.map(p=>({id:p.id,side:p.side,...after.bodies[p.id],distance:Math.hypot(after.bodies[p.id].x-candidate.x,after.bodies[p.id].z-candidate.z)})).filter(p=>p.distance<1.4)})
  }
  if(tick%60===0){
   const nearest=after.setup.players.filter(p=>!p.id.endsWith('-0')).map(p=>({id:p.id,body:after.bodies[p.id],distance:Math.hypot(after.bodies[p.id].x-after.ball.x,after.bodies[p.id].z-after.ball.z)})).sort((a,b)=>a.distance-b.distance)[0]
   samples.push({tick,holder:after.holder,ball:after.ball,velocity:after.interaction!.velocity,nearest,clampedChaseTarget:{x:Math.max(-30,Math.min(30,after.ball.x)),z:Math.max(-48,Math.min(48,after.ball.z))},separationFromClampedTarget:Math.hypot(after.ball.x-Math.max(-30,Math.min(30,after.ball.x)),after.ball.z-Math.max(-48,Math.min(48,after.ball.z)))})
  }
 }
 traces.push({seed,transitions,samples})
}
const passing=[]
for(const side of ['home','away'] as const){
 const s=createTeamSimulation(42);s.simulation.holder={id:`${side}-9`,side};s.simulation.ball=footContact(s.simulation.bodies[`${side}-9`])
 const clear=stepTeamSimulation(s).simulation.interaction!.kick!,marked=structuredClone(s),receiver=marked.simulation.bodies[clear.targetId!]
 marked.simulation.bodies[`${side==='home'?'away':'home'}-1`]={...receiver,x:receiver.x+.7}
 passing.push({side,clear,marked:stepTeamSimulation(marked).simulation.interaction!.kick,selector:'teammates[(floor(tick/120)+seed)%teammates.length]; no geometry input'})
}
let crowded=createTeamSimulation(42)
for(const p of crowded.simulation.setup.players)crowded.simulation.bodies[p.id]={...crowded.simulation.bodies[p.id],x:0,z:0}
crowded.simulation.holder=null;crowded.simulation.ball={x:0,y:.11,z:0}
const dense=[]
for(let tick=1;tick<=10;tick++){
 crowded=stepTeamSimulation(crowded);const entries=Object.entries(crowded.simulation.bodies),overlaps=[]
 for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length;j++){
  const [a,p]=entries[i],[b,q]=entries[j],distance=Math.hypot(p.x-q.x,p.z-q.z)
  if(distance<.64-1e-6)overlaps.push({a,b,distance})
 }
 dense.push({tick,overlaps,bodies:crowded.simulation.bodies})
}
writeFileSync('docs/quality/m2-1/remediation/traces-before.json',JSON.stringify({traces,passing,dense},null,2)+'\n')
console.log(JSON.stringify({seeds:traces.map(t=>({seed:t.seed,final:t.samples.at(-1),firstTransitions:t.transitions.slice(0,3),lateTransitions:t.transitions.slice(-3)})),passing,dense:dense.map(t=>({tick:t.tick,overlaps:t.overlaps.length,min:Math.min(...t.overlaps.map(p=>p.distance))}))},null,2))

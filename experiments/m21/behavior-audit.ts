// Frozen v2 diagnostic; current-v3 results use behavior-remediation.ts.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {createTeamSimulation,stepTeamSimulation,advanceTeamClock,FORMATION} from './team.baseline.ts'
import {stateHash} from '../../lib/league/simulation.ts'
import {footContact} from '../../lib/league/football-interaction.ts'

// Diagnostic evidence, not a tactical acceptance suite. No production rules change.
const runs=[]
for(const seed of [4,42,43]){
 let state=createTeamSimulation(seed),minSeparation=Infinity,overlapTicks=0,sideChanges=0,claims=0
 const travel=Object.fromEntries(state.simulation.setup.players.map(p=>[p.id,0]))
 const events:Record<string,number>={},heldTicks={home:0,away:0,loose:0}
 let lastSide=state.simulation.holder?.side
 let maxAnchorError=0,maxKeeperLateral=0,maxKeeperDepthError=0
 for(let tick=1;tick<=1800;tick++){
  const previous=state;state=stepTeamSimulation(state)
  const s=state.simulation,players=s.setup.players
  for(const [i,p] of players.entries()){
   const b=s.bodies[p.id],old=previous.simulation.bodies[p.id],a=FORMATION[i%11],sign=p.side==='home'?1:-1
   assert.ok(Object.values(b).every(Number.isFinite));travel[p.id]+=Math.hypot(b.x-old.x,b.z-old.z)
   if(a.role==='GK'){maxKeeperLateral=Math.max(maxKeeperLateral,Math.abs(b.x));maxKeeperDepthError=Math.max(maxKeeperDepthError,Math.abs(b.z-sign*49))}
   else maxAnchorError=Math.max(maxAnchorError,Math.hypot(b.x-sign*a.x,b.z-sign*a.z))
  }
  let minimum=Infinity
  for(let i=0;i<players.length;i++)for(let j=i+1;j<players.length;j++){
   const a=s.bodies[players[i].id],b=s.bodies[players[j].id]
   minimum=Math.min(minimum,Math.hypot(a.x-b.x,a.z-b.z))
  }
  minSeparation=Math.min(minSeparation,minimum);if(minimum<.64-1e-6)overlapTicks++
  heldTicks[s.holder?.side??'loose']++
  if(s.holder){assert.equal(s.holder.side,players.find(p=>p.id===s.holder!.id)!.side);if(!previous.simulation.holder)claims++;if(lastSide&&lastSide!==s.holder.side)sideChanges++;lastSide=s.holder.side}
  for(const event of s.events)events[event.kind]=(events[event.kind]??0)+1
 }
 assert.ok(Object.values(travel).every(distance=>distance>.01))
 runs.push({seed,ticks:1800,seconds:30,minSeparation,overlapTicks,sideChanges,claims,heldTicks,events,travel,maxAnchorError,maxKeeperLateral,maxKeeperDepthError,finalHash:stateHash(state)})
}
// Same carrier and seed, but the selected receiver is tightly marked. Choice is
// observed at windup, before interception/contact physics; this isolates policy.
const passing=[]
for(const side of ['home','away'] as const){
 const clear=createTeamSimulation(42),actor=`${side}-9`
 clear.simulation.holder={id:actor,side};clear.simulation.ball=footContact(clear.simulation.bodies[actor])
 const first=stepTeamSimulation(clear).simulation.interaction!.kick
 assert.ok(first?.targetId)
 const marked=structuredClone(clear),target=marked.simulation.bodies[first.targetId]
 const opponent=`${side==='home'?'away':'home'}-1`
 marked.simulation.bodies[opponent]={...target,x:target.x+.7}
 const second=stepTeamSimulation(marked).simulation.interaction!.kick
 assert.ok(second);assert.equal(second.targetId,first.targetId)
 passing.push({side,actor,clearTarget:first.targetId,markedTarget:second.targetId,markingDistance:.7,pressureChangesChoice:false})
}
// Dense pile-up is a fault scenario, not an ordinary formation start.
let crowded=createTeamSimulation(42)
for(const p of crowded.simulation.setup.players)crowded.simulation.bodies[p.id]={...crowded.simulation.bodies[p.id],x:0,z:0}
crowded.simulation.holder=null;crowded.simulation.ball={x:0,y:.11,z:0}
crowded=stepTeamSimulation(crowded)
let crowdedMinimum=Infinity
const bodies=Object.values(crowded.simulation.bodies)
for(let i=0;i<bodies.length;i++)for(let j=i+1;j<bodies.length;j++)crowdedMinimum=Math.min(crowdedMinimum,Math.hypot(bodies[i].x-bodies[j].x,bodies[i].z-bodies[j].z))
// Longer intermediate-state comparisons than the original 180-tick coverage.
const replay=[]
for(const seed of [4,42,43]){
 let state=createTeamSimulation(seed);const expected=[]
 for(let tick=0;tick<600;tick++){state=stepTeamSimulation(state);expected.push(stateHash(state))}
 for(const schedule of [[1/30],[1/60],[1/144],[.004,.031,.009,.072]]){
  let clock={state:createTeamSimulation(seed),pending:0},elapsed=0,index=0;const actual=[]
  while(elapsed<10-1e-10){const delta=Math.min(schedule[index++%schedule.length],10-elapsed);elapsed+=delta
   const tick=clock.state.simulation.tick;clock=advanceTeamClock(clock,delta,1)
   if(clock.state.simulation.tick!==tick)actual.push(stateHash(clock.state))
   while(clock.pending+1e-10>=1/60){clock=advanceTeamClock(clock,0,1);actual.push(stateHash(clock.state))}
  }
  assert.deepEqual(actual,expected)
 }
 replay.push({seed,ticks:600,schedules:4,allIntermediateHashesMatch:true,finalHash:expected.at(-1)})
}
const sourceHash=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex')
const report={classification:'Local diagnostic only; tactical design acceptance remains HOLD',generatedAt:new Date().toISOString(),sources:Object.fromEntries(['experiments/m21/team.baseline.ts','experiments/m21/behavior-audit.ts','lib/league/football-interaction.ts','lib/league/possession.ts'].map(p=>[p,sourceHash(p)])),runs,passing,crowded:{players:22,steps:1,minSeparation:crowdedMinimum,requiredDiskDiameter:.64},replay,limitations:['No new browser execution or GPU measurements','No independent reviewer used for this audit','No production integration or rules changes','Keeper tracking is measured; saves/catching and shot threat decisions are unimplemented','Maximum anchor error includes designated chasers and carriers; it is not by itself formation failure','No tactical pass-rate, match-law or real-football acceptance claim']}
writeFileSync('docs/quality/m2-1/behavior-audit.json',JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify(report,null,2))

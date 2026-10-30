import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createTeamSimulation,stepTeamSimulation,advanceTeamClock,recordTeamReplay,replayTeamSimulation,FORMATION,TEAM_RULES} from './team.baseline.ts'
import {stateHash,NEUTRAL_INPUT} from '../../lib/league/simulation.ts'
import {stepBody} from '../../lib/league/motor.ts'
import {stepInteraction,footContact} from '../../lib/league/football-interaction.ts'
function run(s= createTeamSimulation(42),n=60){for(let i=0;i<n;i++)s=stepTeamSimulation(s);return s}
function freeze(o:unknown){if(o&&typeof o==='object'){Object.freeze(o);Object.values(o).forEach(freeze)}return o}
test('clone immutability and 22 active canonical formation roles',()=>{
 const s=createTeamSimulation(42),copy=structuredClone(s);freeze(s);const next=run(s)
 assert.deepEqual(s,copy);assert.equal(Object.keys(next.simulation.bodies).length,22)
 for(const side of ['home','away']){
  assert.equal(s.simulation.setup.players.filter(p=>p.side===side).length,11)
  for(const p of s.simulation.setup.players.filter(p=>p.side===side))assert.notDeepEqual(next.simulation.bodies[p.id],s.simulation.bodies[p.id])
 }
 assert.deepEqual(FORMATION.reduce((a,p)=>(a[p.role]=(a[p.role]??0)+1,a),{} as Record<string,number>),{GK:1,D:4,M:4,F:2})
 assert.equal(s.rulesVersion,TEAM_RULES);assert.notEqual(s.rulesVersion,s.simulation.rulesVersion)
 assert.deepEqual(next.simulation.setup,s.simulation.setup)
})
test('axis orientation approaches shifted anchors for both sides',()=>{
 const s=createTeamSimulation(7);s.simulation.holder=null;s.simulation.ball={x:20,y:0.11,z:0}
 const next=run(s,120)
 assert.ok(next.simulation.bodies['home-2'].x>s.simulation.bodies['home-2'].x)
 assert.ok(next.simulation.bodies['home-2'].z<s.simulation.bodies['home-2'].z)
 assert.ok(next.simulation.bodies['away-2'].z>s.simulation.bodies['away-2'].z)
})
test('keeper lateral tracking bounds and no teleport',()=>{
 let s=createTeamSimulation(42);s.simulation.holder=null;s.simulation.ball.x=28
 for(let i=0;i<360;i++){
  const next=stepTeamSimulation(s)
  for(const id of ['home-0','away-0']){
   const b=next.simulation.bodies[id],old=s.simulation.bodies[id]
   assert.ok(Math.abs(b.x)<=3.1);assert.ok(Math.abs(b.z-old.z)<1e-8)
   assert.ok(Math.hypot(b.x-old.x,b.z-old.z)<=7.6/60+1e-8)
  }s=next
 }
 assert.ok(s.simulation.bodies['home-0'].x>0.1);assert.ok(s.simulation.bodies['away-0'].x>0.1)
})
test('both sides held pass one contact matches interaction authority',()=>{
 for(const side of ['home','away'] as const){
  let s=createTeamSimulation(42);const actor=`${side}-9`
  s.simulation.holder={id:actor,side};s.simulation.ball=footContact(s.simulation.bodies[actor])
  let contacts=0,starts=0
  for(let i=0;i<40;i++){
   s=stepTeamSimulation(s);contacts+=s.simulation.events.filter(e=>e.kind==='contact').length;starts+=s.simulation.events.filter(e=>e.kind==='kick-start').length
   if(s.simulation.holder)assert.equal(s.simulation.holder.side,s.simulation.setup.players.find(p=>p.id===s.simulation.holder!.id)!.side)
  }
  assert.equal(starts,1);assert.equal(contacts,1);assert.equal(s.simulation.interaction!.lastContact!.playerId,actor)
 }
 // Held button edge behavior belongs to shared interaction, not a second kick scheduler.
 const s=createTeamSimulation(2).simulation,input={...NEUTRAL_INPUT,passTargetId:'home-10'}
 let interaction=s.interaction!,ball=s.ball,holder=s.holder,count=0
 for(let tick=1;tick<=80;tick++){
  const r=stepInteraction({previous:interaction,setup:s.setup,bodies:structuredClone(s.bodies),before:s.bodies,holder,ball,controlledId:'home-9',input,previousInput:tick===1?{...NEUTRAL_INPUT}:input,tick,playTick:tick})
  interaction=r.interaction;ball=r.ball;holder=r.holder;count+=r.events.filter(e=>e.kind==='contact').length
 }assert.equal(count,1)
})
test('30 60 144 jitter frame schedules retain every tick trajectory',()=>{
 const expected=[];let s=createTeamSimulation(42)
 for(let i=0;i<180;i++){s=stepTeamSimulation(s);expected.push(stateHash(s))}
 for(const schedule of [[1/30],[1/60],[1/144],[0.004,0.031,0.009,0.072]]){
  let clock={state:createTeamSimulation(42),pending:0},index=0,elapsed=0;const actual=[]
  while(elapsed<3-1e-10){const delta=Math.min(schedule[index++%schedule.length],3-elapsed);elapsed+=delta
   // Budget 1 permits observing each intermediate tick while retaining catch-up debt.
   clock=advanceTeamClock(clock,delta,1);if(clock.state.simulation.tick>actual.length)actual.push(stateHash(clock.state))
   while(clock.pending+1e-10>=1/60){clock=advanceTeamClock(clock,0,1);actual.push(stateHash(clock.state))}
  }assert.deepEqual(actual,expected)
 }
})
test('seed identity replay rejects malformed and tampered inputs rules config',()=>{
 const r=recordTeamReplay(42,30)
 assert.equal(stateHash(replayTeamSimulation(JSON.parse(JSON.stringify(r)))),r.finalStateHash)
 assert.notEqual(stateHash(createTeamSimulation(42)),stateHash(createTeamSimulation(43)))
 for(const patch of [{seed:43},{seed:undefined},{rulesVersion:'standread-football-m1.3-v2'},{config:{...r.config,hz:30}},{extra:1},{inputs:[{tick:2,mode:'automatic'}]},{inputs:[{tick:1,mode:'manual'}]},{finalStateHash:'00000000'},{initialStateHash:'00000000'},{trajectoryHash:'00000000'}])assert.throws(()=>replayTeamSimulation({...r,...patch}))
 assert.throws(()=>createTeamSimulation(NaN));assert.throws(()=>recordTeamReplay(1,36001))
})
test('contacts rules authority once all22 no postmovement',()=>{
 const source=readFileSync(new URL('./team.baseline.ts',import.meta.url),'utf8')
 const s=createTeamSimulation(42);s.simulation.bodies['home-1']={...s.simulation.bodies['home-2']}
 const n=stepTeamSimulation(s)
 assert.ok(Math.hypot(n.simulation.bodies['home-1'].x-n.simulation.bodies['home-2'].x,n.simulation.bodies['home-1'].z-n.simulation.bodies['home-2'].z)>=0.639999)
 // Independent direct composition oracle: reconstruct the same wishes, then call shared rules.
 const bodies=Object.fromEntries(s.simulation.setup.players.map((p,i)=>{
  const b=s.simulation.bodies[p.id],a=FORMATION[i%11],sign=p.side==='home'?1:-1,phase=((s.seed+i*17)%31-15)/100
  let x=a.role==='GK'?Math.max(-3,Math.min(3,s.simulation.ball.x*.45)):sign*a.x+Math.max(-3,Math.min(3,s.simulation.ball.x*.08))+phase
  let z=a.role==='GK'?sign*a.z:sign*a.z+Math.max(-5,Math.min(5,s.simulation.ball.z*.08))-sign*1.5
  if(a.role!=='GK'){
   if(p.id==='home-9'){x=b.x;z=b.z-8}
   else if(p.id==='away-10'){x=s.simulation.ball.x;z=s.simulation.ball.z}
   else if(p.side==='home')z-=4
   x=Math.max(-30,Math.min(30,x));z=Math.max(-48,Math.min(48,z))
  }
  return [p.id,stepBody(b,(x-b.x)*.5,(z-b.z)*.5,false,1/60,a.role!=='GK')]
 }))
 const target=s.simulation.setup.players.filter(p=>p.side==='home'&&p.id!=='home-9'&&!p.id.endsWith('-0'))[42%9].id
 const direct=stepInteraction({previous:s.simulation.interaction!,setup:s.simulation.setup,bodies,before:s.simulation.bodies,holder:s.simulation.holder,ball:s.simulation.ball,controlledId:'home-9',input:{...NEUTRAL_INPUT,passTargetId:target},previousInput:s.simulation.previousInput,tick:1,playTick:1})
 assert.deepEqual(n.simulation.bodies,direct.bodies);assert.deepEqual(n.simulation.ball,direct.ball);assert.deepEqual(n.simulation.events,direct.events)
 assert.equal((source.match(/stepInteraction\(\{/g)||[]).length,1)
 assert.equal((source.match(/stepBody\(/g)||[]).length,1)
 assert.doesNotMatch(source,/stepSimulation\(/)

})

test('closest outfielders contest free ball and carrier advances goalward',()=>{
 let s=createTeamSimulation(4);s.simulation.holder=null;s.simulation.ball={x:0,y:0.11,z:0}
 const distance=(s:ReturnType<typeof createTeamSimulation>,id:string)=>Math.hypot(s.simulation.bodies[id].x,s.simulation.bodies[id].z)
 const n=run(s,60)
 for(const id of ['home-9','away-9'])assert.ok(distance(n,id)<distance(s,id))
 for(const side of ['home','away'] as const){s=createTeamSimulation(4);s.simulation.tick=2;s.simulation.playTicks=2;s.simulation.holder={id:`${side}-9`,side};s.simulation.ball=footContact(s.simulation.bodies[`${side}-9`]);const n=run(s,30);assert.ok((n.simulation.bodies[`${side}-9`].z-s.simulation.bodies[`${side}-9`].z)*(side==='home'?-1:1)>0)}
})
test('away boundary restores canonical sides on opponent turnover and free claim',()=>{
 for(const mode of ['turnover','free']){
  const s=createTeamSimulation(42),actor='away-9',rival='home-4'
  s.simulation.tick=2;s.simulation.playTicks=2
  const body=s.simulation.bodies[actor]
  const foot=footContact(body)
  s.simulation.holder=mode==='free'?null:{id:actor,side:'away'}
  s.simulation.controlledId=actor;s.simulation.ball=foot
  s.simulation.bodies[rival]={...body,x:foot.x,z:foot.z}
  const n=stepTeamSimulation(s)
  assert.deepEqual(n.simulation.setup,s.simulation.setup)
  assert.ok(n.simulation.holder)
  assert.equal(n.simulation.holder!.side,'home')
  assert.equal(n.simulation.holder!.id,rival)
 }
})
test('step rejects seed config and rules identity faults; clock bounded debt',()=>{
 const original=createTeamSimulation(42)
 for(const patch of [
  {seed:43},{config:{...original.config,hz:30}},{config:{...original.config,extra:1}},
  {rulesVersion:'standread-football-m1.1-v1'},
  {simulation:{...original.simulation,rulesVersion:'standread-football-m1.1-v1'}},
 ])assert.throws(()=>stepTeamSimulation({...original,...patch} as unknown as ReturnType<typeof createTeamSimulation>))
 const clock=advanceTeamClock({state:createTeamSimulation(42),pending:0},1,2)
 assert.equal(clock.state.simulation.tick,2);assert.ok(clock.pending>.96)
 for(const delta of [-1,NaN,Infinity])assert.throws(()=>advanceTeamClock(clock,delta))
})
test('tied loose ball preserves canonical shared priority regardless of actor or pending away kick',()=>{
 for(const actor of ['home-9','away-9'])for(const pending of [false,true]){
  const state=createTeamSimulation(42),s=state.simulation
  s.tick=s.playTicks=2;s.holder=null;s.controlledId=actor;s.ball={x:0,y:0.11,z:0}
  s.bodies['home-0']={x:-0.4,z:0,vx:0,vz:0,yaw:0}
  s.bodies['away-0']={x:0.4,z:0,vx:0,vz:0,yaw:Math.PI}
  if(pending)s.interaction!.kick={cancelAt:null,cancelFeet:null,kind:'pass',playerId:'away-9',targetId:'away-10',start:1,contact:11,released:false}
  const before=structuredClone(state),next=stepTeamSimulation(state).simulation
  assert.deepEqual(state,before)
  // Feed equivalent motor output to canonical shared rules. These isolated disks do
  // not overlap, so separation is idempotent; compare complete returned bodies too.
  const bodies=structuredClone(next.bodies)
  assert.equal(Math.hypot(bodies['home-0'].x,bodies['home-0'].z),Math.hypot(bodies['away-0'].x,bodies['away-0'].z))
  const canonical=stepInteraction({previous:s.interaction!,setup:s.setup,bodies,before:s.bodies,holder:null,ball:s.ball,controlledId:'home-0',input:{...NEUTRAL_INPUT},previousInput:s.previousInput,tick:3,playTick:3})
  assert.deepEqual(canonical.holder,{id:'home-0',side:'home'})
  assert.deepEqual(next.holder,canonical.holder)
  assert.deepEqual(next.bodies,canonical.bodies)
  assert.deepEqual(next.ball,canonical.ball)
  assert.deepEqual(next.events,canonical.events)
  // Reusing rounded tick-boundary bodies can shift motion telemetry by nanounits.
  // Possession, collision geometry, ball, events and kick lifecycle must match exactly.
  assert.deepEqual({...next.interaction,motions:{}},{...canonical.interaction,motions:{}})
  assert.deepEqual(next.setup,s.setup)
  if(pending){assert.equal(next.interaction!.kick,null);assert.equal(next.interaction!.recoveries['away-9'].cancelAt,3);assert.ok(!next.events.some(e=>e.kind==='contact'))}
 }
})

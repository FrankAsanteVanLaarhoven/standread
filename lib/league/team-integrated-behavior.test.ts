import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createSimulation,stepSimulation,M21_RULES} from './simulation.ts'
import {createTeamSetup} from './team-contract.ts'
const createTeamSimulation=(seed:number)=>({simulation:createSimulation(createTeamSetup('automatic'),seed,M21_RULES)})
const stepTeamSimulation=(s:ReturnType<typeof createTeamSimulation>)=>({simulation:stepSimulation(s.simulation,{...NEUTRAL_INPUT})})
import {stepInteraction as sharedInteraction,footContact,type Interaction} from './football-interaction.ts'
const stepInteraction=(args:Parameters<typeof sharedInteraction>[0])=>sharedInteraction({...args,team:{actorId:args.controlledId,input:args.input,previousInput:args.previousInput}})
import {chooseReceiver,scoreReceivers,avoidWish,LIMIT_X,LIMIT_Z} from './team-policy.ts'
import {resolveSeparation} from './team-collision.ts'
import {NEUTRAL_INPUT,type SimulationState} from './simulation.ts'
const interaction=(s:ReturnType<typeof createTeamSimulation>)=>s.simulation.interaction! as Interaction
function minDistance(bodies:ReturnType<typeof createTeamSimulation>['simulation']['bodies']){
 const all=Object.values(bodies);let min=Infinity
 for(let i=0;i<all.length;i++)for(let j=i+1;j<all.length;j++)min=Math.min(min,Math.hypot(all[i].x-all[j].x,all[i].z-all[j].z))
 return min
}
test('recovery acquires mirrored edge and rolling balls within 240 ticks',()=>{
 for(const sign of [-1,1])for(const mode of ['edge','rolling']){
  let state=createTeamSimulation(4)
  state.simulation.holder=null;state.simulation.tick=state.simulation.playTicks=2
  const ball=mode==='edge'?{x:31*sign,y:.11,z:50*sign}:{x:0,y:.11,z:0}
  state.simulation.ball=ball
  const id=sign===1?'home-1':'away-1'
  state.simulation.bodies[id]={x:mode==='edge'?ball.x:-4,z:mode==='edge'?ball.z-4*sign:0,vx:0,vz:0,yaw:sign===1?Math.PI:0}
  if(mode==='rolling')interaction(state).velocity={x:2,y:0,z:0}
  let acquired=false
  for(let tick=1;tick<=240;tick++){
   state=stepTeamSimulation(state)
   if(state.simulation.holder){acquired=true;break}
  }
  assert.ok(acquired,`recovery exceeded240 ticks: ${sign}/${mode}`)
 }
})
test('seed4 recovery has no loose episode exceeding 600 ticks',()=>{
 let state=createTeamSimulation(4),loose=0,maxLoose=0,claims=0
 for(let i=0;i<1800;i++){
  const before=state;state=stepTeamSimulation(state)
  if(state.simulation.holder){if(!before.simulation.holder)claims++;loose=0}else loose++
  maxLoose=Math.max(maxLoose,loose)
 }
 assert.ok(claims>0,'seed4 never reacquired');assert.ok(maxLoose<=600,`loose episode ${maxLoose}>600`)
})
test('possession eligibility prevents continuous-contest reclaims and rearms on exit without timer',()=>{
 const state=createTeamSimulation(42),s=state.simulation
 s.holder={id:'home-9',side:'home'};s.bodies['home-9']={x:0,z:0,vx:0,vz:0,yaw:0};s.bodies['away-9']={x:.6,z:-.3,vx:0,vz:0,yaw:Math.PI};s.ball=footContact(s.bodies['home-9'])
 const step=(previous:Interaction,holder:SimulationState['holder'],ball:typeof s.ball,tick:number)=>stepInteraction({previous,setup:s.setup,bodies:structuredClone(s.bodies),before:s.bodies,holder,ball,controlledId:holder?.id??'home-9',input:{...NEUTRAL_INPUT},previousInput:{...NEUTRAL_INPUT},tick,playTick:tick})
 let r=step(interaction(state),s.holder,s.ball,2)
 assert.equal(r.holder?.id,'away-9','valid initial tackle must work')
 assert.ok(r.interaction.blockedClaims!.includes('home-9'),'dispossessed actor must become ineligible')
 for(let tick=3;tick<=20;tick++){
  r=step(r.interaction,r.holder,footContact(s.bodies['away-9']),tick)
  assert.equal(r.holder?.id,'away-9','continuous-contest reclaim oscillation')
 }
 s.bodies['home-9']={...s.bodies['home-9'],x:10,z:10}
 r=step(r.interaction,r.holder,footContact(s.bodies['away-9']),21)
 assert.ok(!r.interaction.blockedClaims!.includes('home-9'),'geometric exit must rearm')
 s.bodies['home-9']={...s.bodies['home-9'],x:-.03,z:.12}
 r=step(r.interaction,r.holder,footContact(s.bodies['away-9']),22)
 assert.equal(r.holder?.id,'home-9','re-entry must allow tackle immediately; no immunity timer')
})
test('all original seeds require eligible possession transitions',()=>{
 for(const seed of [4,42,43]){
  let state=createTeamSimulation(seed)
  for(let tick=1;tick<=1800;tick++){
   const before=state;state=stepTeamSimulation(state)
   const a=before.simulation.holder,b=state.simulation.holder
   if(a&&b&&a.id!==b.id){
    const blocked=interaction(before).blockedClaims??[],body=state.simulation.bodies[b.id]
    assert.ok(!blocked.includes(b.id)||Math.hypot(body.x-before.simulation.ball.x,body.z-before.simulation.ball.z)>1.2,'transfer to actor who never left contest')
    assert.ok(interaction(state).blockedClaims!.includes(a.id),'previous owner eligibility must not reset on transfer')
    assert.ok(state.simulation.events.some(e=>e.kind==='possession'&&e.playerId===b.id),'transfer must emit possession event')
   }
  }
 }
})
test('pressure selection rejects dominated marked receiver and obstructed lane for mirrored teams',()=>{
 for(const side of ['home','away'] as const){
  const state=createTeamSimulation(42),s=state.simulation,sign=side==='home'?1:-1,actor=`${side}-9`,marked=`${side}-7`,safe=`${side}-10`
  for(const [i,p] of s.setup.players.entries())s.bodies[p.id]={x:(i%2?1:-1)*(26+i*.1),z:sign*(28+(i%3)*2),vx:0,vz:0,yaw:0}
  s.bodies[actor]={x:0,z:0,vx:0,vz:0,yaw:0}
  s.bodies[marked]={x:0,z:-10*sign,vx:0,vz:0,yaw:0}
  s.bodies[safe]={x:12,z:-10*sign,vx:0,vz:0,yaw:0}
  const rival=side==='home'?'away':'home'
  s.bodies[`${rival}-1`]={x:.7,z:-10*sign,vx:0,vz:0,yaw:0}
  s.bodies[`${rival}-2`]={x:0,z:-5*sign,vx:0,vz:0,yaw:0}
  s.holder={id:actor,side};s.ball=footContact(s.bodies[actor])
  const scores=scoreReceivers(s,actor,s.bodies)
  assert.ok(!scores.find(p=>p.id===marked)!.viable);assert.ok(scores.find(p=>p.id===safe)!.viable)
  assert.equal(chooseReceiver(s,actor,s.bodies),safe,'marked receiver chosen over objectively safer viable receiver')
  assert.equal(stepTeamSimulation(state).simulation.interaction!.kick?.targetId,safe,'authority must apply pressure selection')
 }
})
test('separation resolves dense22 within one step and bounded correction',()=>{
 let state=createTeamSimulation(42)
 for(const p of state.simulation.setup.players)state.simulation.bodies[p.id]={...state.simulation.bodies[p.id],x:0,z:0}
 state.simulation.holder=null;state.simulation.ball={x:0,y:.11,z:0}
 state=stepTeamSimulation(state)
 assert.ok(minDistance(state.simulation.bodies)>=.64-1e-6,'dense overlap remains after one step')
 for(const b of Object.values(state.simulation.bodies)){assert.ok(Math.hypot(b.x,b.z)<=4,'unbounded fault correction');assert.ok(Math.abs(b.x)<=LIMIT_X&&Math.abs(b.z)<=LIMIT_Z)}
})
test('separation maintains reachable non-overlap during headon and boundary play',()=>{
 for(const boundary of [false,true]){
  let state=createTeamSimulation(42);state.simulation.holder=null
  state.simulation.bodies['home-9']={x:boundary?33.2:-1,z:boundary?2:0,vx:0,vz:0,yaw:0}
  state.simulation.bodies['away-9']={x:boundary?33.2:1,z:boundary?0:0,vx:0,vz:0,yaw:Math.PI}
  state.simulation.ball={x:boundary?33.2:0,y:.11,z:boundary?1:0}
  for(let tick=0;tick<240;tick++){
   const before=state;state=stepTeamSimulation(state)
   assert.ok(minDistance(state.simulation.bodies)>=.64-1e-6,'reachable scenario overlap')
   for(const [id,b] of Object.entries(state.simulation.bodies)){
    const old=before.simulation.bodies[id]
    assert.ok(Math.hypot(b.x-old.x,b.z-old.z)<=.2,'ordinary step displaced >0.2m')
   }
  }
 }
})
test('avoidance reduces approaching wish while isolated wish remains unchanged',()=>{
 const body={x:0,z:0,vx:1,vz:0,yaw:0},near={...body,x:.8,vx:-1}
 const isolated=avoidWish({a:body},'a',1,0),approaching=avoidWish({a:body,b:near},'a',1,0)
 assert.deepEqual(isolated,{x:1,z:0});assert.ok(approaching.x<.9&&approaching.x>0,'avoidance must alter approaching wish before motor integration')
 const bodies={a:{...body},b:{...body}}
 resolveSeparation(bodies,['a','b']);assert.ok(minDistance(bodies)>=.64-1e-6)
})

test('pressure lane rejects near-passer obstruction independently of receiver pressure',()=>{
 for(const side of ['home','away'] as const){
  const state=createTeamSimulation(42),s=state.simulation,sign=side==='home'?1:-1,actor=`${side}-9`,receiver=`${side}-7`
  for(const [i,p] of s.setup.players.entries())s.bodies[p.id]={x:25+(i%3),z:25*sign,vx:0,vz:0,yaw:0}
  s.bodies[actor]={x:0,z:0,vx:0,vz:0,yaw:0};s.bodies[receiver]={x:0,z:-30*sign,vx:0,vz:0,yaw:0}
  s.bodies[`${side==='home'?'away':'home'}-1`]={x:.7,z:-1*sign,vx:0,vz:0,yaw:0}
  const score=scoreReceivers(s,actor,s.bodies).find(p=>p.id===receiver)!
  assert.ok(score.pressure>3,'receiver itself is unmarked')
  assert.ok(score.lane<.8&&!score.viable,'near-passer obstructed lane must be rejected')
 }
})
test('separation bounds full-squad coincidence at every pitch corner',()=>{
 for(const xsign of [-1,1])for(const zsign of [-1,1]){
  let state=createTeamSimulation(42);const x=xsign*LIMIT_X,z=zsign*LIMIT_Z
  for(const b of Object.values(state.simulation.bodies)){b.x=x;b.z=z}
  state.simulation.holder=null;state.simulation.ball={x,y:.11,z}
  state=stepTeamSimulation(state)
  assert.ok(minDistance(state.simulation.bodies)>=.64-1e-6,'corner overlap persists')
  for(const b of Object.values(state.simulation.bodies)){
   assert.ok(Math.hypot(b.x-x,b.z-z)<=4,'corner recovery exceeds4m')
   assert.ok(Math.abs(b.x)<=LIMIT_X+1e-8&&Math.abs(b.z)<=LIMIT_Z+1e-8)
  }
 }
})
test('avoidance is applied inside authoritative body integration',()=>{
 const state=createTeamSimulation(42),s=state.simulation
 s.bodies['home-2']={x:-9.13,z:26.74,vx:0,vz:0,yaw:-Math.PI/2}
 s.bodies['home-1']={x:-8.33,z:26.74,vx:0,vz:0,yaw:0}
 const next=stepTeamSimulation(state)
 // Anchor wish is +0.2x. Neighbor0.8m ahead subtracts0.18; remaining
 //0.02 is below the existing0.15 motor deadzone, so this actor stays put.
 assert.equal(next.simulation.bodies['home-2'].x,s.bodies['home-2'].x,'authority omitted avoidance before motor integration')
 assert.equal(next.simulation.bodies['home-2'].z,s.bodies['home-2'].z)
})

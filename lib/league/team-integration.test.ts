import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createSimulation,stepSimulation,replaySimulation,stateHash,NEUTRAL_INPUT,M13_RULES} from './simulation.ts'
import {TRAINING_SETUP} from './play-session.ts'
for(const version of ['standread-football-m1.1-v1','standread-football-m1.3-v2'])test(`I1 frozen ${version} differential every tick includes manual lifecycle`,()=>{
 const f=JSON.parse(readFileSync(new URL(`../../docs/quality/m2-1/architecture-resolution/frozen/${version}.json`,import.meta.url),'utf8'))
 let state=createSimulation(f.replay.initialState.setup,42,f.replay.rulesVersion)
 for(const [i,input] of f.replay.inputs.entries()){state=stepSimulation(state,input);assert.equal(stateHash(state),f.hashes[i],`legacy divergence tick${i+1}`)}
 assert.equal(stateHash(replaySimulation(f.replay).state),f.replay.finalStateHash)
})
test('I1 refuses foreign interaction fields under legacy rules',()=>{
 const s=createSimulation(TRAINING_SETUP,42,M13_RULES)
 Object.assign(s.interaction!,{blockedClaims:[]})
 assert.throws(()=>stepSimulation(s,{...NEUTRAL_INPUT}),/Foreign team state/)
})

import {M21_RULES,createClock,advanceClock} from './simulation.ts'
import {createTeamSetup,validateIntents} from './team-contract.ts'
test('I2 explicit team version roles and same clock preserve manual pause reset replay',()=>{
 const setup=createTeamSetup('human');let state=createSimulation(setup,42,M21_RULES)
 assert.equal(Object.keys(state.bodies).length,22)
 assert.equal(state.team!.roles['away-0'],'GK')
 assert.throws(()=>createSimulation({...setup,team:{...setup.team,roles:{}}},42,M21_RULES),/22explicit/)
 assert.throws(()=>stepSimulation({...state,rulesVersion:M13_RULES},{...NEUTRAL_INPUT}),/Foreign team/)
 const old=stateHash(state)
 state=advanceClock(createClock(state),1/60,()=>({...NEUTRAL_INPUT,x:1})).state
 assert.notEqual(stateHash(state),old);assert.ok(state.bodies['home-9'].x>setup.players[9].body.x)
 state=stepSimulation(state,{...NEUTRAL_INPUT,pause:true});const positions=structuredClone(state.bodies),play=state.playTicks
 state=stepSimulation(state,{...NEUTRAL_INPUT});assert.deepEqual(state.bodies,positions);assert.equal(state.playTicks,play)
 state=stepSimulation(state,{...NEUTRAL_INPUT,reset:true});assert.equal(state.playTicks,0);assert.equal(state.team!.phase,'home')
 const actions=setup.players.map(p=>({id:p.id,x:0,z:0,sprint:false,shoot:false,passTargetId:null}))
 validateIntents(setup,actions);assert.throws(()=>validateIntents(setup,[...actions.slice(1),actions[1]]),/exactly once/)
})

import {arrivalWindow} from './football-interaction.ts'
test('I3 original moving reception checkpoint is acquired by registered415 deadline',()=>{
 const cases=JSON.parse(readFileSync(new URL('../../docs/quality/m2-1/architecture-resolution/reception-before.json',import.meta.url),'utf8'))
 for(const fixture of cases){
  const initial=createSimulation(createTeamSetup('automatic'),fixture.seed,M21_RULES)
  let s={...initial,...fixture.checkpoint,rulesVersion:M21_RULES,setup:initial.setup,team:{...initial.team!,phase:'away' as const,previousActor:'away-5',previousAction:{...NEUTRAL_INPUT}}}
  let tick=0
  while(s.tick<415){s=stepSimulation(s,{...NEUTRAL_INPUT});if(s.holder?.id==='away-9'){tick=s.tick;break}}
  assert.ok(tick>371&&tick<=415,`moving receiver missed registered window: seed${fixture.seed}, tick${tick}`)
 }
 const window=arrivalWindow(15.35,24);assert.ok(window.enter>=38&&window.exit<=44)
})

import {resolveTeamIntents} from './team-policy.ts'
import {recordReplay,normalizeInput} from './simulation.ts'
test('I5 role anchors settle and recover for both teams with explicit passive fixture actors',()=>{
 for(const side of ['home','away'] as const){
  const setup=createTeamSetup('automatic'),carrier=`${side}-9`
  setup.holder={id:carrier,side};setup.team.activeIds=setup.players.filter(p=>p.side===side&&p.id!==carrier).map(p=>p.id)
  let s=createSimulation(setup,42,M21_RULES)
  s.bodies[`${side}-2`].x+=4
  for(let tick=0;tick<240;tick++)s=stepSimulation(s,{...NEUTRAL_INPUT})
  assert.equal(s.holder?.id,carrier)
  const frame=resolveTeamIntents(s,{...NEUTRAL_INPUT}),sign=side==='home'?1:-1
  for(const p of setup.players.filter(p=>p.side===side&&p.id!==carrier&&setup.team.roles[p.id]!=='GK'))assert.ok(Math.hypot(frame.find(a=>a.id===p.id)!.x,frame.find(a=>a.id===p.id)!.z)<.3,'formation failed to settle at role anchor')
  const depth=(role:string)=>setup.players.filter(p=>p.side===side&&setup.team.roles[p.id]===role).reduce((sum,p)=>sum+sign*s.bodies[p.id].z,0)/(role==='D'||role==='M'?4:2)
  assert.ok(depth('D')-depth('M')>=8);assert.ok(depth('M')-depth('F')>=5)
  for(const role of ['D','M']){const xs=setup.players.filter(p=>p.side===side&&setup.team.roles[p.id]===role).map(p=>s.bodies[p.id].x);assert.ok(Math.max(...xs)-Math.min(...xs)>=30)}
 }
})
test('I5 canonical turnover updates phase and geometric eligibility in the same authority',()=>{
 const setup=createTeamSetup('automatic');setup.team.activeIds=[]
 let s=createSimulation(setup,42,M21_RULES)
 s.bodies['home-9']={x:0,z:0,vx:0,vz:0,yaw:0};s.bodies['away-9']={x:.6,z:-.3,vx:0,vz:0,yaw:Math.PI};s.ball={x:.13,y:.11,z:-.42}
 s=stepSimulation(s,{...NEUTRAL_INPUT});assert.equal(s.holder?.id,'away-9');assert.equal(s.team!.phase,'away');assert.ok(s.interaction!.blockedClaims!.includes('home-9'))
 const wishes=resolveTeamIntents(s,{...NEUTRAL_INPUT});assert.equal(wishes.length,22);assert.equal(new Set(wishes.map(p=>p.id)).size,22)
})
test('I5 integrated replay retains every tick across twelve registered schedules',()=>{
 for(const seed of [4,42,43]){
  const setup=createTeamSetup('automatic'),inputs=Array.from({length:600},()=>({...NEUTRAL_INPUT})),expected=[]
  let state=createSimulation(setup,seed,M21_RULES)
  for(const input of inputs){state=stepSimulation(state,input);expected.push(stateHash(state))}
  const record=recordReplay(setup,seed,inputs,M21_RULES);assert.equal(stateHash(replaySimulation(JSON.parse(JSON.stringify(record))).state),expected.at(-1))
  for(const schedule of [[1/30],[1/60],[1/144],[.004,.031,.009,.072]]){
   let clock=createClock(createSimulation(setup,seed,M21_RULES)),elapsed=0,index=0;const actual=[]
   while(elapsed<10-1e-10){const delta=Math.min(schedule[index++%schedule.length],10-elapsed);elapsed+=delta;const before=clock.state.tick;clock=advanceClock(clock,delta,()=>({...NEUTRAL_INPUT}),1);if(clock.state.tick!==before)actual.push(stateHash(clock.state));while(clock.pendingSeconds+1e-10>=1/60){clock=advanceClock(clock,0,()=>({...NEUTRAL_INPUT}),1);actual.push(stateHash(clock.state))}}
   assert.deepEqual(actual,expected)
  }
 }
})

import {PlaySession,deviceInput} from './play-session.ts'
import {leagueSnapshot,stadiumSnapshot} from './simulation-view.ts'
import {playerPose} from './player-pose.ts'
test('I6 manual controls held pass shooting pause reset and JSON replay use one session',()=>{
 const session=new PlaySession({fullTeam:true,seed:42});session.running=true
 for(let tick=0;tick<90;tick++)session.advance(1/60,state=>deviceInput(new Set(['KeyE']),null,state,session.passAction))
 let replay=session.record();assert.equal(replaySimulation(replay).events.filter(e=>e.kind==='pass').length,1)
 session.advance(1/60,()=>normalizeInput({pause:true}));const play=session.state.playTicks,positions=structuredClone(session.state.bodies)
 for(let i=0;i<10;i++)session.advance(1/60,()=>({...NEUTRAL_INPUT}))
 assert.equal(session.state.playTicks,play,'paused playTicks advanced');assert.deepEqual(session.state.bodies,positions)
 session.advance(1/60,()=>normalizeInput({pause:true}));session.advance(1/60,()=>normalizeInput({selectId:'home-2',x:1}))
 assert.equal(session.state.controlledId,'home-2')
 replay=session.record();const hash=stateHash(session.state);assert.equal(stateHash(replaySimulation(JSON.parse(JSON.stringify(replay))).state),hash)
 session.replay();while(!session.finished)session.advance(1/30,()=>({...NEUTRAL_INPUT,x:-1}));assert.equal(stateHash(session.state),hash)
 assert.throws(()=>replaySimulation({...replay,finalStateHash:'00000000'}),/final state mismatch/)
 session.reset();assert.equal(session.state.playTicks,0);assert.equal(session.state.rulesVersion,M21_RULES);assert.equal(session.inputs.length,0)
 session.running=true;for(let i=0;i<30;i++)session.advance(1/60,()=>normalizeInput({shoot:true}))
 assert.equal(replaySimulation(session.record()).events.filter(e=>e.kind==='shoot').length,1)
})
test('I6 twenty-two active bodies project identically to2D3D without state mutation',()=>{
 let s=createSimulation(createTeamSetup('automatic'),42,M21_RULES);const initial=structuredClone(s.bodies)
 for(let i=0;i<180;i++)s=stepSimulation(s,{...NEUTRAL_INPUT})
 assert.equal(Object.keys(s.bodies).filter(id=>Math.hypot(s.bodies[id].x-initial[id].x,s.bodies[id].z-initial[id].z)>.01).length,22)
 const hash=stateHash(s),a=leagueSnapshot(s),b=stadiumSnapshot(s)
 for(const p of a.players){const q=b.players.find(x=>x.id===p.id)!;assert.equal(q.x,-p.z);assert.equal(q.z,p.x);playerPose(s,p.id)}
 assert.equal(stateHash(s),hash)
})
test('I6 receiving never overrides selected human and airborne eligibility remains physical',()=>{
 const setup=createTeamSetup('human');setup.controlledId='home-10'
 let s=createSimulation(setup,42,M21_RULES)
 s.interaction!.receiving={id:'home-10',until:50,point:{x:9,z:3}};s.holder=null;s.ball={x:9,y:2,z:3}
 const frame=resolveTeamIntents(s,normalizeInput({x:1}));assert.equal(frame.find(p=>p.id==='home-10')!.x,1)
 s=stepSimulation(s,normalizeInput({x:1}));assert.equal(s.holder,null,'airborne ball claimed outside eligibility height')
})
test('I6 selection while Pass is held cannot self-pass or poison recording',()=>{
 const session=new PlaySession({fullTeam:true,seed:42});session.running=true
 assert.doesNotThrow(()=>session.advance(1/60,state=>deviceInput(new Set(['KeyE']),null,state,session.passAction,{selectId:'home-6'})))
 assert.equal(session.state.controlledId,'home-6');assert.equal(session.state.interaction!.kick,null)
 assert.equal(stateHash(replaySimulation(session.record()).state),stateHash(session.state))
 const count=session.inputs.length,hash=stateHash(session.state)
 assert.throws(()=>session.advance(1/60,()=>normalizeInput({passTargetId:'away-1'})),/Invalid same-side/)
 assert.equal(session.inputs.length,count,'recording changed after rejected advance');assert.equal(stateHash(session.state),hash)
 assert.equal(stateHash(replaySimulation(session.record()).state),hash)
})
import {localTeamPractice} from './team-local-access.ts'
test('I6 team laboratory requires explicit local opt-in and rejects hosted requests',()=>{
 assert.equal(localTeamPractice('127.0.0.1:3401','1',undefined),true)
 assert.equal(localTeamPractice('localhost:3401','1',undefined),true)
 for(const host of ['standread.example','localhost.evil','evil@localhost','localhost/path'])assert.equal(localTeamPractice(host,'1',undefined),false)
 assert.equal(localTeamPractice('localhost',undefined,undefined),false);assert.equal(localTeamPractice('localhost','1','1'),false)
})
test('I6 receiving version expiry deflection and obstructed checkpoint negative controls',()=>{
 const legacy=createSimulation(TRAINING_SETUP,42,M13_RULES)
 legacy.interaction!.receiving={id:'wing',until:100,point:{x:0,z:0}}
 assert.throws(()=>stepSimulation(legacy,{...NEUTRAL_INPUT}),/Foreign team/)
 let s=createSimulation(createTeamSetup('automatic'),42,M21_RULES);s.holder=null;s.ball={x:0,y:.11,z:0};s.interaction!.receiving={id:'home-10',until:50,point:{x:9,z:3}};s.playTicks=49
 assert.equal(resolveTeamIntents(s,{...NEUTRAL_INPUT}).find(p=>p.id==='home-10')!.x,0)
 s.playTicks=50;const intent=resolveTeamIntents(s,{...NEUTRAL_INPUT}).find(p=>p.id==='home-10')!;assert.ok(Math.hypot(intent.x,intent.z)>.15,'expired receiving intent still applied')
 const body=s.bodies['away-1'];s.ball={x:body.x,y:.5,z:body.z};s.team!.activeIds=[];s.interaction!.receiving={id:'home-10',until:100,point:{x:9,z:3}}
 s=stepSimulation(s,{...NEUTRAL_INPUT});assert.ok(s.events.some(e=>e.kind==='collision'));assert.equal(s.interaction!.receiving,null,'deflection retained obsolete receiving plan')
 const fixture=JSON.parse(readFileSync(new URL('../../docs/quality/m2-1/architecture-resolution/reception-before.json',import.meta.url),'utf8'))[0]
 const initial=createSimulation(createTeamSetup('automatic'),42,M21_RULES)
 s={...initial,...fixture.checkpoint,rulesVersion:M21_RULES,setup:initial.setup,team:{...initial.team!,phase:'away',previousActor:'away-5',previousAction:{...NEUTRAL_INPUT}}}
 const origin={x:24.083341915,z:-11.007872613},dx=-13.170338198/24,dz=20.063454133/24
 s.bodies['home-2']={x:origin.x+dx*3,z:origin.z+dz*3,vx:0,vz:0,yaw:0}
 let intercepted=false,receiver=false
 while(s.tick<415){s=stepSimulation(s,{...NEUTRAL_INPUT});intercepted ||=s.holder?.side==='home';receiver ||=s.holder?.id==='away-9'}
 assert.ok(intercepted,'obstructed pass failed to permit opponent acquisition');assert.equal(receiver,false,'receiver acquired through opponent obstruction')
})
test('I6 manual route retains AI passing on both sides without taking human control',()=>{
 for(const side of ['home','away'] as const){
  const setup=createTeamSetup('human');setup.controlledId='home-0';setup.holder={id:`${side}-9`,side}
  let s=createSimulation(setup,42,M21_RULES);const inputs=Array.from({length:40},()=>({...NEUTRAL_INPUT}));const events=[]
  for(const input of inputs){s=stepSimulation(s,input);events.push(...s.events)}
  assert.ok(events.some(e=>e.kind==='pass'&&e.playerId===`${side}-9`),'human mode disabled AI passing')
  assert.equal(s.controlledId,'home-0');assert.equal(s.bodies['home-0'].x,0)
  const record=recordReplay(setup,42,inputs,M21_RULES);assert.equal(stateHash(replaySimulation(record).state),stateHash(s))
 }
})

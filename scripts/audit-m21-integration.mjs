import assert from 'node:assert/strict'
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import * as current from '../experiments/m21/team.ts'
import * as baseline from '../experiments/m21/team.baseline.ts'
import {stateHash,stepSimulation,NEUTRAL_INPUT,replaySimulation} from '../lib/league/simulation.ts'
const output='docs/quality/m2-1/integration-readiness'
const coreFiles=['team.ts','tactics.ts','motor.ts','interaction.ts']
const sources=Object.fromEntries(await Promise.all(coreFiles.map(async f=>[f,await readFile(`experiments/m21/${f}`,'utf8')])))
const hash=s=>createHash('sha256').update(s).digest('hex')
function oldChoice(files){
 const needle='const target=chooseReceiver(s,actor,bodies)'
 assert.ok(files['team.ts'].includes(needle))
 files['team.ts']=files['team.ts'].replace(needle,"const side=s.setup.players.find(p=>p.id===actor).side;const teammates=s.setup.players.filter(p=>p.side===side&&p.id!==actor&&!p.id.endsWith('-0'));const target=teammates[(Math.floor(tick/CONFIG.passPeriod)+state.seed)%teammates.length].id")
}
function oldEligibility(files){
 const needle='!interaction.blockedClaims!.includes(p.id) && '
 assert.ok(files['interaction.ts'].includes(needle));files['interaction.ts']=files['interaction.ts'].replaceAll(needle,'')
}
const variants=[
 ['current',null],
 ['old-choice-only',oldChoice],
 ['old-eligibility-only',oldEligibility],
 ['old-choice-and-eligibility',f=>{oldChoice(f);oldEligibility(f)}],
 ['old-pursuit-only',f=>{const n='const target=pursuitTarget(s,p.id);tx=target.x;tz=target.z';assert.ok(f['team.ts'].includes(n));f['team.ts']=f['team.ts'].replace(n,'tx=Math.max(-30,Math.min(30,s.ball.x));tz=Math.max(-48,Math.min(48,s.ball.z))')}],
 ['avoidance-disabled',f=>{const n='return {x:x+ax,z:z+az}';assert.ok(f['tactics.ts'].includes(n));f['tactics.ts']=f['tactics.ts'].replace(n,'return {x,z}')}],
]
function measure(engine,seed){
 let state=engine.createTeamSimulation(seed),episode=null,lastSide=state.simulation.holder?.side
 const episodes=[],events={},bins={release:0,airborne:0,eligibilityBlocked:0,eligibleAtEndpoint:0,fastPursuit:0,slowPursuit:0,stationaryPursuit:0}
 let looseTicks=0,sideChanges=0,directTransfers=0,claims=0
 const trace=[]
 for(let tick=1;tick<=1800;tick++){
  const before=state.simulation;state=engine.stepTeamSimulation(state);const s=state.simulation
  const pass=s.events.find(e=>e.kind==='pass'),contact=s.events.find(e=>e.kind==='contact')
  for(const e of s.events)events[e.kind]=(events[e.kind]??0)+1
  if(before.holder&&s.holder&&before.holder.id!==s.holder.id)directTransfers++
  if(before.holder&&!s.holder){
   episode={start:tick,end:null,ticks:0,trigger:pass?'pass':contact?'contact':'other',actor:pass?.playerId??before.holder.id,target:pass?.targetId??null,side:before.holder.side,releaseBall:{...s.ball},releaseVelocity:{...s.interaction.velocity},firstCrossingOfInitialTargetPlane:null,releaseSpeed:Math.hypot(s.interaction.velocity.x,s.interaction.velocity.z),releaseDistance:pass?.targetId?Math.hypot(s.bodies[pass.targetId].x-s.ball.x,s.bodies[pass.targetId].z-s.ball.z):null,minTargetDistance:null,targetMoved:0,targetAtRelease:pass?.targetId?{...s.bodies[pass.targetId]}:null,targetAssignedChaseTicks:0,chaserSwitches:0,lastChaser:null,bins:{}}
   episodes.push(episode)
  }
  if(!s.holder){
   looseTicks++
   const close=s.setup.players.filter(p=>Math.hypot(s.bodies[p.id].x-s.ball.x,s.bodies[p.id].z-s.ball.z)<.6)
   const eligible=close.filter(p=>!(s.interaction.blockedClaims??[]).includes(p.id)&&(s.playTicks>s.interaction.releaseUntil||p.id!==s.interaction.releaseOwner))
   const speed=Math.hypot(s.interaction.velocity.x,s.interaction.velocity.z)
   const bin=contact?'release':s.ball.y>=.35?'airborne':close.length&&!eligible.length?'eligibilityBlocked':eligible.length?'eligibleAtEndpoint':speed>4.8?'fastPursuit':speed>.05?'slowPursuit':'stationaryPursuit'
   bins[bin]++
   if(episode){
    episode.ticks++;episode.bins[bin]=(episode.bins[bin]??0)+1
    if(episode.target){
     const sameSide=before.setup.players.filter(p=>p.side===episode.side&&!p.id.endsWith('-0'))
     const chaser=sameSide.reduce((best,p)=>Math.hypot(before.bodies[p.id].x-before.ball.x,before.bodies[p.id].z-before.ball.z)<Math.hypot(before.bodies[best.id].x-before.ball.x,before.bodies[best.id].z-before.ball.z)?p:best).id
     if(!before.holder&&chaser===episode.target)episode.targetAssignedChaseTicks++
     if(episode.lastChaser&&episode.lastChaser!==chaser)episode.chaserSwitches++
     episode.lastChaser=chaser
     const b=s.bodies[episode.target],d=Math.hypot(b.x-s.ball.x,b.z-s.ball.z)
     episode.minTargetDistance=episode.minTargetDistance===null?d:Math.min(episode.minTargetDistance,d)
     const progress=((s.ball.x-episode.releaseBall.x)*episode.releaseVelocity.x+(s.ball.z-episode.releaseBall.z)*episode.releaseVelocity.z)/(episode.releaseSpeed||1)
     if(episode.firstCrossingOfInitialTargetPlane===null&&progress>=episode.releaseDistance)episode.firstCrossingOfInitialTargetPlane={tick,targetDistance:d,targetMovement:Math.hypot(b.x-episode.targetAtRelease.x,b.z-episode.targetAtRelease.z),ball:{...s.ball},target:{x:b.x,z:b.z}}
     episode.targetMoved=Math.max(episode.targetMoved,Math.hypot(b.x-episode.targetAtRelease.x,b.z-episode.targetAtRelease.z))
    }
   }
  }else{
   if(!before.holder){claims++;if(episode){episode.end=tick;episode.acquiredBy=s.holder;episode.outcome=episode.target===s.holder.id?'intendedReceiver':episode.side===s.holder.side?'otherTeammate':'opponent';episode=null}}
   if(lastSide&&lastSide!==s.holder.side)sideChanges++;lastSide=s.holder.side
  }
  if(before.holder?.id!==s.holder?.id||s.events.length)trace.push({tick,from:before.holder,to:s.holder,events:s.events,ball:s.ball,velocity:s.interaction.velocity})
 }
 for(const e of episodes){if(e.end===null)e.outcome='censoredAt1800';delete e.targetAtRelease;delete e.lastChaser}
 const passes=episodes.filter(e=>e.trigger==='pass'),closed=passes.filter(e=>e.end!==null)
 return {seed,looseTicks,sideChanges,directTransfers,claims,events,bins,longestLooseEpisode:Math.max(0,...episodes.map(e=>e.ticks)),passEpisodes:passes.length,closedPassEpisodes:closed.length,intendedReceptions:closed.filter(e=>e.outcome==='intendedReceiver').length,meanReleaseDistance:passes.reduce((n,e)=>n+e.releaseDistance,0)/(passes.length||1),meanReleaseSpeed:passes.reduce((n,e)=>n+e.releaseSpeed,0)/(passes.length||1),episodes,finalHash:stateHash(state),trace}
}
const all=[]
all.push({variant:'baseline-v2',sourceHashes:{'team.baseline.ts':hash(await readFile('experiments/m21/team.baseline.ts','utf8'))},runs:[4,42,43].map(seed=>measure(baseline,seed))})
for(const [variant,transform] of variants){
 let engine=current,dir=null
 const files={...sources}
 try{
  if(transform){
   transform(files);dir=await mkdtemp('experiments/m21/audit-variant-')
   for(const f of coreFiles)await writeFile(`${dir}/${f}`,files[f].replaceAll('../../lib/','../../../lib/'))
   engine=await import(pathToFileURL(`${process.cwd()}/${dir}/team.ts`).href)
  }
  all.push({variant,sourceHashes:Object.fromEntries(coreFiles.map(f=>[f,hash(files[f])])),runs:[4,42,43].map(seed=>measure(engine,seed))})
 }finally{if(dir)await rm(dir,{recursive:true,force:true})}
}
const recordedBefore=JSON.parse(await readFile('docs/quality/m2-1/remediation/before.json','utf8')),recordedAfter=JSON.parse(await readFile('docs/quality/m2-1/remediation/after.json','utf8'))
for(const [variant,recorded] of [['baseline-v2',recordedBefore],['current',recordedAfter]])for(const run of all.find(v=>v.variant===variant).runs){
 const expected=recorded.runs.find(r=>r.seed===run.seed)
 assert.equal(run.looseTicks,expected.heldTicks.loose);assert.equal(run.sideChanges,expected.sideChanges);assert.equal(run.finalHash,expected.finalHash)
 assert.equal(Object.values(run.bins).reduce((a,b)=>a+b,0),run.looseTicks);assert.equal(run.episodes.reduce((n,e)=>n+e.ticks,0),run.looseTicks)
}
// Repeat the preserved12 schedule comparisons without touching remediation outputs.
const replay=[]
for(const seed of [4,42,43]){
 let state=current.createTeamSimulation(seed);const expected=[]
 for(let i=0;i<600;i++){state=current.stepTeamSimulation(state);expected.push(stateHash(state))}
 for(const schedule of [[1/30],[1/60],[1/144],[.004,.031,.009,.072]]){
  let clock={state:current.createTeamSimulation(seed),pending:0},elapsed=0,index=0;const actual=[]
  while(elapsed<10-1e-10){const dt=Math.min(schedule[index++%schedule.length],10-elapsed);elapsed+=dt;const tick=clock.state.simulation.tick;clock=current.advanceTeamClock(clock,dt,1);if(clock.state.simulation.tick!==tick)actual.push(stateHash(clock.state));while(clock.pending+1e-10>=1/60){clock=current.advanceTeamClock(clock,0,1);actual.push(stateHash(clock.state))}}
  assert.deepEqual(actual,expected)
 }
 assert.equal(expected.at(-1),recordedAfter.replay.find(r=>r.seed===seed).finalHash)
 replay.push({seed,ticks:600,schedules:4,allIntermediateHashesMatch:true,finalHash:expected.at(-1)})
}
for(const f of coreFiles)assert.equal(await readFile(`experiments/m21/${f}`,'utf8'),sources[f],'audit must not modify accepted gameplay source')
const detailed={scope:'Audit-only counterfactual copies; not fixes or alternative production authorities',timestamp:new Date().toISOString(),endpointBins:'Mutually exclusive after-step observations, not a claim to see every intra-step eligibility decision. Pass episodes ending at1800 are right-censored.',ablationCaveat:'One-at-a-time rollbacks change downstream trajectories;2x2 choice/eligibility comparisons isolate code interventions on current motors/solver, not additive causal percentages.',replay,variants:all}
await writeFile(`${output}/loose-ball-investigation.json`,JSON.stringify(detailed,null,2)+'\n')
const summary=all.map(v=>({variant:v.variant,runs:v.runs.map(run=>Object.fromEntries(Object.entries(run).filter(([key])=>key!=='trace'&&key!=='episodes')))}))
await writeFile(`${output}/loose-ball-summary.json`,JSON.stringify(summary,null,2)+'\n')
console.log(JSON.stringify(summary,null,2))

const probe=current.createTeamSimulation(42),productionNext=stepSimulation(probe.simulation,{...NEUTRAL_INPUT}),experimentalNext=current.stepTeamSimulation(probe)
const moved=next=>Object.keys(probe.simulation.bodies).filter(id=>Math.hypot(next.bodies[id].x-probe.simulation.bodies[id].x,next.bodies[id].z-probe.simulation.bodies[id].z)>0).length
const paused=globalThis.structuredClone(probe);paused.simulation.paused=true
const pausedNext=current.stepTeamSimulation(paused)
let replayIssues=[]
try{replaySimulation(current.recordTeamReplay(42,1))}catch(error){replayIssues=error.issues??[{message:error.message}]}
assert.ok(replayIssues.some(issue=>issue.path?.includes('rulesVersion')))
const interfaceProbes={outerRules:probe.rulesVersion,innerRules:probe.simulation.rulesVersion,productionStepAcceptsExperimentalInnerState:true,productionNextHash:stateHash(productionNext),experimentalNextHash:stateHash(experimentalNext.simulation),differentNextStates:stateHash(productionNext)!==stateHash(experimentalNext.simulation),movingBodiesAfterOneNeutralTick:{production:moved(productionNext),experimental:moved(experimentalNext.simulation)},pausedExperimentalStep:{beforePlayTicks:paused.simulation.playTicks,afterPlayTicks:pausedNext.simulation.playTicks,pausedStillTrue:pausedNext.simulation.paused,bodyPositionsAdvanced:moved(pausedNext.simulation)>0},productionReplayRejectsCompleteExperimentalEnvelope:true,replayRejectionIssues:replayIssues}
assert.ok(interfaceProbes.differentNextStates&&interfaceProbes.pausedExperimentalStep.bodyPositionsAdvanced)
await writeFile(`${output}/interface-probes.json`,JSON.stringify(interfaceProbes,null,2)+'\n')

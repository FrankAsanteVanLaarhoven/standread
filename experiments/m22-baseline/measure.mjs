import {createSimulation, stepSimulation, normalizeInput, M21_RULES, stateHash} from '../../lib/league/simulation.ts'
import {TEAM_FORMATION} from '../../lib/league/team-contract.ts'

export function canonical(v) {
  if(v===null||typeof v==='string'||typeof v==='boolean')return JSON.stringify(v)
  if(typeof v==='number'&&Number.isFinite(v))return JSON.stringify(v)
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']'
  if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}'
  throw new Error('Non-finite or non-JSON state')
}
export const quantile=(a,p)=>a.length?[...a].sort((x,y)=>x-y)[Math.max(0,Math.ceil(a.length*p)-1)]:null
export function minSeparation(bodies){const b=Object.values(bodies);let d=Infinity;for(let i=0;i<b.length;i++)for(let j=i+1;j<b.length;j++)d=Math.min(d,Math.hypot(b[i].x-b[j].x,b[i].z-b[j].z));return d}
export function validateFixture(f){
  const s=createSimulation(f.setup,f.seed,M21_RULES)
  if(minSeparation(s.bodies)<.64-1e-9)throw new Error('Initial overlap')
  if(f.inputs.length!==f.horizonTicks)throw new Error('Input horizon mismatch')
  for(const i of f.inputs)if(canonical(normalizeInput(i))!==canonical(i))throw new Error('Noncanonical input')
  return s
}
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
function shape(s,side,mirror){
  const sign=side==='home'?1:-1,deviations=[],out=[],custom=[]
  for(const p of s.setup.players.filter(p=>p.side===side)){
    const i=Number(p.id.split('-')[1]),anchor=TEAM_FORMATION[i],gk=i===0
    const x=(mirror?-1:1)*sign*anchor.x+(gk?0:clamp(s.ball.x*.08,-3,3))
    const z=sign*anchor.z+(gk?0:clamp(s.ball.z*.08,-5,5)-(s.holder?.side===side?sign*4:0))
    const b=s.bodies[p.id],d=Math.hypot(b.x-x,b.z-z)
    deviations.push(d);if(!gk)out.push(d);custom.push(Math.hypot(b.x-p.body.x,b.z-p.body.z))
  }
  const rms=a=>Math.sqrt(a.reduce((sum,d)=>sum+d*d,0)/a.length)
  return {rms:rms(deviations),outfieldRms:rms(out),deviationP95:quantile(deviations,.95),customAnchorRms:rms(custom)}
}
export function frame(s,mirror=false){
  const defenders=[1,2,3,4].map(i=>s.bodies['home-'+i]),keeper=s.bodies['away-0']
  const t=clamp((keeper.z+52.5)/(s.ball.z+52.5||1e-12),0,1)
  const bodies=Object.fromEntries(Object.entries(s.bodies).map(([id,b])=>[id,{x:b.x,z:b.z}]))
  return {tick:s.tick,holder:s.holder,ball:s.ball,events:s.events,bodies,shape:{home:shape(s,'home',mirror),away:shape(s,'away',mirror)},minSeparation:minSeparation(s.bodies),maxSpeed:Math.max(...Object.values(s.bodies).map(b=>Math.hypot(b.vx,b.vz))),lineWidth:Math.max(...defenders.map(b=>b.x))-Math.min(...defenders.map(b=>b.x)),lineDepth:Math.max(...defenders.map(b=>b.z))-Math.min(...defenders.map(b=>b.z)),keeperLineError:Math.abs(keeper.x-t*s.ball.x),goalSideHome:s.setup.players.filter(p=>p.side==='home'&&p.id!=='home-0'&&s.bodies[p.id].z>s.ball.z).length}
}
export function transitions(frames){
  let last=frames[0].holder?.side??null;const changes=[]
  for(const f of frames.slice(1))if(f.holder){if(last&&last!==f.holder.side)changes.push({tick:f.tick,from:last,to:f.holder.side});last=f.holder.side}
  return changes
}
export function passOutcomes(frames){
  const attempts=[];let pending=null
  for(const f of frames.slice(1)){
    if(pending&&f.holder){
      if(f.holder.id===pending.targetId){pending.completedTick=f.tick;pending.completed=true;pending=null}
      else {pending.unsuccessfulPossessionTick=f.tick;pending.firstHolderId=f.holder.id;pending=null}
    }
    for(const e of f.events)if(e.kind==='pass'){
      pending={tick:e.tick,actorId:e.playerId,targetId:e.targetId,side:e.playerId.split('-')[0],completed:false};attempts.push(pending)
    }
  }
  return attempts
}
export function summarize(frames){
  const settled=frames.filter(f=>f.tick>=120),changes=transitions(frames)
  const loss=changes.find(e=>e.from==='home'),gain=changes.find(e=>e.to==='home')
  let recovery=null
  if(loss){
    let streak=0;recovery=frames.at(-1).tick>=loss.tick+240?false:null
    for(const f of frames.filter(f=>f.tick>loss.tick&&f.tick<=loss.tick+240)){
      streak=f.shape.home.rms<=6?streak+1:0
      if(streak>=60){recovery=f.tick-loss.tick;break}
    }
  }
  const a=frames[0],b=frames[Math.min(360,frames.length-1)],r=frames[Math.min(120,frames.length-1)]
  const events={};for(const f of frames)for(const e of f.events)events[e.kind]=(events[e.kind]??0)+1
  const pairs=['home-10','home-6'];const progress=pairs.map(id=>a.bodies[id].z-r.bodies[id].z)
  return {eventCounts:events,passes:passOutcomes(frames),confirmedSideChanges:changes,firstHomeGainTick:gain?.tick??null,firstHomeLossTick:loss?.tick??null,transitionDecisionLatency:'UNSUPPORTED: no director/assignment fields in M2.1',recoveryWithin240:recovery===null?'CENSORED':recovery,shape:Object.fromEntries(['home','away'].map(side=>[side,{settledRmsP50:quantile(settled.map(f=>f.shape[side].rms),.5),settledRmsP95:quantile(settled.map(f=>f.shape[side].rms),.95),settledOutfieldRmsP95:quantile(settled.map(f=>f.shape[side].outfieldRms),.95),settledActorDeviationP95Max:Math.max(...settled.map(f=>f.shape[side].deviationP95)),maxRms:Math.max(...frames.map(f=>f.shape[side].rms)),customAnchorRmsP95:quantile(settled.map(f=>f.shape[side].customAnchorRms),.95)}])),minSeparation:Math.min(...frames.map(f=>f.minSeparation)),maxSpeed:Math.max(...frames.map(f=>f.maxSpeed)),homeBallProgress360:a.ball.z-b.ball.z,counterRunnersProgress120:progress,counterRunnersSeparation120:Math.abs(r.bodies[pairs[0]].x-r.bodies[pairs[1]].x),goalSideHome180:frames[Math.min(180,frames.length-1)].goalSideHome,lineWidthMaxSettled:Math.max(...settled.map(f=>f.lineWidth)),lineDepthMaxSettled:Math.max(...settled.map(f=>f.lineDepth)),keeperLineErrorP95:quantile(frames.map(f=>f.keeperLineError),.95),maxBallHeight:Math.max(...frames.map(f=>f.ball.y)),flightReachable:frames.some(f=>f.ball.y>.11)&&frames.some(f=>f.events.some(e=>e.kind==='contact')),keeperSaveCatchDive:'UNSUPPORTED: no physical goalkeeper contract'}
}
export function execute(f,{capture=true,onState=()=>{},timer=()=>globalThis.performance.now()}={}){
  let s=validateFixture(f);const frames=[],fnv=[],times=[]
  onState(s);fnv.push(stateHash(s));if(capture)frames.push(frame(s,f.mirror))
  for(const input of f.inputs){
    const before=timer();s=stepSimulation(s,input);times.push(timer()-before)
    onState(s);fnv.push(stateHash(s));if(capture)frames.push(frame(s,f.mirror))
  }
  return {state:s,frames,fnv,times,metrics:capture?summarize(frames):null}
}

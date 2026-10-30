import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {createSimulation,stepSimulation,stateHash,NEUTRAL_INPUT,M21_RULES} from '../lib/league/simulation.ts'
import {createTeamSetup} from '../lib/league/team-contract.ts'
const out='docs/quality/m2-1/architecture-resolution',runs=[],receptions=[]
for(const seed of [4,42,43]){
 let s=createSimulation(createTeamSetup('automatic'),seed,M21_RULES),loose=0,longest=0,episode=0,changes=0,claims=0,lastSide=s.holder.side,minSeparation=Infinity
 const initial=globalThis.structuredClone(s.bodies),events={}
 for(let tick=1;tick<=1800;tick++){
  const before=s;s=stepSimulation(s,{...NEUTRAL_INPUT})
  if(!s.holder){loose++;episode++;longest=Math.max(longest,episode)}else{if(!before.holder)claims++;episode=0;if(lastSide!==s.holder.side)changes++;lastSide=s.holder.side}
  for(const e of s.events)events[e.kind]=(events[e.kind]??0)+1
  const bodies=Object.values(s.bodies);for(let i=0;i<22;i++)for(let j=i+1;j<22;j++)minSeparation=Math.min(minSeparation,Math.hypot(bodies[i].x-bodies[j].x,bodies[i].z-bodies[j].z))
 }
 runs.push({seed,ticks:1800,looseTicks:loose,longestLooseEpisode:longest,teamChanges:changes,reacquisitions:claims,events,minSeparation,activePlayers:Object.keys(s.bodies).filter(id=>Math.hypot(s.bodies[id].x-initial[id].x,s.bodies[id].z-initial[id].z)>.01).length,finalHash:stateHash(s)})
}
const fixtures=JSON.parse(await readFile(`${out}/reception-before.json`,'utf8'))
for(const fixture of fixtures){
 const initial=createSimulation(createTeamSetup('automatic'),fixture.seed,M21_RULES)
 let s={...initial,...fixture.checkpoint,rulesVersion:M21_RULES,setup:initial.setup,team:{...initial.team,phase:'away',previousActor:'away-5',previousAction:{...NEUTRAL_INPUT}}},acquiredAt=null
 const trace=[]
 while(s.tick<415){s=stepSimulation(s,{...NEUTRAL_INPUT});const b=s.bodies['away-9'],v=s.interaction.velocity;trace.push({tick:s.tick,ball:s.ball,receiver:b,relativeVelocity:{x:v.x-b.vx,z:v.z-b.vz},distance:Math.hypot(b.x-s.ball.x,b.z-s.ball.z),heightEligible:s.ball.y<.35,blocked:s.interaction.blockedClaims.includes('away-9'),holder:s.holder,events:s.events});if(s.holder?.id==='away-9'){acquiredAt=s.tick;break}}
 assert.ok(acquiredAt!==null&&acquiredAt<=415)
 receptions.push({seed:fixture.seed,releaseTick:371,oldAcquisitionTick:825,oldLooseTicks:454,acquiredAt,newLooseTicks:acquiredAt-371,trace})
}
await writeFile(`${out}/integrated-metrics.json`,JSON.stringify({rules:M21_RULES,timestamp:new Date().toISOString(),runs,receptions},null,2)+'\n');console.log(JSON.stringify({runs,receptions:receptions.map(({trace,...r})=>({...r,traceTicks:trace.length}))},null,2))

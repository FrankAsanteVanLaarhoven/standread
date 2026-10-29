import {writeFileSync,existsSync} from 'node:fs'
import {createSimulation,stepSimulation,stateHash,normalizeInput,recordReplay,M13_RULES,SIMULATION_RULES} from '../lib/league/simulation.ts'
import {TRAINING_SETUP} from '../lib/league/play-session.ts'
import {createTeamSimulation,stepTeamSimulation} from '../experiments/m21/team.ts'
const out='docs/quality/m2-1/architecture-resolution'
if(existsSync(`${out}/reception-before.json`))throw new Error('Frozen pre-change evidence already exists; do not overwrite')
const inputs=Array.from({length:600},(_,i)=>normalizeInput({x:i<40?.5:0,z:i<80?-.5:0,sprint:i<30,passTargetId:i===100?'wing':null,shoot:i===160,selectId:i===250?'support':null,pause:i===200||i===220,reset:i===400}))
for(const rules of [SIMULATION_RULES,M13_RULES]){
 let state=createSimulation(TRAINING_SETUP,42,rules)
 const hashes=inputs.map(input=>{state=stepSimulation(state,input);return stateHash(state)})
 writeFileSync(`${out}/frozen/${rules}.json`,JSON.stringify({replay:recordReplay(TRAINING_SETUP,42,inputs,rules),hashes},null,2)+'\n')
}
const cases=[]
for(const seed of [42,43]){
 let state=createTeamSimulation(seed),checkpoint
 const trace=[]
 for(let tick=1;tick<=825;tick++){
  if(tick===371)checkpoint=globalThis.structuredClone(state.simulation)
  const previous=state.simulation;state=stepTeamSimulation(state)
  if(tick>=371){const s=state.simulation,b=s.bodies['away-9'],v=s.interaction.velocity
   trace.push({tick,ball:s.ball,receiver:b,relativeVelocity:{x:v.x-b.vx,z:v.z-b.vz},distance:Math.hypot(b.x-s.ball.x,b.z-s.ball.z),heightEligible:s.ball.y<.35,blocked:(s.interaction.blockedClaims??[]).includes('away-9'),holder:s.holder,events:s.events,previousBall:previous.ball})}
 }
 cases.push({seed,checkpoint,trace})
}
writeFileSync(`${out}/reception-before.json`,JSON.stringify(cases,null,2)+'\n')
console.log('Frozen V1/V2 600-tick differential oracles and both tick370 reception checkpoints')

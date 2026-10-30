import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import PlayStadium from '../../components/os/league/play-stadium'
import { stateHash } from '../../lib/league/simulation.ts'
import type { PlaySession } from '../../lib/league/play-session'
import { advanceTeamClock, createTeamSimulation, stepTeamSimulation, recordTeamReplay, replayTeamSimulation } from './team.ts'

let clock={state:createTeamSimulation(334461),pending:0}
const initial=structuredClone(clock.state.simulation.bodies)
const session={get state(){return clock.state.simulation},cues:{},running:true} as unknown as PlaySession
const metrics=globalThis as typeof globalThis & {m21Ready?:boolean;m21Stats?:unknown;m21Probe?:()=>unknown;m21Fault?:'freeze'|'lag'}
let last=performance.now()
// Experiment driver owns fixed ticks. No useFrame, animation or draw callback steps rules.
setInterval(()=>{
  const now=performance.now()
  if(metrics.m21Fault!=='freeze')clock=advanceTeamClock(clock,(now-last)/1000*(metrics.m21Fault==='lag'?2:1),metrics.m21Fault==='lag'?1:120)
  last=now
  metrics.m21Ready=true
  metrics.m21Stats={tick:clock.state.simulation.tick,players:clock.state.simulation.setup.players.length,
    movingPlayers:Object.values(clock.state.simulation.bodies).filter(b=>Math.hypot(b.vx,b.vz)>.01).length,
    displacedPlayers:Object.entries(clock.state.simulation.bodies).filter(([id,b])=>Math.hypot(b.x-initial[id].x,b.z-initial[id].z)>.01).length,
    catchupDebtSeconds:clock.pending,bodies:clock.state.simulation.bodies}
},1000/60)
function Benchmark(){
  const [failed,setFailed]=useState(false)
  useEffect(()=>{
    try{const gl=document.createElement('canvas').getContext('webgl2');if(!gl)setFailed(true);else gl.getExtension('WEBGL_lose_context')?.loseContext()}catch{setFailed(true)}
    const lost=()=>setFailed(true)
    document.addEventListener('webglcontextlost',lost,true)
    return ()=>document.removeEventListener('webglcontextlost',lost,true)
  },[])
  return <><h1>Standread — M2.1 local benchmark · 22 synthetic players</h1><div className="stage">{failed?<div role="alert"><p>Standread benchmark graphics unavailable. Enable WebGL in a supported browser, then retry.</p><a href="/">Reload benchmark</a></div>:<PlayStadium session={session} camera="tactical" />}</div></>
}
createRoot(document.getElementById('root')!).render(<Benchmark />)

metrics.m21Probe=()=>{
  let state=createTeamSimulation(42)
  const hashes=[]
  for(let i=0;i<180;i++){state=stepTeamSimulation(state);hashes.push(stateHash(state))}
  for(const hz of [30,60,144]){
    let c={state:createTeamSimulation(42),pending:0},observed=0
    for(let frame=0;frame<hz*3;frame++){
      c=advanceTeamClock(c,1/hz,1)
      if(c.state.simulation.tick>observed){if(stateHash(c.state)!==hashes[observed++])throw Error('Browser trajectory divergence')}
      while(c.pending+1e-10>=1/60){c=advanceTeamClock(c,0,1);if(stateHash(c.state)!==hashes[observed++])throw Error('Browser catchup divergence')}
    }
    if(observed!==180)throw Error('Browser tick loss')
  }
  const replay=recordTeamReplay(42,180)
  if(stateHash(replayTeamSimulation(replay))!==stateHash(state))throw Error('Browser replay divergence')
  return {ticks:180,schedules:[30,60,144],finalHash:stateHash(state),trajectoryHash:replay.trajectoryHash}
}

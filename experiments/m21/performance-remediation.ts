import {performance} from 'node:perf_hooks'
import {writeFileSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import * as baseline from './team.baseline.ts'
import * as current from './team.ts'
const phase=process.argv[2]??'after'
const measure=<S>(engine:{createTeamSimulation:(seed:number)=>S;stepTeamSimulation:(state:S)=>S})=>{
 let state=engine.createTeamSimulation(42)
 for(let i=0;i<2000;i++)state=engine.stepTeamSimulation(state)
 const times=[]
 for(let i=0;i<10000;i++){const start=performance.now();state=engine.stepTeamSimulation(state);times.push(performance.now()-start)}
 times.sort((a,b)=>a-b)
 return {samples:times.length,p50:times[4999],p95:times[9499],p99:times[9899]}
}
const batches=[]
for(let batch=0;batch<5;batch++){
 if(phase==='before')batches.push({baseline:measure(baseline)})
 else if(batch%2)batches.push({current:measure(current),baseline:measure(baseline)})
 else batches.push({baseline:measure(baseline),current:measure(current)})
}
const median=(v:number[])=>[...v].sort((a,b)=>a-b)[Math.floor(v.length/2)]
const baselineP95=median(batches.map(b=>b.baseline.p95)),currentP95=phase==='before'?null:median(batches.map(b=>b.current!.p95))
const report={phase,node:process.version,timestamp:new Date().toISOString(),unit:'ms; warmed simulation stepping only, no hashing/rendering',batches,baselineMedianP95:baselineP95,currentMedianP95:currentP95,ratio:currentP95===null?null:currentP95/baselineP95,sourceHashes:Object.fromEntries(['team.baseline.ts','team.ts','tactics.ts','interaction.ts','motor.ts'].map(f=>[f,createHash('sha256').update(readFileSync(new URL(f,import.meta.url))).digest('hex')]))}
writeFileSync(`docs/quality/m2-1/remediation/performance-${phase}.json`,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2))

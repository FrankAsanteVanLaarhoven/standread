import {performance} from 'node:perf_hooks'
import {writeFile,readFile,mkdtemp,rm} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import * as core from '../lib/league/simulation.ts'
import {pathToFileURL} from 'node:url'
const oracleDir=await mkdtemp('experiments/m21/performance-oracle-')
const frozen='docs/quality/m2-1/architecture-resolution/frozen/'
let baselineSource=await readFile('experiments/m21/team.baseline.ts','utf8')
baselineSource=baselineSource.replaceAll("'../../lib/league/motor.ts'","'./motor.ts'").replaceAll("'../../lib/league/football-interaction.ts'","'./football-interaction.ts'").replaceAll('../../lib/','../../../lib/')
await writeFile(`${oracleDir}/team.ts`,baselineSource)
for(const file of ['motor.ts','football-interaction.ts']){let source=await readFile(frozen+'lib__league__'+file+'.source','utf8');source=source.replaceAll("'./laws.ts'","'../../../lib/league/laws.ts'").replaceAll("'./possession.ts'","'../../../lib/league/possession.ts'").replaceAll("'./simulation.ts'","'../../../lib/league/simulation.ts'");await writeFile(`${oracleDir}/${file}`,source)}
const base=await import(pathToFileURL(`${process.cwd()}/${oracleDir}/team.ts`).href)
const stage=process.argv[2]??'final'
const team=core.M21_RULES?await import('../lib/league/team-contract.ts'):null
const setup=team?team.createTeamSetup('automatic'):base.createTeamSimulation(42).simulation.setup
function measure(kind){let s=kind==='baseline'?base.createTeamSimulation(42):core.createSimulation(setup,42,core.M21_RULES??core.M13_RULES)
 const step=kind==='baseline'?base.stepTeamSimulation:s=>core.stepSimulation(s,{...core.NEUTRAL_INPUT})
 for(let i=0;i<2000;i++)s=step(s)
 const samples=[];for(let i=0;i<10000;i++){const t=performance.now();s=step(s);samples.push(performance.now()-t)}samples.sort((a,b)=>a-b)
 return {p50:samples[4999],p95:samples[9499],p99:samples[9899]}}
const batches=[];for(let i=0;i<5;i++){if(i%2){const integrated=measure('integrated');batches.push({integrated,baseline:measure('baseline')})}else{const baseline=measure('baseline');batches.push({baseline,integrated:measure('integrated')})}}
const median=a=>a.sort((a,b)=>a-b)[2],baseline=median(batches.map(b=>b.baseline.p95)),integrated=median(batches.map(b=>b.integrated.p95))
const files=['lib/league/simulation.ts','lib/league/motor.ts','lib/league/football-interaction.ts','experiments/m21/team.baseline.ts',...(team?['lib/league/team-contract.ts','lib/league/team-policy.ts','lib/league/team-collision.ts']:[])]
const report={stage,timestamp:new Date().toISOString(),node:process.version,warmup:2000,samplesPerBatch:10000,batches,baselineMedianP95:baseline,integratedMedianP95:integrated,ratio:integrated/baseline,gate:{maxRatio:1.25,maxP95Ms:.25},passed:integrated/baseline<=1.25&&integrated<=.25,baselineProvenance:'Frozen pre-edit motor+interaction plus unchanged experimental-v2 team policy; hot baseline does not import modified handlers',scope:core.M21_RULES?'Integrated authoritative22player stepping; no rendering/replay hashing':'Pre-team legacy22player neutral stepping; not team performance',sourceHashes:Object.fromEntries(await Promise.all(files.map(async f=>[f,createHash('sha256').update(await readFile(f)).digest('hex')])))}
await writeFile(`docs/quality/m2-1/architecture-resolution/${stage}-performance.json`,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2))

await rm(oracleDir,{recursive:true,force:true})

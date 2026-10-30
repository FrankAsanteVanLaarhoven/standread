// Frozen experimental-v2 mutations. Corrected-v3 coverage: test-m21-behavior-mutations.mjs.
import assert from 'node:assert/strict'
import {readFile,writeFile,unlink} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
const root=new URL('../',import.meta.url)
const core=new URL('experiments/m21/team.baseline.ts',root),tests=new URL('experiments/m21/team.baseline.test.ts',root)
const source=await readFile(core,'utf8'), suite=await readFile(tests,'utf8')
const mutations=[
 ['render delta','30 60 144',s=>s.replace('stepTeamSimulation(state: TeamState)','stepTeamSimulation(state: TeamState, renderDelta=1/60)').replace('false,1 / 60,!keeper)','false,renderDelta,!keeper)').replace('state=stepTeamSimulation(state);pending','state=stepTeamSimulation(state,elapsed);pending')],
 ['frozen away','clone immutability',s=>s.replace('stepBody(b,(tx-b.x)*0.5,(tz-b.z)*0.5,false,1 / 60,!keeper)',"p.side==='away'?{...b}:stepBody(b,(tx-b.x)*0.5,(tz-b.z)*0.5,false,1 / 60,!keeper)")],
 ['seed removal','seed identity',s=>s.replace('return {rulesVersion:TEAM_RULES,seed,config:{...CONFIG},initialStateHash','return {rulesVersion:TEAM_RULES,config:{...CONFIG},initialStateHash')],
 ['axis reversal','axis orientation',s=>s.replace('(tx-b.x)*0.5,(tz-b.z)*0.5','-(tx-b.x)*0.5,-(tz-b.z)*0.5')],
 ['away pass relabel removed','both sides held pass',s=>s.replace("const swap=s.holder?.side==='away'",'const swap=false')],
 ['loose ball side priority','tied loose ball',s=>s.replace("const actor=s.holder?.id ?? s.setup.players.find(p=>p.side==='home')!.id",'const actor=s.holder?.id ?? s.interaction?.kick?.playerId ?? s.controlledId').replace("const swap=s.holder?.side==='away'","const swap=side==='away'")],
 ['double interaction','contacts rules authority',s=>s.replace('const canonicalHolder=',"stepInteraction({previous:result.interaction,setup:view,bodies:result.bodies,before:s.bodies,holder:result.holder,ball:result.ball,controlledId:actor,input,previousInput:input,tick,playTick:s.playTicks+1})\n  const canonicalHolder=")],
 ['trajectory verification removed','seed identity',s=>s.replace("if(stateHash(r)!==stateHash(expected))", "if(r.finalStateHash!==expected.finalStateHash)")],
]
function run(file,pattern){const r=spawnSync(process.execPath,['--experimental-strip-types','--test',`--test-name-pattern=${pattern}`,file.pathname],{cwd:root,encoding:'utf8',timeout:30000});assert.equal(r.error,undefined);return {status:r.status,output:r.stdout+r.stderr}}
for(const [name,pattern,transform] of mutations){
 const baseline=run(tests,pattern);assert.equal(baseline.status,0,baseline.output)
 process.stdout.write(`BASELINE ${name}\n${baseline.output}\n`)
 const changed=transform(source);assert.notEqual(changed,source,`mutation applied: ${name}`)
 const mutant=new URL(`experiments/m21/mutant-${process.pid}.ts`,root),test=new URL(`experiments/m21/mutant-${process.pid}.test.ts`,root)
 try{
  await writeFile(mutant,changed)
  const selectedSuite=name==='double interaction'?suite.split('\n').filter(line=>!line.includes('source.match(')&&!line.includes('assert.doesNotMatch(source,')).join('\n'):suite
  await writeFile(test,selectedSuite.replaceAll('./team.baseline.ts',`./mutant-${process.pid}.ts`))
  const r=run(test,pattern);assert.equal(r.status,1,`${name} survived\n${r.output}`)
  assert.match(r.output,/ERR_ASSERTION|ZodError/);assert.doesNotMatch(r.output,/ERR_MODULE_NOT_FOUND|SyntaxError/)
  process.stdout.write(`MUTANT ${name}\n${r.output}\nKILLED ${name} (baseline independently passed)\n`)
 }finally{await unlink(mutant);await unlink(test)}
}

import assert from 'node:assert/strict'
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
const sourceFiles=['team.ts','tactics.ts','interaction.ts','motor.ts','team.test.ts','behavior.test.ts']
const sources=Object.fromEntries(await Promise.all(sourceFiles.map(async f=>[f,await readFile(`experiments/m21/${f}`,'utf8')])))
const cases=[
 ['pursuit disabled','team.ts','recovery acquires','recovery exceeded240',s=>s.replace('const target=pursuitTarget(s,p.id);tx=target.x;tz=target.z','tx=Math.max(-30,Math.min(30,s.ball.x));tz=Math.max(-48,Math.min(48,s.ball.z))')],
 ['eligibility disabled','interaction.ts','possession eligibility','continuous-contest reclaim oscillation',s=>s.replaceAll('!interaction.blockedClaims!.includes(p.id) && ','')],
 ['pressure choice disabled','tactics.ts','pressure selection','marked receiver chosen over objectively safer',s=>s.replace('return best?.id??null',"return s.setup.players.filter(p=>p.side===s.setup.players.find(q=>q.id===actor)!.side&&p.id!==actor&&!p.id.endsWith('-0'))[6].id")],
 ['separation capped at three','tactics.ts','separation resolves dense22','dense overlap remains',s=>s.replace('iteration<512','iteration<3').replace('if(ids.length>=3)','if(false)')],
 ['avoidance disabled','tactics.ts','avoidance is applied','authority omitted avoidance',s=>s.replace('return {x:x+ax,z:z+az}','return {x,z}')],
 ['lane origin blindspot','tactics.ts','pressure lane rejects','near-passer obstructed lane',s=>s.replace('lane=Math.min(lane,Math.hypot(rival.x-origin.x-t*dx,rival.z-origin.z-t*dz))','if(t>.05&&t<.95)lane=Math.min(lane,Math.hypot(rival.x-origin.x-t*dx,rival.z-origin.z-t*dz))')],
 ['corner lattice disabled','tactics.ts','separation bounds full-squad','corner recovery exceeds4m',s=>s.replace('if(ids.length>=3)','if(false)')],
 ['render delta' ,'team.ts','30 60 144','Expected values',s=>s.replace('stepTeamSimulation(state: TeamState)','stepTeamSimulation(state: TeamState, renderDelta=1/60)').replace('false,1 / 60,!keeper)','false,renderDelta,!keeper)').replace('state=stepTeamSimulation(state);pending','state=stepTeamSimulation(state,elapsed);pending')],
 ['frozen away','team.ts','clone immutability','Expected',s=>s.replace('stepBody(b,wish.x,wish.z,false,1 / 60,!keeper)',"p.side==='away'?{...b}:stepBody(b,wish.x,wish.z,false,1 / 60,!keeper)")],
 ['seed removal','team.ts','seed identity','ZodError',s=>s.replace('return {rulesVersion:TEAM_RULES,seed,config:{...CONFIG},initialStateHash','return {rulesVersion:TEAM_RULES,config:{...CONFIG},initialStateHash')],
 ['axis reversal','team.ts','axis orientation','assert.ok',s=>s.replace('stepBody(b,wish.x,wish.z','stepBody(b,-wish.x,-wish.z')],
 ['away pass relabel removed','team.ts','both sides held pass','Expected',s=>s.replace("const swap=s.holder?.side==='away'",'const swap=false')],
 ['loose ball side priority','team.ts','tied loose ball','Expected',s=>s.replace("const actor=s.holder?.id ?? s.setup.players.find(p=>p.side==='home')!.id",'const actor=s.holder?.id ?? s.interaction?.kick?.playerId ?? s.controlledId').replace("const swap=s.holder?.side==='away'","const swap=s.setup.players.find(p=>p.id===actor)!.side==='away'")],
 ['double interaction','team.ts','contacts rules authority','Expected',s=>s.replace('const canonicalHolder=',"stepInteraction({previous:result.interaction,setup:view,bodies:result.bodies,before:s.bodies,holder:result.holder,ball:result.ball,controlledId:actor,input,previousInput:input,tick,playTick:s.playTicks+1})\n  const canonicalHolder=")],
 ['trajectory verification removed','team.ts','seed identity','Missing expected exception',s=>s.replace('if(stateHash(r)!==stateHash(expected))','if(r.finalStateHash!==expected.finalStateHash)')],
]
function run(path,pattern){
 const r=spawnSync(process.execPath,['--experimental-strip-types','--test',`--test-name-pattern=${pattern}`,path],{encoding:'utf8',timeout:30000})
 assert.equal(r.error,undefined)
 return {status:r.status,output:r.stdout+r.stderr}
}
const summary=[]
for(const [name,file,pattern,reason,transform] of cases){
 const suite=name==='pursuit disabled'||name==='eligibility disabled'||name==='pressure choice disabled'||name==='separation capped at three'||name==='avoidance disabled'||name==='lane origin blindspot'||name==='corner lattice disabled'?'behavior.test.ts':'team.test.ts'
 const baseline=run(`experiments/m21/${suite}`,pattern);assert.equal(baseline.status,0,baseline.output)
 const changed=transform(sources[file]);assert.notEqual(changed,sources[file],`${name}: mutation not applied`)
 const dir=await mkdtemp('experiments/m21/mutant-')
 try{
  for(const f of sourceFiles){
   let source=f===file?changed:sources[f]
   if(name==='double interaction'&&f==='team.test.ts')source=source.split('\n').filter(l=>!l.includes('source.match(')&&!l.includes('assert.doesNotMatch(source,')).join('\n')
   await writeFile(`${dir}/${f}`,source.replaceAll('../../lib/','../../../lib/'))
  }
  const mutant=run(`${dir}/${suite}`,pattern)
  assert.equal(mutant.status,1,`${name} survived\n${mutant.output}`)
  assert.match(mutant.output,/ERR_ASSERTION|ZodError/)
  assert.doesNotMatch(mutant.output,/ERR_MODULE_NOT_FOUND|SyntaxError|ReferenceError/)
  assert.ok(mutant.output.includes(reason),`${name}: wrong failure reason\n${mutant.output}`)
  summary.push({name,mutatedFile:file,test:pattern,baselinePassed:true,detected:true,expectedReason:reason})
  process.stdout.write(`KILLED ${name}\n${mutant.output}\n`)
 }finally{await rm(dir,{recursive:true,force:true})}
}
await writeFile('docs/quality/m2-1/remediation/mutations.json',JSON.stringify(summary,null,2)+'\n')
console.log(`${summary.length} independently targeted mutations detected`)

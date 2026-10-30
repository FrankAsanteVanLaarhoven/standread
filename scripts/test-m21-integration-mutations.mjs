import assert from 'node:assert/strict'
import {readdir,readFile,writeFile,mkdtemp,rm} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
const stage=process.argv[2]??'final'
const cases=[{stage:'I1',name:'foreign state guard',file:'simulation.ts',test:'I1 refuses',reason:'Missing expected exception',change:s=>s.replace("if ('team' in state || (state.interaction && ('blockedClaims' in state.interaction || 'receiving' in state.interaction)))",'if (false)')}]
cases.push({stage:'I2',name:'role validation removed',file:'simulation.ts',test:'I2 explicit',reason:'Missing expected exception',change:s=>s.replace('validateTeamSetup(parsed as SimulationSetup & {team:TeamConfig})','(parsed as SimulationSetup & {team:TeamConfig}).team')})
cases.push({stage:'I3',name:'receiver braking removed',file:'team-policy.ts',test:'I3 original moving',reason:'moving receiver missed registered window',change:s=>s.replace('if(p.id===receivingId)wish={x:0,z:0}','if(false&&p.id===receivingId)wish={x:0,z:0}')})
cases.push({stage:'I4',name:'pressure choice removed',file:'team-policy.ts',suite:'team-integrated-behavior.test.ts',test:'pressure selection',reason:'marked receiver chosen over objectively safer',change:s=>s.replace('return best?.id??null',"return s.setup.players.filter(p=>p.side===s.setup.players.find(q=>q.id===actor)!.side&&p.id!==actor&&(s.team?.roles[p.id]??'M')!=='GK')[6].id")})
cases.push({stage:'I5',name:'separation disabled',file:'football-interaction.ts',suite:'team-integrated-behavior.test.ts',test:'separation resolves dense22',reason:'dense overlap remains',change:s=>s.replace('if(args.team)resolveSeparation(bodies,setup.players.map(p=>p.id));else separatePlayers','if(false)resolveSeparation(bodies,setup.players.map(p=>p.id));else separatePlayers')})
cases.push({stage:'I5',name:'eligibility disabled',file:'football-interaction.ts',suite:'team-integrated-behavior.test.ts',test:'possession eligibility',reason:'continuous-contest reclaim oscillation',change:s=>s.replaceAll('(!args.team||!interaction.blockedClaims!.includes(p.id))','true')})
cases.push({stage:'I6',name:'pause guard removed',file:'simulation.ts',test:'I6 manual controls',reason:'paused playTicks advanced',change:s=>s.replace('if (paused) return','if (false) return')})
cases.push({stage:'I6',name:'replay final verification removed',file:'simulation.ts',test:'I6 manual controls',reason:'Missing expected exception',change:s=>s.replace('if (stateHash(state) !== replay.finalStateHash)','if (false)')})
cases.push({stage:'I6',name:'record before commit',file:'play-session.ts',test:'I6 selection while',reason:'recording changed after rejected advance',change:s=>s.replace('captured.push(input)','this.inputs.push(input)')})
cases.push({stage:'I6',name:'expired receiving retained',file:'team-policy.ts',test:'I6 receiving version',reason:'expired receiving intent still applied',change:s=>s.replace('s.playTicks+1<=s.interaction.receiving.until','true')})
cases.push({stage:'I6',name:'deflection ignored',file:'football-interaction.ts',test:'I6 receiving version',reason:'deflection retained obsolete',change:s=>s.replace("holder||events.some(e=>e.kind==='collision')",'holder')})
cases.push({stage:'I6',name:'airborne claim allowed',file:'football-interaction.ts',test:'I6 receiving never',reason:'airborne ball claimed outside eligibility',change:s=>s.replace('if (ball.y < 0.35)','if (true)')})
cases.push({stage:'I6',name:'AI passing absent in manual mode',file:'team-policy.ts',test:'I6 manual route',reason:'human mode disabled AI passing',change:s=>s.replace("team.control!=='neutral'&&!input.selectId","team.control==='automatic'&&!input.selectId")})
const selected=stage==='final'?cases:cases.filter(c=>c.stage===stage)
const files=(await readdir('lib/league')).filter(f=>f.endsWith('.ts')&&(!f.endsWith('.test.ts')||f.startsWith('team-integration')||f.startsWith('team-integrated-')))
const source=Object.fromEntries(await Promise.all(files.map(async f=>[f,await readFile(`lib/league/${f}`,'utf8')])))
const run=(dir,pattern,suite='team-integration.test.ts')=>spawnSync(process.execPath,['--experimental-strip-types','--test',`--test-name-pattern=${pattern}`,`${dir}/${suite}`],{encoding:'utf8',timeout:30000})
const results=[]
for(const c of selected){
 const baseline=run('lib/league',c.test,c.suite);assert.equal(baseline.status,0,baseline.stdout+baseline.stderr)
 const changed=c.change(source[c.file]);assert.notEqual(changed,source[c.file],`${c.name} not applied`)
 const dir=await mkdtemp('lib/league/m21-mutant-')
 try{
  for(const f of files)await writeFile(`${dir}/${f}`,(f===c.file?changed:source[f]).replaceAll('../../docs/','../../../docs/'))
  const mutant=run(dir,c.test,c.suite),output=mutant.stdout+mutant.stderr
  assert.equal(mutant.error,undefined);assert.equal(mutant.status,1,output);assert.match(output,/ERR_ASSERTION/);assert.ok(output.includes(c.reason),output);assert.doesNotMatch(output,/ERR_MODULE_NOT_FOUND|SyntaxError|ReferenceError/)
  results.push({name:c.name,test:c.test,baselinePassed:true,killed:true,reason:c.reason});console.log(`KILLED ${c.name}\n${output}`)
 }finally{await rm(dir,{recursive:true,force:true})}
}
await writeFile(`docs/quality/m2-1/architecture-resolution/${stage}-mutations.json`,JSON.stringify(results,null,2)+'\n')

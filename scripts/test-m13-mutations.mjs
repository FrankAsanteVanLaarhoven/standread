import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
const root = process.cwd(), results = []
const mutants = [
  { name: 'render-dependent v2 movement', file: 'simulation.ts', test: 'M1.3 replay every tick', reason: /ERR_ASSERTION/,
    change: s => s.replace('stepSimulation(state: SimulationState, raw: SimulationInput)', 'stepSimulation(state: SimulationState, raw: SimulationInput, renderDelta = TICK_SECONDS)').replace('action, TICK_SECONDS, state.movedId','action, renderDelta, state.movedId').replace('stepSimulation(state, inputForTick(state.tick, state))','stepSimulation(state, inputForTick(state.tick, state), elapsedSeconds)') },
  { name: 'early physical ball release', file: 'football-interaction.ts', test: 'M1.3 release occurs exactly', reason: /ball stays attached|no early release/,
    change: s => s.replace('playTick >= kick.contact)', 'playTick >= kick.contact - 1)') },
  { name: 'incorrect rig contact timing', file: 'football-interaction.ts', test: 'M1.3 release occurs exactly', reason: /release and toe-contact timing/,
    change: s => s.replace('const elapsed = playTicks - active.start', 'const elapsed = playTicks - active.start - 1') },
  { name: 'held Pass rearmed', file: 'play-session.ts', test: 'M1.3 held Pass survives', reason: /held pass rearmed/,
    change: s => s.replace('} else if (!this.held) {', '} else {') },
  { name: 'broken sprint animation transition', file: 'football-interaction.ts', test: 'M1.3 animation blends', reason: /animation transition missing: sprint/,
    change: s => s.replace("speed < 5.5 ? 'run' : 'sprint'", "speed < 5.5 ? 'run' : 'run'") },
  { name: 'replay trajectory verification removed', file: 'simulation.ts', test: 'M1.3 replay every tick', reason: /Missing expected exception/,
    change: s => s.replace("if (trajectoryHash !== replay.trajectoryHash) throw new Error('Replay trajectory mismatch')", 'void trajectoryHash') },
]
for (const mutant of mutants) {
  const directory = await mkdtemp(path.join(root, '.m1-mutation-'))
  try {
    await cp(path.join(root,'lib/league'),directory,{recursive:true})
    const target=path.join(directory,mutant.file), original=await readFile(target,'utf8'), changed=mutant.change(original)
    assert.notEqual(changed,original,`Mutation must apply: ${mutant.name}`)
    await writeFile(target,changed)
    const run=spawnSync(process.execPath,['--experimental-strip-types','--test',`--test-name-pattern=${mutant.test}`,path.join(directory,'m13.test.ts')],{encoding:'utf8',timeout:30000})
    const log=run.stdout+run.stderr
    assert.equal(run.error,undefined);assert.equal(run.status,1,`Survived ${mutant.name}\n${log}`)
    assert.doesNotMatch(log,/ERR_MODULE_NOT_FOUND|SyntaxError|ENOENT/);assert.match(log,mutant.reason)
    results.push({name:mutant.name,detected:true});process.stdout.write(`KILLED: ${mutant.name}\n`)
  } finally { await rm(directory,{recursive:true,force:true}) }
}
const output=process.env.STANDREAD_TEST_RESULTS_DIR || 'docs/quality/m1-3'
await mkdir(output,{recursive:true});await writeFile(path.join(output,'mutations.json'),JSON.stringify(results,null,2)+'\n')

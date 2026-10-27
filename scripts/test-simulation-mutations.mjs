import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const mutants = [
  {
    name: 'render delta owns simulation time', file: 'simulation.ts',
    transform: source => source
      .replace('stepSimulation(state: SimulationState, raw: SimulationInput)', 'stepSimulation(state: SimulationState, raw: SimulationInput, renderDelta = TICK_SECONDS)')
      .replace('action, TICK_SECONDS, state.movedId', 'action, renderDelta, state.movedId')
      .replace('stepSimulation(state, inputForTick(state.tick, state))', 'stepSimulation(state, inputForTick(state.tick, state), elapsedSeconds)'),
    test: '30, 60, 144 Hz',
  },
  {
    name: 'coordinate axis sign reversed', file: 'simulation-space.ts',
    transform: source => source.replace('x: -point.z', 'x: point.z'),
    test: 'coordinate boundary aligns',
  },
  {
    name: 'replay seed removed', file: 'simulation.ts',
    transform: source => source.replace("provenance: 'synthetic-simulation', seed,\n    initialState,", "provenance: 'synthetic-simulation',\n    initialState,"),
    test: 'JSON replay preserves',
  },
  {
    name: '3D introduces independent gameplay movement', file: 'simulation-view.ts',
    transform: source => source.replace('const snapshot = leagueSnapshot(state)', 'const snapshot = leagueSnapshot(state)\n  for (const player of snapshot.players) player.x += 0.1'),
    test: '2D and 3D projections have one authority',
  },
]

for (const mutant of mutants) {
  const directory = await mkdtemp(path.join(root, '.m1-mutation-'))
  try {
    await cp(path.join(root, 'lib/league'), directory, { recursive: true })
    const target = path.join(directory, mutant.file)
    const original = await readFile(target, 'utf8')
    const changed = mutant.transform(original)
    assert.notEqual(changed, original, `${mutant.name}: mutation must apply`)
    await writeFile(target, changed)
    const result = spawnSync(process.execPath, [
      '--experimental-strip-types', '--test', `--test-name-pattern=${mutant.test}`,
      path.join(directory, 'simulation.test.ts'),
    ], { cwd: root, encoding: 'utf8', timeout: 30000 })
    const output = `${result.stdout}\n${result.stderr}`
    assert.equal(result.error, undefined, `${mutant.name}: runner error`)
    assert.equal(result.status, 1, `${mutant.name}: mutant survived\n${output}`)
    assert.match(output, /ERR_ASSERTION|ZodError/, `${mutant.name}: failed for an unexpected reason\n${output}`)
    assert.doesNotMatch(output, /ERR_MODULE_NOT_FOUND|SyntaxError/, `${mutant.name}: infrastructure failure`)
    process.stdout.write(`KILLED: ${mutant.name}\n`)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

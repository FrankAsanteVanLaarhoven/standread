import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const mutants = [
  { name: 'wrong rendered coordinate sign', file: 'player-pose.ts', transform: s => s.replace('...position, yaw:', '...position, x: -position.x, yaw:') },
  { name: 'independent renderer movement', file: 'player-pose.ts', transform: s => s.replace('...position, yaw:', '...position, x: position.x + state.tick * 0.01, yaw:') },
  { name: 'live input leaks into replay', file: 'play-session.ts', transform: s => s.replace('this.playback ? this.playback.inputs[state.tick] : normalizeInput(read(state))', 'normalizeInput(read(state))') },
]
for (const mutant of mutants) {
  const directory = await mkdtemp(path.join(root, '.m1-mutation-'))
  try {
    await cp(path.join(root, 'lib/league'), directory, { recursive: true })
    const file = path.join(directory, mutant.file), original = await readFile(file, 'utf8'), changed = mutant.transform(original)
    assert.notEqual(changed, original)
    await writeFile(file, changed)
    const result = spawnSync(process.execPath, ['--experimental-strip-types', '--test', path.join(directory, 'play-session.test.ts')], { encoding: 'utf8', timeout: 30000 })
    const output = result.stdout + result.stderr
    assert.equal(result.error, undefined)
    assert.equal(result.status, 1, `Survived: ${mutant.name}`)
    assert.doesNotMatch(output, /ERR_MODULE_NOT_FOUND|SyntaxError/)
    assert.match(output, /ERR_ASSERTION|Live input must not alter playback/)
    process.stdout.write(`KILLED: ${mutant.name}\n`)
  } finally { await rm(directory, { recursive: true, force: true }) }
}

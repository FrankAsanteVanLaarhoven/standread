import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const mutants = [
  { name: 'M1 remove Pass latch', file: 'lib/league/play-session.ts', transform: s => s.replace('} else if (!this.held) {', '} else {'),
    test: 'keyboard: held Pass', fileTest: 'play-session.test.ts' },
  { name: 'M2 rearm on possession change', file: 'lib/league/play-session.ts',
    transform: s => s.replace('  pass.observe(raw.passTargetId)', '  if (state.controlledId !== state.setup.controlledId) pass.held = false\n  pass.observe(raw.passTargetId)'),
    test: 'keyboard: held Pass', fileTest: 'play-session.test.ts' },
  { name: 'M3 never rearm after release', file: 'lib/league/play-session.ts',
    transform: s => s.replace('if (this.held) this.released = true\n      this.held = false; this.target = null', 'return'),
    test: 'keyboard: releasing Pass', fileTest: 'play-session.test.ts' },
  { name: 'M4 move Pass triggering into renderer', file: 'components/os/league/play-stadium.tsx',
    transform: s => s.replace("import { PlaySession }", "import { PlaySession, deviceInput }").replace('const state = session.state', "session.advance(1 / 60, state => deviceInput(new Set(['KeyE']), null, state, session.passAction))\n    const state = session.state"),
    test: 'stadium renderer cannot trigger Pass', fileTest: 'renderer-authority.test.ts' },
]
for (const mutant of mutants) {
  const directory = await mkdtemp(path.join(root, '.m1-mutation-'))
  try {
    await mkdir(path.join(directory, 'lib'), { recursive: true })
    await cp(path.join(root, 'lib/league'), path.join(directory, 'lib/league'), { recursive: true })
    await mkdir(path.join(directory, 'components/os/league'), { recursive: true })
    await cp(path.join(root, 'components/os/league/play-stadium.tsx'), path.join(directory, 'components/os/league/play-stadium.tsx'))
    const file = path.join(directory, mutant.file), original = await readFile(file, 'utf8'), changed = mutant.transform(original)
    assert.notEqual(changed, original, `${mutant.name}: mutation must apply`)
    await writeFile(file, changed)
    const result = spawnSync(process.execPath, ['--experimental-strip-types', '--test', `--test-name-pattern=${mutant.test}`,
      path.join(directory, 'lib/league', mutant.fileTest)], { cwd: root, encoding: 'utf8', timeout: 30000 })
    const output = result.stdout + result.stderr
    assert.equal(result.error, undefined)
    assert.equal(result.status, 1, `Survived: ${mutant.name}\n${output}`)
    assert.doesNotMatch(output, /ERR_MODULE_NOT_FOUND|SyntaxError|ENOENT/)
    assert.match(output, /ERR_ASSERTION/)
    // Verify the intended assertion, rather than counting an arbitrary failure.
    const reason = mutant.name.startsWith('M4') ? /Renderer must only consume snapshots/
      : mutant.name.startsWith('M3') ? /releasing Pass/ : /possession changes must not rearm held Pass/
    assert.match(output, reason)
    process.stdout.write(`KILLED: ${mutant.name}\n`)
  } finally { await rm(directory, { recursive: true, force: true }) }
}

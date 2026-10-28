import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
const output = resolve(process.env.STANDREAD_TEST_RESULTS_DIR || 'docs/quality/release-hardening-1/console-mutations')
mkdirSync(output, { recursive: true })
const results = []
for (const mutation of ['application', 'analytics-lookalike']) {
  const env = { ...process.env, STANDREAD_BROWSER_CONSOLE_MUTATION: mutation, STANDREAD_TEST_RESULTS_DIR: `${output}/${mutation}` }
  delete env.STANDREAD_TEST_ORIGIN // Negative controls may only target the disposable local fixture.
  const run = spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/test-training-browser.mjs'], { env, encoding: 'utf8', timeout: 120000 })
  writeFileSync(`${output}/${mutation}.log`, `${run.stdout || ''}\n${run.stderr || ''}`)
  assert.equal(run.error, undefined, 'Mutation runner must execute, not time out')
  const report = JSON.parse(readFileSync(`${env.STANDREAD_TEST_RESULTS_DIR}/browser-results.json`, 'utf8'))
  assert.equal(run.status, 1)
  assert.equal(report.status, 'FAIL')
  assert.match(report.failure, /Unexpected application console errors/)
  if (mutation === 'application') assert.match(report.failure, /STANDREAD_UNEXPECTED_APPLICATION_ERROR/)
  else assert.match(report.failure, /argumentCount: 1/)
  results.push({ mutation, detected: true, failure: report.failure })
}
writeFileSync(`${output}/results.json`, JSON.stringify(results, null, 2) + '\n')
process.stdout.write('PASS: application console error and Analytics-lookalike mutations detected by actual browser suite\n')

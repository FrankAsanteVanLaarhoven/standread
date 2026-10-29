import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'
import { chromium } from '@playwright/test'
import { createSimulation, normalizeInput, recordReplay, replaySimulation, stateHash, stepSimulation, M13_RULES, SIMULATION_RULES } from '../lib/league/simulation.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outputDirectory = path.resolve(root, process.env.STANDREAD_TEST_RESULTS_DIR ?? 'docs/quality/m1-core')
await mkdir(outputDirectory, { recursive: true })
const setup = {
  players: [
    { id: 'home', side: 'home', body: { x: 0, z: 0, vx: 0, vz: 0, yaw: 0 } },
    { id: 'target', side: 'home', body: { x: 8, z: -4, vx: 0, vz: 0, yaw: 0 } },
  ],
  controlledId: 'home', holder: { id: 'home', side: 'home' }, ball: { x: 0, y: 0.11, z: 0 },
}
const rules = process.env.STANDREAD_SIMULATION_RULES ?? SIMULATION_RULES
assert.ok([SIMULATION_RULES, M13_RULES].includes(rules), 'Unsupported benchmark rules')
const seed = 334461
let randomState = seed
function randomAxis() {
  randomState ^= randomState << 13; randomState ^= randomState >>> 17; randomState ^= randomState << 5
  return (randomState >>> 0) / 0xffffffff * 2 - 1
}
const commands = Array.from({ length: 600 }, (_, tick) => normalizeInput({
  x: tick < 50 ? 0.6 : tick > 300 ? randomAxis() : 0,
  z: tick < 50 ? -0.8 : tick > 300 ? randomAxis() : 0, sprint: tick < 30,
  passTargetId: tick === 70 ? 'target' : null, shoot: tick === 160,
  pause: tick === 180 || tick === 220, reset: tick === 280,
}))
const replay = recordReplay(setup, seed, commands, rules)
const expected = replaySimulation(replay)
let state = createSimulation(setup, seed, rules)
const tickHashes = commands.map(input => { state = stepSimulation(state, input); return stateHash(state) })
const bundle = await build({
  absWorkingDir: root, bundle: true, platform: 'browser', format: 'iife', minify: true, write: false,
  stdin: { contents: `import * as core from './lib/league/simulation.ts'; globalThis.standreadM1 = core;`, resolveDir: root },
})
const browser = await chromium.launch({ headless: true })
try {
  const corePage = await browser.newPage()
  const coreErrors = []
  corePage.on('pageerror', error => coreErrors.push(error.message))
  await corePage.goto('about:blank')
  await corePage.addScriptTag({ content: bundle.outputFiles[0].text })
  const browserResult = await corePage.evaluate(({ setup, seed, commands, replay, rules }) => {
    const core = globalThis.standreadM1
    let state = core.createSimulation(setup, seed, rules)
    const durations = [], hashes = []
    let firstState
    const events = []
    for (const input of commands) {
      const started = globalThis.performance.now()
      state = core.stepSimulation(state, input)
      firstState ??= state
      durations.push(globalThis.performance.now() - started)
      hashes.push(core.stateHash(state)); events.push(...state.events)
    }
    const result = core.replaySimulation(replay)
    const scheduleHashes = []
    for (const hz of [30, 60, 144]) {
      let clock = core.createClock(core.createSimulation(setup, seed, rules))
      for (let frame = 0; frame < hz * 10; frame += 1) {
        clock = core.advanceClock(clock, 1 / hz, tick => commands[tick])
      }
      scheduleHashes.push(core.stateHash(clock.state))
    }
    durations.sort((a, b) => a - b)
    return {
      hashes, firstState, finalHash: core.stateHash(result.state), events, scheduleHashes,
      stepMs: { p50: durations[300], p95: durations[570], max: durations[599] },
      userAgent: globalThis.navigator.userAgent,
    }
  }, { setup, seed, commands, replay: JSON.parse(JSON.stringify(replay)), rules })
  assert.deepEqual(browserResult.firstState, stepSimulation(createSimulation(setup, seed, rules), commands[0]))
  assert.deepEqual(browserResult.hashes, tickHashes)
  assert.deepEqual(browserResult.events, expected.events)
  assert.equal(browserResult.finalHash, replay.finalStateHash)
  assert.deepEqual(browserResult.scheduleHashes, Array(3).fill(replay.finalStateHash))
  assert.deepEqual(coreErrors, [])

  const report = {
    classification: 'Versioned core Node/Chromium verification, not a 3D FPS or device-latency benchmark', rulesVersion: rules,
    hardware: { platform: os.platform(), arch: os.arch(), cpu: os.cpus()[0]?.model, logicalCpus: os.cpus().length },
    testBundleBytes: bundle.outputFiles[0].contents.length,
    testBundleGzipBytes: gzipSync(bundle.outputFiles[0].contents).length,
    browserVersion: browser.version(), nodeVersion: process.version,
    seed, ticks: commands.length, finalHash: replay.finalStateHash,
    browser: { ...browserResult, hashes: undefined, events: undefined, firstState: undefined },
    ui: [],
  }
  const origin = process.env.STANDREAD_TEST_ORIGIN
  if (origin) {
    for (const width of [390, 768, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      const errors = [], consoleErrors = [], failedResponses = []
      page.on('pageerror', error => errors.push(error.message))
      page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()) })
      page.on('response', response => {
        if (response.status() >= 400) failedResponses.push({ url: response.url(), status: response.status() })
      })
      // Isolate the changed movement adapter from live data availability.
      // Empty public-list data deliberately exercises the existing fallback squad.
      await page.route('**/api/fpl/bootstrap-static', route => route.fulfill({ json: { elements: [], teams: [], events: [] } }))
      await page.route('**/api/fpl/fixtures**', route => route.fulfill({ json: [] }))
      await page.goto(`${origin}/app?context=league`)
      await page.getByRole('button', { name: 'Play', exact: true }).waitFor({ state: 'visible' })
      await page.getByRole('button', { name: 'Play', exact: true }).click()
      const pitch = page.getByRole('img', { name: 'Night League pitch', exact: true })
      const ball = pitch.locator(':scope > circle').first()
      const before = Number(await ball.getAttribute('cy'))
      await page.keyboard.down('ArrowUp')
      await page.waitForTimeout(350)
      await page.keyboard.up('ArrowUp')
      const after = Number(await ball.getAttribute('cy'))
      assert.ok(after < before, `ArrowUp must move toward the attacking goal at ${width}px`)
      const pause = page.getByRole('button', { name: 'Playing', exact: true })
      await pause.focus()
      await page.keyboard.press('Enter')
      await page.getByRole('button', { name: 'Play', exact: true }).waitFor({ state: 'visible' })
      const overflow = await page.evaluate(() => Math.max(0, globalThis.document.documentElement.scrollWidth - globalThis.innerWidth))
      const routeJs = await page.evaluate(() => globalThis.performance.getEntriesByType('resource')
        .filter(entry => new URL(entry.name).pathname.startsWith('/_next/') && new URL(entry.name).pathname.endsWith('.js'))
        .map(entry => ({ url: entry.name, encodedBodySize: entry.encodedBodySize, transferSize: entry.transferSize })))
      assert.equal(overflow, 0)
      await page.screenshot({ path: path.join(outputDirectory, `league-${width}.png`), fullPage: true })
      assert.deepEqual(errors, [])
      report.ui.push({ width, height: 900, before, after, overflow, pageErrors: errors, consoleErrors, failedResponses,
        routeJsEncodedBytes: routeJs.reduce((total, entry) => total + entry.encodedBodySize, 0),
        routeJsTransferBytes: routeJs.reduce((total, entry) => total + entry.transferSize, 0),
      })
      await page.close()
    }
  }
  await writeFile(path.join(outputDirectory, 'browser-results.json'), `${JSON.stringify(report, null, 2)}\n`)
  process.stdout.write(`PASS: Chromium/Node hashes match for 600 ticks; seed ${seed}; hash ${replay.finalStateHash}\n`)
  process.stdout.write(`Core step time (ms): ${JSON.stringify(browserResult.stepMs)}\n`)
  if (origin) process.stdout.write('PASS: legacy movement and keyboard pause at 390, 768 and 1280 px\n')
} finally {
  await browser.close()
}

import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import { freePort, localProcessEnv } from './auth-test-fixture.mjs'
import { replaySimulation } from '../lib/league/simulation.ts'

let origin = process.env.STANDREAD_TEST_ORIGIN
let server
const output = process.env.STANDREAD_TEST_RESULTS_DIR || 'docs/quality/m1-renderer'
await mkdir(output, { recursive: true })
if (!origin) {
  const port = await freePort()
  origin = `http://127.0.0.1:${port}`
  server = spawn('pnpm', ['exec', 'next', 'start', '-p', String(port), '-H', '127.0.0.1'], {
    detached: process.platform !== 'win32', stdio: 'ignore',
    env: localProcessEnv({ VERCEL_ENV: 'preview', VERCEL_URL: 'preview.example.test', VERCEL_PROJECT_PRODUCTION_URL: 'production.example.test', PREVIEW_BETTER_AUTH_SECRET: 'preview-only-public-ci-fixture-never-deploy', PREVIEW_DATABASE_URL: 'postgresql://preview_fixture:fixture_password@preview-db.example.test/pr1' }),
  })
  let ready = false
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) break
    try { if ((await globalThis.fetch(origin + '/play')).ok) { ready = true; break } } catch { /* Startup only. */ }
    await new Promise(resolve => globalThis.setTimeout(resolve, 100))
  }
  if (!ready) { if (server.pid) process.kill(process.platform === 'win32' ? server.pid : -server.pid, 'SIGTERM'); throw new Error('Training test server unavailable; run the production fixture build first') }
}
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const report = { scope: 'Local production /play; synthetic training only; software WebGL; no hardware gamepad or device latency claim', viewports: [] }
try {
  for (const width of [390, 768, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    await page.addInitScript(() => {
      globalThis.testDrawTimes = new Set()
      const requestFrame = globalThis.requestAnimationFrame.bind(globalThis)
      globalThis.requestAnimationFrame = callback => requestFrame(time => { globalThis.testFrameTime = time; callback(time) })
      for (const Constructor of [globalThis.WebGLRenderingContext, globalThis.WebGL2RenderingContext]) {
        if (!Constructor) continue
        for (const method of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
          const original = Constructor.prototype[method]
          if (!original) continue
          Constructor.prototype[method] = function (...args) {
            if (globalThis.testFrameTime) globalThis.testDrawTimes.add(globalThis.testFrameTime)
            return original.apply(this, args)
          }
        }
      }
    })
    const errors = [], consoleErrors = [], failed = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()) })
    page.on('response', r => { if (r.status() >= 400) failed.push({ path: new URL(r.url()).pathname, status: r.status() }) })
    await page.goto(origin + '/play')
    await page.getByRole('heading', { name: 'Don’t just watch. Enter the game.' }).waitFor()
    await page.locator('canvas').waitFor()
    await page.waitForTimeout(2000)
    const surface = page.getByLabel('Training controls', { exact: true })
    const renderer = page.getByTestId('training-renderer')
    const tickAfter = async tick => page.waitForFunction(tick => Number(globalThis.document.querySelector('[data-testid="training-renderer"]').getAttribute('data-tick')) > tick, tick, { timeout: 15000 })
    const movingBefore = async z => page.waitForFunction(z => Number(globalThis.document.querySelector('[data-testid="training-renderer"]').getAttribute('data-player-z')) < z, z, { timeout: 15000 })
    const state = async () => ({ tick: Number(await renderer.getAttribute('data-tick')), hash: await renderer.getAttribute('data-state-hash'), z: Number(await renderer.getAttribute('data-player-z')) })
    await page.getByRole('button', { name: 'Start training', exact: true }).click()
    await surface.focus()
    const before = await state()
    await page.keyboard.down('KeyW'); await movingBefore(before.z); await page.keyboard.up('KeyW')
    const after = await state()
    assert.ok(after.z < before.z, 'keyboard movement must update canonical state')
    await page.getByRole('button', { name: 'Pause training', exact: true }).click()
    await page.waitForTimeout(150)
    const paused = await state()
    await page.getByRole('button', { name: '2D tactical', exact: true }).click()
    await page.getByRole('img', { name: 'Shared simulation tactical pitch', exact: true }).waitFor()
    await page.waitForTimeout(200)
    assert.deepEqual(await state(), paused, 'switching renderers must preserve state and time')
    await page.getByRole('button', { name: '3D stadium', exact: true }).click()
    await page.locator('canvas').waitFor()
    assert.deepEqual(await state(), paused)
    for (const camera of ['tactical', 'player', 'broadcast']) {
      await page.getByLabel('Camera', { exact: true }).selectOption(camera)
      await page.waitForTimeout(200)
      if (camera === 'player' && width === 1280) await page.screenshot({ path: `${output}/player-follow-1280.png`, fullPage: true })
      assert.deepEqual(await state(), paused, 'camera must not alter state')
    }
    await page.screenshot({ path: `${output}/stadium-${width}.png`, fullPage: true })
    await page.getByRole('button', { name: 'Replay recording', exact: true }).click()
    await page.getByText('Replay complete', { exact: false }).first().waitFor({ timeout: 15000 })
    assert.equal((await state()).hash, paused.hash, 'visible replay must finish at original hash')
    await page.getByRole('button', { name: 'Reset training', exact: true }).click()
    await page.getByRole('button', { name: 'Start training', exact: true }).click()
    const up = page.getByRole('button', { name: 'Move up', exact: true })
    await up.hover(); await page.mouse.down(); await movingBefore(0); await page.mouse.up()
    assert.ok((await state()).z < 0, 'on-screen pointer controls must move player')
    await page.getByRole('button', { name: 'Pass', exact: true }).hover(); await page.mouse.down(); await tickAfter((await state()).tick); await page.mouse.up()
    await page.getByRole('button', { name: 'Pause training', exact: true }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download replay', exact: true }).click()
    const file = await download
    assert.equal(file.suggestedFilename(), 'standread-training-replay.json')
    const inputStream = await file.createReadStream(), chunks = []
    for await (const chunk of inputStream) chunks.push(chunk)
    const replay = JSON.parse(Buffer.concat(chunks).toString())
    assert.equal(replay.provenance, 'synthetic-simulation')
    assert.ok(replay.inputs.some(i => i.passTargetId))
    assert.equal(replay.finalStateHash, (await state()).hash)
    await page.getByRole('button', { name: 'Reset training', exact: true }).click()
    await page.getByRole('button', { name: 'Start training', exact: true }).click()
    await surface.focus(); await page.keyboard.press('Space'); await tickAfter((await state()).tick)
    await page.getByRole('button', { name: 'Pause training', exact: true }).click()
    const shotDownload = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download replay', exact: true }).click()
    const shot = await shotDownload, shotChunks = []
    for await (const chunk of await shot.createReadStream()) shotChunks.push(chunk)
    assert.ok(JSON.parse(Buffer.concat(shotChunks).toString()).inputs.some(i => i.shoot), 'keyboard shoot must enter recorded inputs')
    if (width === 1280) {
      // Exercise physical input ownership through the actual UI. Use 2D while
      // waiting for canonical ticks so software-GPU speed cannot mask the bug.
      report.passHolds = []
      for (const device of ['keyboard', 'touch', 'gamepad']) {
        await page.getByRole('button', { name: 'Reset training', exact: true }).click()
        await page.getByRole('button', { name: '2D tactical', exact: true }).click()
        await page.evaluate(() => {
          globalThis.testPad = { connected: true, mapping: 'standard', axes: [0, 0], buttons: Array.from({ length: 10 }, () => ({ pressed: false })) }
          Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => [globalThis.testPad] })
        })
        await page.getByRole('button', { name: 'Start training', exact: true }).click()
        await surface.focus()
        const hold = async () => {
          if (device === 'keyboard') await page.keyboard.down('KeyE')
          else if (device === 'gamepad') await page.evaluate(() => { globalThis.testPad.buttons[0].pressed = true })
          else { await page.getByRole('button', { name: 'Pass', exact: true }).hover(); await page.mouse.down() }
        }
        const release = async () => {
          if (device === 'keyboard') await page.keyboard.up('KeyE')
          else if (device === 'gamepad') await page.evaluate(() => { globalThis.testPad.buttons[0].pressed = false })
          else await page.mouse.up()
        }
        const tick = async () => Number(await renderer.getAttribute('data-tick'))
        const untilTick = async target => page.waitForFunction(target => Number(globalThis.document.querySelector('[data-testid="training-renderer"]').getAttribute('data-tick')) >= target, target, { timeout: 60000 })
        await hold()
        // Anchor the hold window to canonical reception, not command dispatch:
        // a busy browser may deliver the key after the old window already elapsed.
        await page.waitForFunction(() => globalThis.document.querySelector('[data-testid="training-renderer"]')?.getAttribute('data-controlled-id') === 'support', null, { timeout: 15000 })
        await untilTick(await tick() + 180)
        assert.equal(await renderer.getAttribute('data-controlled-id'), 'support', `${device}: hold must not pass back`)
        await page.keyboard.press('KeyP')
        await page.getByRole('button', { name: 'Start training', exact: true }).waitFor()
        await page.waitForTimeout(150)
        const holdPaused = await state()
        await page.keyboard.press('KeyC')
        await page.waitForTimeout(150)
        assert.deepEqual(await state(), holdPaused, 'camera changes while Pass is held must preserve paused state')
        await page.keyboard.press('KeyP')
        await page.getByRole('button', { name: 'Pause training', exact: true }).waitFor()
        await untilTick(holdPaused.tick + 60)
        assert.equal(await renderer.getAttribute('data-controlled-id'), 'support', 'resume must not generate a phantom pass')
        await release()
        await untilTick(await tick() + 2)
        await hold()
        await untilTick(await tick() + 60)
        await page.keyboard.press('KeyP')
        await page.getByRole('button', { name: 'Start training', exact: true }).waitFor()
        await release(); await page.waitForTimeout(50)
        await hold(); await page.waitForTimeout(50)
        const rearmTick = await tick()
        await page.keyboard.press('KeyP')
        await page.getByRole('button', { name: 'Pause training', exact: true }).waitFor()
        await untilTick(rearmTick + 60)
        await release()
        await page.getByRole('button', { name: 'Pause training', exact: true }).click()
        const passDownload = page.waitForEvent('download')
        await page.getByRole('button', { name: 'Download replay', exact: true }).click()
        const passFile = await passDownload, passChunks = []
        for await (const chunk of await passFile.createReadStream()) passChunks.push(chunk)
        const heldRecording = JSON.parse(Buffer.concat(passChunks).toString())
        const verified = replaySimulation(heldRecording)
        const passes = verified.events.filter(e => e.kind === 'pass')
        assert.equal(passes.length, 3, `${device}: one pass per press, including release/repress while paused`)
        assert.equal(heldRecording.finalStateHash, (await state()).hash)
        report.passHolds.push({ device, passTicks: passes.map(e => e.tick), trajectoryHash: heldRecording.trajectoryHash, status: 'PASS' })
      }
      await page.getByRole('button', { name: '3D stadium', exact: true }).click()
      await page.locator('canvas').waitFor()
    }
    // Virtual standard browser gamepad. No physical hardware claim.
    await page.getByRole('button', { name: 'Reset training', exact: true }).click()
    await page.evaluate(() => {
      globalThis.testPad = { connected: true, mapping: 'standard', axes: [0, -1], buttons: Array.from({ length: 10 }, () => ({ pressed: false })) }
      Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => [globalThis.testPad] })
    })
    await page.getByRole('button', { name: 'Start training', exact: true }).click()
    await movingBefore(0)
    assert.ok((await state()).z < 0)
    await page.evaluate(() => { globalThis.testPad.buttons[4].pressed = true })
    await page.waitForFunction(() => globalThis.document.querySelector('[data-testid="training-renderer"]')?.getAttribute('data-controlled-id') === 'wing', null, { timeout: 5000 })
    assert.equal(await renderer.getAttribute('data-controlled-id'), 'wing')
    await page.waitForTimeout(250)
    assert.equal(await renderer.getAttribute('data-controlled-id'), 'wing', 'held gamepad selection must not oscillate')
    await page.evaluate(() => { globalThis.testPad.buttons[4].pressed = false })
    const startMeasurement = await page.evaluate(() => globalThis.performance.now())
    await page.waitForTimeout(2000)
    await page.waitForFunction(start => [...globalThis.testDrawTimes].filter(t => t >= start).length >= 3, startMeasurement, { timeout: 15000 })
    const measurementSeconds = (await page.evaluate(() => globalThis.performance.now()) - startMeasurement) / 1000
    const drawTimes = await page.evaluate(start => [...globalThis.testDrawTimes].filter(t => t >= start).sort((a,b)=>a-b), startMeasurement)
    const intervals = drawTimes.slice(1).map((t,i)=>t-drawTimes[i]).sort((a,b)=>a-b)
    assert.ok(intervals.length > 1, 'actual WebGL draw submissions required')
    const renderPerformance = { scope: 'At least 2 seconds and 3 draw frames in Chromium software WebGL; not a hardware GPU benchmark', measurementSeconds, frames: drawTimes.length, fps: 1000 / (intervals.reduce((a,b)=>a+b,0) / intervals.length), frameP95Ms: intervals[Math.floor(intervals.length*0.95)] }
    await page.evaluate(() => { globalThis.testPad.buttons[9].pressed = true })
    await page.getByRole('button', { name: 'Start training', exact: true }).waitFor()
    await page.evaluate(() => { globalThis.testPad.buttons[9].pressed = false; globalThis.testPad.axes[1] = 0 })
    const overflow = await page.evaluate(() => Math.max(0, globalThis.document.documentElement.scrollWidth - globalThis.innerWidth))
    assert.equal(overflow, 0)
    const resources = await page.evaluate(() => globalThis.performance.getEntriesByType('resource').filter(e => new URL(e.name).pathname.endsWith('.js')).map(e => ({ path: new URL(e.name).pathname, encoded: e.encodedBodySize, transfer: e.transferSize })))
    assert.deepEqual(errors, [])
    assert.ok(failed.every(r => r.path === '/_vercel/insights/script.js' && r.status === 404), 'unexplained resource errors are not allowed')
    report.viewports.push({ width, keyboardBefore: before, keyboardAfter: after, pauseState: paused, overflow, pageErrors: errors, consoleErrors, failedResponses: failed, renderPerformance, jsEncodedBytes: resources.reduce((a,e)=>a+e.encoded,0), jsTransferBytes: resources.reduce((a,e)=>a+e.transfer,0), tests: ['keyboard', 'pointer', 'gamepad-standard-virtual', 'gamepad-pause', 'gamepad-player-switch', 'camera-state-invariance', '2d-3d-state-invariance', 'recorded-pass', 'recorded-shoot', 'replay-hash', 'download', 'reset'] })
    await page.close()
  }
  const fallback = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const fallbackErrors = []
  fallback.on('pageerror', error => fallbackErrors.push(error.message))
  await fallback.addInitScript(() => {
    const original = globalThis.HTMLCanvasElement.prototype.getContext
    globalThis.HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return /webgl/.test(type) ? null : original.call(this, type, ...args)
    }
  })
  await fallback.goto(origin + '/play')
  await fallback.getByRole('alert').filter({ hasText: 'WebGL is unavailable' }).waitFor()
  const initialHash = await fallback.getByTestId('training-renderer').getAttribute('data-state-hash')
  await fallback.getByRole('button', { name: '2D tactical', exact: true }).click()
  await fallback.getByRole('img', { name: 'Shared simulation tactical pitch', exact: true }).waitFor()
  assert.equal(await fallback.getByTestId('training-renderer').getAttribute('data-state-hash'), initialHash)
  await fallback.getByRole('button', { name: 'Start training', exact: true }).click()
  await fallback.getByLabel('Training controls', { exact: true }).focus()
  await fallback.keyboard.down('KeyW'); await fallback.waitForTimeout(300); await fallback.keyboard.up('KeyW')
  assert.ok(Number(await fallback.getByTestId('training-renderer').getAttribute('data-player-z')) < 0)
  assert.deepEqual(fallbackErrors, [])
  await fallback.screenshot({ path: `${output}/webgl-fallback.png`, fullPage: true })
  report.webglFallback = { status: 'PASS', preservesState: true, twoDControlsWork: true, pageErrors: fallbackErrors }
  report.status = 'PASS'
} catch (e) { report.status = 'FAIL'; report.failure = e.message; throw e }
finally {
  await writeFile(`${output}/browser-results.json`, JSON.stringify(report, null, 2) + '\n'); await browser.close()
  if (server?.pid) { try { process.kill(process.platform === 'win32' ? server.pid : -server.pid, 'SIGTERM') } catch { /* Already exited. */ } }
}
process.stdout.write('PASS: responsive 3D training, shared 2D state, controls, cameras and replay at three viewports\n')

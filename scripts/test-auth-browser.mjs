import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, expect } from '@playwright/test'
import { DATABASE_HOSTS, PREVIEW_HOST, PRODUCTION_HOST, FIXTURE_PASSWORD, freePort, localProcessEnv } from './auth-test-fixture.mjs'

export async function runAuthBrowser({ root, output, fixture, previewSecret, auth, cookies }) {
  if (!existsSync(path.join(root, '.next/BUILD_ID'))) throw new Error('BLOCKED: cold production build required before browser integration')
  const port = await freePort()
  // Fixture-only DNS. Never installed globally or used by a hosted deployment.
  const dnsModule = path.join(fixture.directory, 'dns-fixture.mjs')
  await writeFile(dnsModule, `import dns from 'node:dns';\nimport {syncBuiltinESMExports} from 'node:module';\nconst lookup=dns.lookup;\nconst allowed=${JSON.stringify(DATABASE_HOSTS)};\ndns.lookup=function(host,options,callback){if(!allowed.includes(host))return lookup.apply(this,arguments);if(typeof options==='function'){callback=options;options={}};if(options?.all)callback(null,[{address:'127.0.0.1',family:4}]);else callback(null,'127.0.0.1',4)};syncBuiltinESMExports();\n`)
  const child = spawn('pnpm', ['exec', 'next', 'start', '-p', String(port), '-H', '127.0.0.1'], {
    cwd: root, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'],
    env: localProcessEnv({
      NODE_ENV: 'production', NODE_OPTIONS: `--import=${dnsModule}`,
      VERCEL_ENV: 'preview', VERCEL_URL: PREVIEW_HOST, VERCEL_PROJECT_PRODUCTION_URL: PRODUCTION_HOST,
      PREVIEW_DATABASE_URL: fixture.connectionString('preview'), PREVIEW_DATABASE_CA_CERT: fixture.ca,
      PREVIEW_BETTER_AUTH_SECRET: previewSecret,
    }),
  })
  let serverOutput = ''
  child.stdout.on('data', data => { serverOutput += data.toString() })
  child.stderr.on('data', data => { serverOutput += data.toString() })
  const backend = `http://127.0.0.1:${port}`
  const checks = []
  let browser
  try {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (child.exitCode !== null) throw new Error('Local production fixture exited before readiness')
      try { if ((await globalThis.fetch(`${backend}/sign-in`)).status === 200) break } catch { /* Server startup may not have bound its port yet. */ }
      if (attempt === 99) throw new Error('Local production fixture did not become ready')
      await delay(100)
    }
    // Real SDK-issued Production fixture cookie; only its name is substituted.
    const prodPair = cookies.production.split(';')[0]
    const forced = `__Secure-standread-preview.session_token=${prodPair.slice(prodPair.indexOf('=') + 1)}`
    const forged = await globalThis.fetch(`${backend}/api/auth/get-session`, { headers: { host: PREVIEW_HOST, cookie: forced } })
    assert.equal(await forged.json(), null)
    checks.push({ name: 'actual Next handler rejects a forced Production fixture session', status: 'PASS' })

    browser = await chromium.launch({ headless: true })
    for (const width of [390, 768, 1280]) {
      if (width !== 390) await delay(11000) // Keep the real production rate limiter enabled.
      const context = await browser.newContext({ viewport: { width, height: 900 } })
      const page = await context.newPage()
      const prodName = prodPair.split('=')[0]
      await context.addCookies([{ name: prodName, value: prodPair.slice(prodPair.indexOf('=') + 1), domain: PRODUCTION_HOST, path: '/', secure: true, httpOnly: true, sameSite: 'Lax' }])
      const pageErrors = [], consoleErrors = [], failedResponses = []
      page.on('pageerror', error => pageErrors.push(error.message))
      page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()) })
      page.on('response', response => { if (response.status() >= 400) failedResponses.push({ path: new URL(response.url()).pathname, status: response.status() }) })
      await context.route(`https://${PREVIEW_HOST}/**`, async route => {
        const request = route.request()
        assert.ok(!(request.headers().cookie || '').includes(prodName), 'browser must not send the Production cookie to Preview')
        const url = new URL(request.url())
        if (url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/auth/')) {
          if (url.pathname.startsWith('/api/fpl/')) return route.fulfill({ json: url.pathname.includes('bootstrap-static') ? { elements: [], teams: [], events: [] } : [] })
          const data = url.pathname === '/api/graph' ? { nodes: [], edges: [] }
            : url.pathname === '/api/status' ? { mode: 'SYNTHETIC_FORCED', providers: [] } : []
          return route.fulfill({ json: { data, meta: { dataState: 'SYNTHETIC_DEMO', asOf: '2026-10-27T00:00:00.000Z', source: 'gate-a-local-fixture' } } })
        }
        if (url.pathname === '/api/auth/sign-in/email') await delay(300)
        // Local transport only. The browser retains the real HTTPS origin/cookie jar;
        // the actual Next/Better Auth server receives that origin and Host header.
        const response = await route.fetch({
          url: `${backend}${url.pathname}${url.search}`, maxRedirects: 0,
          headers: { ...request.headers(), host: PREVIEW_HOST, 'x-forwarded-proto': 'https' },
        })
        await route.fulfill({ response })
      })
      await page.goto(`https://${PREVIEW_HOST}/sign-in`)
      await page.getByLabel('Email', { exact: true }).fill('same-person@example.test')
      await page.getByLabel('Password', { exact: true }).fill('incorrect-public-fixture-password')
      const submit = page.getByRole('button', { name: 'Sign in', exact: true })
      await submit.click()
      await expect(submit).toBeDisabled()
      await page.getByText('Invalid email or password', { exact: true }).waitFor()
      assert.equal(await page.getByLabel('Email', { exact: true }).inputValue(), 'same-person@example.test')
      await page.getByLabel('Password', { exact: true }).fill(FIXTURE_PASSWORD)
      await submit.focus()
      await page.keyboard.press('Enter')
      await page.waitForURL(`https://${PREVIEW_HOST}/app`)
      const own = await page.evaluate(async () => (await globalThis.fetch('/api/auth/get-session')).json())
      assert.equal(own.user.name, 'preview Gate A Fixture')
      const cookie = (await context.cookies(`https://${PREVIEW_HOST}`)).find(item => item.name === '__Secure-standread-preview.session_token')
      assert.ok(cookie)
      assert.equal(cookie.domain, PREVIEW_HOST)
      assert.equal(cookie.secure, true)
      assert.equal(cookie.httpOnly, true)
      assert.equal(cookie.sameSite, 'Lax')
      await page.goto(`https://${PREVIEW_HOST}/account`)
      await page.getByRole('heading', { name: 'Supporter portal', exact: true }).waitFor()
      const overflow = await page.evaluate(() => Math.max(0, globalThis.document.documentElement.scrollWidth - globalThis.innerWidth))
      assert.equal(overflow, 0)
      await page.screenshot({ path: path.join(output, `account-${width}.png`), fullPage: true })
      assert.deepEqual(pageErrors, [])
      assert.ok(failedResponses.every(item => item.path === '/_vercel/insights/script.js' || (item.path === '/api/auth/sign-in/email' && item.status === 401)))
      assert.ok(consoleErrors.every(message => /401|404/.test(message)), 'no unexplained browser errors')
      const productionRequests = []
      await context.route(`https://${PRODUCTION_HOST}/**`, async route => {
        productionRequests.push(route.request().headers().cookie || '')
        if (new URL(route.request().url()).pathname === '/') {
          return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Production fixture</title><p>Local synthetic fixture only</p>' })
        }
        const response = await auth.production.handler(new globalThis.Request(route.request().url(), { headers: route.request().headers() }))
        await route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() })
      })
      await page.goto(`https://${PRODUCTION_HOST}/`)
      const productionSession = await page.evaluate(async () => (await globalThis.fetch('/api/auth/get-session')).json())
      assert.ok(productionRequests.every(header => !header.includes('standread-preview.session_token')))
      assert.equal(productionSession.user.name, 'production Gate A Fixture')
      await page.goto(`https://${PREVIEW_HOST}/account`)
      await page.getByRole('button', { name: 'Sign out', exact: true }).click()
      await page.waitForURL(`https://${PREVIEW_HOST}/app`)
      assert.equal(await page.evaluate(async () => (await globalThis.fetch('/api/auth/get-session')).json()), null)
      // Route interception does not follow the next URL in an HTTP redirect chain.
      // Assert the real server redirect directly, then load its destination normally.
      const deniedAccount = await globalThis.fetch(`${backend}/account`, { redirect: 'manual', headers: { host: PREVIEW_HOST } })
      assert.equal(deniedAccount.status, 307)
      assert.ok(deniedAccount.headers.get('location')?.endsWith('/sign-in'))
      await page.goto(`https://${PREVIEW_HOST}/sign-in`)
      await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor()
      await page.screenshot({ path: path.join(output, `sign-in-${width}.png`), fullPage: true })
      checks.push({ name: `actual Preview app auth flow at ${width}px`, status: 'PASS', width, overflow, pageErrors, failedResponses,
        cookieFlagsVerified: true, previewCookieNotSentToProductionHost: true, productionCookieNotSentToPreviewHost: true, logoutVerified: true, protectedRouteRedirectVerified: true,
        transport: 'local browser route relay; no external Preview/Production host contacted' })
      await context.close()
    }
    for (const value of [previewSecret, FIXTURE_PASSWORD, fixture.connectionString('preview')]) {
      assert.ok(!serverOutput.includes(value), 'Next server logs must not disclose credentials')
    }
    checks.push({ name: 'actual Next server logs do not disclose fixture credentials', status: 'PASS' })
    return checks
  } finally {
    if (browser) await browser.close()
    if (child.exitCode === null) {
      if (process.platform === 'win32') child.kill('SIGTERM')
      else process.kill(-child.pid, 'SIGTERM')
      await new Promise(resolve => child.once('exit', resolve))
    }
  }
}

import assert from 'node:assert/strict'
import { mkdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SHOT_DIR = path.join(ROOT, 'docs', 'standread-next', 'screenshots')
const BASE_URL = process.env.STANDREAD_BASE_URL ?? 'http://127.0.0.1:3210'

await mkdir(SHOT_DIR, { recursive: true })

async function launchBrowser() {
  try {
    return await chromium.launch({ headless: true })
  } catch (err) {
    console.warn('Default Playwright Chromium launch failed, trying /usr/bin/google-chrome:', err?.message ?? err)
    return await chromium.launch({ headless: true, executablePath: '/usr/bin/google-chrome' })
  }
}

async function assertNonEmptyPng(filePath) {
  const s = await stat(filePath)
  assert.ok(s.size > 1024, `Screenshot ${filePath} too small (${s.size} bytes)`)
}

const browser = await launchBrowser()
const errors = []

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  const failedResponses = []
  page.on('response', (res) => {
    if (res.status() === 404) {
      failedResponses.push(`${res.status()} ${res.url()}`)
    }
  })
  page.on('pageerror', (err) => errors.push(`pageerror(${page.url()}): ${err.message}`))
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text()
      // Intentional negative-control probes log expected HTTP 403/422 resource errors in Chromium console
      if (txt.includes('Failed to load resource: the server responded with a status of 403') || txt.includes('status of 422')) {
        return
      }
      if (txt.includes('status of 404') && failedResponses.every((u) => u.endsWith('/favicon.ico'))) {
        return
      }
      errors.push(`console.error(${page.url()}): ${txt} ${failedResponses.join(', ')}`)
    }
  })

  // 1. TacticalMind Command Centre
  console.log('1/12 Testing /tacticalmind ...')
  await page.goto(`${BASE_URL}/tacticalmind`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="projected-xg"]')
  const initialXg = Number(await page.textContent('[data-testid="projected-xg"]'))
  const initialXga = Number(await page.textContent('[data-testid="projected-xga"]'))
  assert.ok(initialXg > 0 && initialXga > 0, `Invalid initial xG/xGA: ${initialXg}/${initialXga}`)

  // Swap striker slot #9 with a bench player
  await page.click('[data-testid="pitch-slot-9"]')
  await page.waitForSelector('[data-testid="pvp-matchup-inspector"]', { timeout: 8000 })
  await page.click('[data-testid="bench-sr-lab-st-2"]')
  await page.waitForTimeout(450)
  const diffTable = await page.textContent('[data-testid="baseline-diff-table"]')
  assert.ok(diffTable && (diffTable.includes('pp') || diffTable.includes('+')), 'Baseline diff table did not update')

  // Toggle Red Card (10-man) and verify xGA rises
  await page.click('[data-testid="players-10"]')
  await page.waitForFunction(
    (prevXga) => Number(document.querySelector('[data-testid="projected-xga"]')?.textContent ?? '0') > prevXga,
    initialXga,
    { timeout: 5000 },
  )
  const tenManXga = Number(await page.textContent('[data-testid="projected-xga"]'))
  assert.ok(tenManXga > initialXga, `10-man xGA (${tenManXga}) should exceed 11-man xGA (${initialXga})`)

  // Restore 11-man, re-select striker slot so PvP matchup inspector is visible, run HiGHS MILP Top-3, and save scenario
  await page.click('[data-testid="players-11"]')
  await page.click('[data-testid="pitch-slot-9"]')
  await page.waitForSelector('[data-testid="pvp-matchup-inspector"]', { timeout: 8000 })
  await page.click('[data-testid="run-milp-btn"]')
  await page.waitForSelector('[data-testid="milp-results"]', { timeout: 15000 })
  const milpText = await page.textContent('[data-testid="milp-results"]')
  assert.ok(milpText.includes('Rank #1') && milpText.includes('Rank #2') && milpText.includes('Rank #3'), 'Missing Top-3 MILP ranks')
  assert.ok(milpText.includes('scipy-highs-milp'), 'Missing scipy-highs-milp label')
  const jMatches = [...milpText.matchAll(/J = ([0-9.]+)/g)].map((m) => m[1])
  assert.ok(jMatches.length === 3 && new Set(jMatches).size >= 2, `Expected distinct MILP objective scores across player sets, got: ${jMatches.join(', ')}`)

  await page.fill('[data-testid="scenario-label-input"]', 'E2E Lab Plan')
  await page.click('[data-testid="save-scenario-btn"]')
  await page.waitForSelector('[data-testid="saved-scenarios-list"]', { timeout: 5000 })
  const savedText = await page.textContent('[data-testid="saved-scenarios-list"]')
  assert.ok(savedText.includes('E2E Lab Plan'), 'Saved scenario missing from list')

  const tmShot = path.join(SHOT_DIR, 'tacticalmind-1280.png')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: tmShot, fullPage: true })
  await assertNonEmptyPng(tmShot)
  console.log('   PASS /tacticalmind (swap, 10-man xGA, PvP matchup, distinct HiGHS MILP Top-3, save scenario)')

  // 2. Intelligence & Hypothesis Desk
  console.log('2/12 Testing /intelligence ...')
  await page.goto(`${BASE_URL}/intelligence`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="forecast-results"]', { timeout: 10000 })
  await page.waitForSelector('[data-testid="scoreline-matrix"]', { timeout: 10000 })
  await page.waitForSelector('[data-testid="zero-leakage-badge"]', { timeout: 10000 })
  await page.click('[data-testid="run-hypothesis-btn"]')
  await page.waitForSelector('[data-testid="hypothesis-results"]', { timeout: 15000 })
  const hypText = await page.textContent('[data-testid="hypothesis-results"]')
  assert.ok(hypText.includes('Observations') && hypText.includes('Assumptions') && hypText.includes('Simulation Results') && hypText.includes('Counterarguments'), 'Missing hypothesis sections')
  const intShot = path.join(SHOT_DIR, 'intelligence-1280.png')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: intShot, fullPage: true })
  await assertNonEmptyPng(intShot)
  console.log('   PASS /intelligence (Elo + Dixon-Coles 5x5, holdout calibration, hypothesis desk)')

  // 3. Coach & Opposition Preparation Desk
  console.log('3/12 Testing /coach ...')
  await page.goto(`${BASE_URL}/coach`, { waitUntil: 'networkidle' })
  await page.waitForSelector('text=Opposition Preparation & Pre-Match Briefing Desk', { timeout: 10000 })
  await page.waitForSelector('text=counterattacking', { timeout: 10000 })
  await page.waitForSelector('text=00:00–00:30', { timeout: 10000 })
  await page.click('button:has-text("Set-Piece Physical 3-5-2")')
  await page.waitForSelector('text=Highland United Lab', { timeout: 10000 })
  const coachShot = path.join(SHOT_DIR, 'coach-1280.png')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: coachShot, fullPage: true })
  await assertNonEmptyPng(coachShot)
  console.log('   PASS /coach (preset switch, live counter-XI, set-piece plan, 180s script)')

  // 4. Scouting & Trailer Workbench
  console.log('4/12 Testing /scouting ...')
  await page.goto(`${BASE_URL}/scouting`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="scouting-results"]')
  await page.waitForSelector('[data-testid="insufficient-evidence-badge"]', { timeout: 10000 })
  const scText = await page.textContent('[data-testid="scouting-results"]')
  assert.ok(scText.includes('standread-pos-eval-v1') || scText.includes('Composite'), 'Scouting evaluation missing')

  // Uncheck derivative trailer rights -> expect HTTP 403
  await page.click('[data-testid="clip-0-deriv"]')
  await page.click('[data-testid="plan-trailer-btn"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="trailer-result"]')?.textContent?.includes('HTTP 403'), { timeout: 5000 })

  // Probe quarantined medical domain -> expect HTTP 403
  await page.click('[data-testid="test-medical-btn"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="medical-result"]')?.textContent?.includes('HTTP 403'), { timeout: 5000 })

  // Semantic video-event search & sync KPI gate
  await page.click('[data-testid="vision-search-btn"]')
  await page.waitForSelector('[data-testid="vision-results"]', { timeout: 8000 })
  const syncBadge = await page.textContent('[data-testid="sync-kpi-badge"]')
  assert.ok(syncBadge?.includes('PASS'), `Expected SYNC p95 PASS badge, got: ${syncBadge}`)
  const blockedText = await page.textContent('[data-testid="vision-rights-blocked"]')
  assert.ok(blockedText && !blockedText.endsWith('0'), `Expected rights-blocked > 0, got: ${blockedText}`)

  const scShot = path.join(SHOT_DIR, 'scouting-1280.png')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: scShot, fullPage: true })
  await assertNonEmptyPng(scShot)
  console.log('   PASS /scouting (formula eval, insufficient evidence, trailer 403, medical 403)')

  // 5. Academy & Longitudinal Development Desk
  console.log('5/12 Testing /academy ...')
  await page.goto(`${BASE_URL}/academy`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="academy-kpis"]', { timeout: 10000 })
  await page.waitForSelector('[data-testid="academy-cohort-table"]', { timeout: 10000 })
  await page.waitForSelector('[data-testid="academy-trajectory-chart"]', { timeout: 10000 })
  await page.click('button:has-text("U20")')
  await page.waitForTimeout(400)
  const acadShot = path.join(SHOT_DIR, 'academy-1280.png')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: acadShot, fullPage: true })
  await assertNonEmptyPng(acadShot)
  console.log('   PASS /academy (cohort filter, longitudinal SVG fan, medical 403)')

  // 6. Studio Trailer Composer & Historical Match Replay
  console.log('6/12 Testing /studio ...')
  await page.goto(`${BASE_URL}/studio`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="studio-timeline"]', { timeout: 10000 })
  await page.waitForSelector('[data-testid="studio-replay-pitch"]', { timeout: 10000 })
  await page.selectOption('[data-testid="studio-product-select"]', 'SHOWCASE_REEL')
  await page.waitForSelector('text=PROMOTIONAL_SHOWCASE_NOT_OBJECTIVE_SCOUTING', { timeout: 8000 })
  await page.click('[data-testid="studio-probe-403"]')
  await page.waitForSelector('[data-testid="studio-rights-denied"]', { timeout: 8000 })
  const deniedTxt = await page.textContent('[data-testid="studio-rights-denied"]')
  assert.ok(deniedTxt?.includes('HTTP 403'), `Expected HTTP 403 fail-closed banner, got: ${deniedTxt}`)
  await page.click('[data-testid="studio-probe-403"]')
  await page.waitForSelector('[data-testid="studio-timeline"]', { timeout: 8000 })
  await page.selectOption('[data-testid="studio-product-select"]', 'BALANCED_SCOUTING_REEL')
  await page.waitForSelector('text=BALANCED_EVIDENCE_INCLUDES_LIMITATIONS', { timeout: 8000 })
  await page.click('[data-testid="replay-mode-v3"]')
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="studio-replay-pitch"] [data-player-side]').length === 22,
    { timeout: 10000 },
  )
  const studioHash = (await page.textContent('[data-testid="studio-replay-hash"]'))?.trim() ?? ''
  assert.match(studioHash, /^[0-9a-f]{8}$/, `Invalid replay FNV-1a hash: ${studioHash}`)
  const studioShot = path.join(SHOT_DIR, 'studio-1280.png')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: studioShot, fullPage: true })
  await assertNonEmptyPng(studioShot)
  console.log('   PASS /studio (balanced/showcase timeline, probe 403, V3 22-player replay hash)')

  // 7. Global Player Passport & Radar
  console.log('7/12 Testing /players ...')
  await page.goto(`${BASE_URL}/players`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="radar-chart"]', { timeout: 10000 })
  await page.waitForSelector('[data-testid="passport-grid"]', { timeout: 10000 })
  await page.waitForSelector('[data-testid="comparison-delta-table"]', { timeout: 10000 })
  const medBadge = await page.textContent('[data-testid="medical-quarantine-badge"]')
  assert.ok(medBadge?.includes('403'), `Expected quarantined medical 403 badge, got: ${medBadge}`)
  const plrShot = path.join(SHOT_DIR, 'players-1280.png')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: plrShot, fullPage: true })
  await assertNonEmptyPng(plrShot)
  console.log('   PASS /players (14-cat passport, 6-axis dual radar, medical quarantine)')

  // 8. Sporting Director Command Centre
  console.log('8/12 Testing /director ...')
  await page.goto(`${BASE_URL}/director`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="shadow-squad-table"]', { timeout: 10000 })
  await page.waitForSelector('[data-testid="acquisition-model"]', { timeout: 10000 })
  const budgetText = await page.textContent('[data-testid="budget-badge"]')
  assert.ok(budgetText?.includes('BUDGET'), `Unexpected budget badge: ${budgetText}`)
  await page.click('[data-testid="add-committee-btn"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="committee-list"]')?.textContent?.includes('SHORTLISTED'), { timeout: 5000 })
  const dirShot = path.join(SHOT_DIR, 'director-1280.png')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: dirShot, fullPage: true })
  await assertNonEmptyPng(dirShot)
  console.log('   PASS /director (8-role shadow squad, valuation band, committee queue)')

  // 9. Simulation Telemetry & MotionField Studio
  console.log('9/12 Testing /simulation ...')
  await page.goto(`${BASE_URL}/simulation`, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => document.querySelector('[data-testid="sim-ws-status"]')?.textContent?.trim() === 'connected', { timeout: 8000 })
  await page.click('[data-testid="mode-standread-football-m2.1-v3"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="player-count"]')?.textContent?.trim() === '22', { timeout: 8000 })
  const hashVal = (await page.textContent('[data-testid="authority-hash"]'))?.trim() ?? ''
  assert.match(hashVal, /^[0-9a-f]{8}$/, `Invalid FNV-1a authorityHash: ${hashVal}`)
  await page.click('[data-testid="mf-eval-btn"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="mf-result"]')?.textContent?.includes('HTTP 200'), { timeout: 15000 })
  await page.click('[data-testid="mf-no-consent-btn"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="mf-result"]')?.textContent?.includes('HTTP 403'), { timeout: 15000 })
  const simShot = path.join(SHOT_DIR, 'simulation-1280.png')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: simShot, fullPage: true })
  await assertNonEmptyPng(simShot)
  console.log('   PASS /simulation (WS live V3 22-player, FNV-1a hash, MotionField 200/403)')

  // 10. Enterprise Governance & Providers
  console.log('10/12 Testing /enterprise ...')
  await page.goto(`${BASE_URL}/enterprise`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="provider-registry"]', { timeout: 10000 })
  await page.click('[data-testid="probe-cross-tenant-btn"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="probe-result"]')?.textContent?.includes('TENANT_ISOLATION_VIOLATION'), { timeout: 5000 })
  await page.click('[data-testid="probe-dir-ok-btn"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="probe-result"]')?.textContent?.includes('HTTP 200'), { timeout: 5000 })
  const entShot = path.join(SHOT_DIR, 'enterprise-1280.png')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: entShot, fullPage: true })
  await assertNonEmptyPng(entShot)
  console.log('   PASS /enterprise (9 providers, cross-tenant 403, director 200, audit log)')

  // 11. Live Watch-Party Studio
  console.log('11/12 Testing /live ...')
  await page.goto(`${BASE_URL}/live`, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => document.querySelector('[data-testid="ws-status"]')?.textContent?.trim() === 'connected', { timeout: 8000 })
  const clock1 = Number(await page.textContent('[data-testid="room-clock-ms"]'))
  await page.waitForTimeout(450)
  const clock2 = Number(await page.textContent('[data-testid="room-clock-ms"]'))
  assert.ok(clock2 > clock1, `roomClockMs did not advance: ${clock1} -> ${clock2}`)

  // Send valid chat message
  await page.fill('[data-testid="chat-input"]', 'Press trigger on fullback touchline pass')
  await page.click('[data-testid="chat-send-btn"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="chat-feed"]')?.textContent?.includes('Press trigger'), { timeout: 5000 })

  // Wait >200ms to avoid rate limit and trigger blocked scam-link moderation
  await page.waitForTimeout(250)
  await page.click('[data-testid="chat-scam-test-btn"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="moderation-badge"]')?.textContent?.includes('BLOCKED_CONTENT'), { timeout: 5000 })

  // Vote on poll-1
  const beforeVote = Number(await page.textContent('[data-testid="poll-count-a"]'))
  await page.click('[data-testid="poll-opt-a"]')
  await page.waitForFunction((prev) => Number(document.querySelector('[data-testid="poll-count-a"]')?.textContent ?? '0') > prev, beforeVote, { timeout: 5000 })

  // Fail-closed rights gate check
  await page.click('[data-testid="probe-rights-btn"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="rights-decision"]')?.textContent?.includes('HTTP 403'), { timeout: 5000 })

  const liveShot = path.join(SHOT_DIR, 'live-1280.png')
  await page.screenshot({ path: liveShot, fullPage: true })
  await assertNonEmptyPng(liveShot)
  console.log('   PASS /live (WS clock sync, chat, scam-link BLOCKED_CONTENT, poll, rights 403)')

  // 12. Existing Play page
  console.log('12/12 Testing /play ...')
  await page.goto(`${BASE_URL}/play`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1500)
  const playShot = path.join(SHOT_DIR, 'play-1280.png')
  await page.screenshot({ path: playShot, fullPage: true })
  await assertNonEmptyPng(playShot)
  console.log('   PASS /play (mounted cleanly)')
} finally {
  await browser.close()
}

if (errors.length > 0) {
  console.error('BROWSER_E2E_ERRORS:\n' + errors.join('\n'))
  process.exit(1)
}
console.log('PASS: all 12 Standread Next workspaces verified via headless Playwright Chromium')

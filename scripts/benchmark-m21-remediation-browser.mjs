import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import os from 'node:os'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { chromium } from '@playwright/test'
import { recordTeamReplay } from '../experiments/m21/team.ts'

const output = 'docs/quality/m2-1/remediation'
await mkdir(output, { recursive: true })
const bundled = await build({ entryPoints: ['experiments/m21/browser.tsx'], bundle: true, write: false, platform: 'browser', format: 'iife', define: { 'process.env.NODE_ENV': '"production"' }, minify: true, sourcemap: false })
const icon=await readFile('public/icon.svg')
const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="description" content="Local Standread full-team benchmark, synthetic simulation only."><link rel="icon" href="/icon.svg"><title>Standread — Local M2.1 Benchmark</title><style>html,body,#root{margin:0;width:100%;height:100%;overflow:hidden;background:#101923;color:white;font:14px system-ui}.stage{width:100%;height:100%}@media(max-aspect-ratio:16/9){.stage{height:56.25vw;position:absolute;top:calc(50% - 28.125vw)}}h1{position:absolute;z-index:2;top:8px;left:12px;font-size:16px;pointer-events:none}</style><div id="root"><p role="status">Preparing Standread team benchmark…</p></div><script src="/benchmark.js"></script></html>'
const server = createServer((req,res) => {
  res.setHeader('X-Robots-Tag','noindex, nofollow');res.setHeader('Cache-Control','no-store')
  if (req.url === '/') { res.setHeader('Content-Type','text/html');res.end(html) }
  else if(req.url === '/icon.svg'){res.setHeader('Content-Type','image/svg+xml');res.end(icon)}
  else if(req.url === '/benchmark.js'){res.setHeader('Content-Type','application/javascript');res.end(bundled.outputFiles[0].contents)}
  else {res.statusCode=404;res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="en"><title>Standread — Benchmark not found</title><h1>Standread benchmark page not found</h1><p>This local tool serves one benchmark.</p><a href="/">Return to the benchmark</a></html>')}
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const origin=`http://127.0.0.1:${server.address().port}`
let browser
const errors=[]
try {
  browser=await chromium.launch({headless:false,args:['--use-angle=metal']})
  const context=await browser.newContext({viewport:{width:1920,height:1080},deviceScaleFactor:1})
  const page=await context.newPage()
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.on('requestfailed',r=>errors.push(`Request failed: ${r.url()}`))
  await page.addInitScript(()=>{
    globalThis.drawTimes=[];let frame=0,last=-1
    const raf=globalThis.requestAnimationFrame.bind(globalThis)
    globalThis.requestAnimationFrame=cb=>raf(t=>{frame=t;cb(t)})
    for(const C of [globalThis.WebGLRenderingContext,globalThis.WebGL2RenderingContext]) for(const name of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']) {
      const original=C?.prototype[name];if(!original)continue
      C.prototype[name]=function(...args){if(last!==frame){last=frame;globalThis.drawTimes.push(globalThis.performance.now())}return original.apply(this,args)}
    }
  })
  let releaseBundle
  const bundleGate=new Promise(resolve=>{releaseBundle=resolve})
  await page.route('**/benchmark.js',async route=>{await bundleGate;await route.continue()})
  await page.goto(origin,{waitUntil:'commit'})
  await page.getByRole('status').filter({hasText:'Preparing Standread team benchmark'}).waitFor()
  releaseBundle()
  await page.waitForFunction(()=>globalThis.m21Ready===true)
  await page.waitForTimeout(3000)
  const metadata=await page.evaluate(()=>{
    const c=globalThis.document.querySelector('canvas'),gl=c.getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info')
    return {canvas:{width:c.width,height:c.height,cssWidth:c.clientWidth,cssHeight:c.clientHeight},dpr:globalThis.devicePixelRatio,gpu:gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER),userAgent:globalThis.navigator.userAgent}
  })
  assert.deepEqual([metadata.canvas.width,metadata.canvas.height],[1920,1080],'actual framebuffer must be 1080p')
  const baseline=await page.evaluate(()=>{globalThis.drawTimes=[];return {time:globalThis.performance.now(),stats:globalThis.m21Stats}})
  const start=baseline.time
  await page.waitForTimeout(30000)
  const result=await page.evaluate(start=>({durationMs:globalThis.performance.now()-start,drawTimes:globalThis.drawTimes,stats:globalThis.m21Stats}),start)
  const bounds=[start,...result.drawTimes,start+result.durationMs]
  const times=bounds.slice(1).map((t,i)=>t-bounds[i]).sort((a,b)=>a-b)
  const progress=validateProgress(baseline.stats,result.stats,result.durationMs)
  assert.ok(times.length>100,'active WebGL frame samples required')
  const pct=p=>times[Math.min(times.length-1,Math.floor(times.length*p))]
  await page.screenshot({path:`${output}/desktop-1080p.png`})
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(1000)
  await page.screenshot({path:`${output}/mobile.png`})
  const mobile=await page.evaluate(()=>({overflow:globalThis.document.documentElement.scrollWidth>globalThis.innerWidth,canvasWidth:globalThis.document.querySelector('canvas').clientWidth}))
  assert.equal(mobile.overflow,false)
  const replay=await page.evaluate(()=>globalThis.m21Probe())
  const nodeReplay=recordTeamReplay(42,180)
  assert.equal(replay.finalHash,nodeReplay.finalStateHash,'Node/Chromium final parity')
  assert.equal(replay.trajectoryHash,nodeReplay.trajectoryHash,'Node/Chromium trajectory parity')
  assert.deepEqual(errors,[],'unexpected runtime errors fail benchmark')
  const negativeControls=[]
  for(const fault of ['freeze','lag']){
    const before=await page.evaluate(f=>{globalThis.m21Fault=f;return {time:globalThis.performance.now(),stats:globalThis.m21Stats}},fault)
    await page.waitForTimeout(500)
    const after=await page.evaluate(()=>({time:globalThis.performance.now(),stats:globalThis.m21Stats}))
    assert.throws(()=>validateProgress(before.stats,after.stats,after.time-before.time),undefined,`${fault} driver must fail progress gate`)
    negativeControls.push({fault,detected:true,ticks:after.stats.tick-before.stats.tick,debtSeconds:after.stats.catchupDebtSeconds})
  }
  assert.deepEqual(errors,[],'runtime remains clean through negative controls')
  const recovery=await context.newPage()
  await recovery.addInitScript(()=>{const original=globalThis.HTMLCanvasElement.prototype.getContext;globalThis.HTMLCanvasElement.prototype.getContext=function(type,...args){return type==='webgl2'?null:original.call(this,type,...args)}})
  await recovery.goto(origin);await recovery.getByRole('alert').filter({hasText:'Standread benchmark graphics unavailable'}).waitFor()
  assert.equal(await recovery.getByRole('link',{name:'Reload benchmark'}).getAttribute('href'),'/')
  await recovery.getByRole('link',{name:'Reload benchmark'}).focus()
  assert.equal(await recovery.getByRole('link',{name:'Reload benchmark'}).evaluate(el=>el===globalThis.document.activeElement),true)
  const missing=await context.request.get(origin+'/missing')
  assert.equal(missing.status(),404);assert.match(await missing.text(),/Return to the benchmark/)
  assert.equal((await context.request.get(origin+'/icon.svg')).status(),200)
  await recovery.close()
  const sourceFiles=['experiments/m21/team.ts','experiments/m21/browser.tsx','scripts/benchmark-m21-remediation-browser.mjs','experiments/m21/tactics.ts','experiments/m21/motor.ts','experiments/m21/interaction.ts']
  const sourceHashes=Object.fromEntries(await Promise.all(sourceFiles.map(async f=>[f,createHash('sha256').update(await readFile(f)).digest('hex')])))
  const report={scope:'Local experimental 22-player snapshot client using unchanged M1.3 PlayStadium; synthetic, not deployed. Fixed tick driver outside render callbacks. Not production gameplay acceptance.',sourceBase:'5a520b25a32373c17c19a928939974f2a65b2f1d',hardware:{cpu:os.cpus()[0].model,platform:os.platform(),arch:os.arch()},browser:browser.version(),...metadata,bundleBytes:bundled.outputFiles[0].contents.length,durationMs:result.durationMs,drawSubmissions:result.drawTimes.length,drawSubmissionsPerSecond:result.drawTimes.length/(result.durationMs/1000),measurement:'CPU first WebGL draw submission per RAF; not GPU completion, presentation or input-to-photon. Intervals include both measurement boundaries.',frameMs:{p50:pct(.5),p95:pct(.95),p99:pct(.99)},simulation:{tick:result.stats.tick,players:result.stats.players,catchupDebtSeconds:result.stats.catchupDebtSeconds},progress,negativeControls,sourceHashes,bundleSha256:createHash('sha256').update(bundled.outputFiles[0].contents).digest('hex'),replay,mobile,errors,target:{drawSubmissionsPerSecond:60,frameP95Ms:16.7,maxDebtSeconds:0.05},latency:'Not measured: autonomous benchmark has no user input path.'}
  report.targetMet=report.drawSubmissionsPerSecond>=60&&report.frameMs.p95<=16.7
  await writeFile(`${output}/browser-benchmark.json`,JSON.stringify(report,null,2)+'\n')
  process.stdout.write(JSON.stringify(report,null,2)+'\n')
} finally { await browser?.close();await new Promise(resolve=>server.close(resolve)) }

function validateProgress(before,after,durationMs){
  assert.equal(before.players,22);assert.equal(after.players,22)
  assert.equal(Object.keys(after.bodies).length,22)
  const expected=durationMs/1000*60,actual=after.tick-before.tick
  assert.ok(Math.abs(actual-expected)<=4,`simulation progress ${actual} vs expected ${expected}`)
  assert.ok(after.catchupDebtSeconds<=0.05,'simulation catchup debt exceeded 50 ms')
  const movingBySide={}
  for(const side of ['home','away']){
    movingBySide[side]=Object.keys(after.bodies).filter(id=>id.startsWith(side+'-')&&Math.hypot(after.bodies[id].x-before.bodies[id].x,after.bodies[id].z-before.bodies[id].z)>0.01).length
    assert.ok(movingBySide[side]>0,`${side} bodies must change during measurement`)
  }
  return {expectedTicks:expected,actualTicks:actual,movingBySide}
}

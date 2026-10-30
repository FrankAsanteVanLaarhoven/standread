import assert from 'node:assert/strict'
import {mkdir, writeFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {chromium} from '@playwright/test'
import {freePort, localProcessEnv} from './auth-test-fixture.mjs'
import {checkFallbackKeyboardMovement} from './fallback-keyboard-check.mjs'

// Read-only browser observation against the published baseline build.
const output=process.env.STANDREAD_TEST_RESULTS_DIR
assert.ok(output,'Explicit evidence directory required')
await mkdir(output,{recursive:true})
const port=await freePort(), origin=`http://127.0.0.1:${port}`
const server=spawn('pnpm',['exec','next','start','-p',String(port),'-H','127.0.0.1'],{
 cwd:process.env.STANDREAD_BUILD_WORKTREE || process.cwd(),detached:true,stdio:'ignore',env:localProcessEnv({VERCEL_ENV:'preview',VERCEL_URL:'preview.example.test',VERCEL_PROJECT_PRODUCTION_URL:'production.example.test',PREVIEW_BETTER_AUTH_SECRET:'preview-only-public-ci-fixture-never-deploy',PREVIEW_DATABASE_URL:'postgresql://preview_fixture:fixture_password@preview-db.example.test/pr1'}),
})
let browser
const report={node:process.version,platform:process.platform,cases:[]}
try {
 let ready=false
 for(let i=0;i<200;i++){
  try {if((await globalThis.fetch(origin+'/play')).ok){ready=true;break}}catch{/* Startup only. */}
  await new Promise(r=>globalThis.setTimeout(r,100))
 }
 assert.ok(ready,'Baseline build must start')
 browser=await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
 report.chromium=browser.version()
 for(const width of [390,1280]){
  const page=await browser.newPage({viewport:{width,height:900}})
  await page.addInitScript(()=>{
   globalThis.observations=[]
   for(const kind of ['keydown','keyup','blur','focus','visibilitychange'])globalThis.addEventListener(kind,e=>globalThis.observations.push({kind,code:e.code,time:globalThis.performance.now(),hidden:globalThis.document.hidden,focused:globalThis.document.activeElement?.getAttribute('aria-label')}),true)
   const original=globalThis.HTMLCanvasElement.prototype.getContext
   globalThis.HTMLCanvasElement.prototype.getContext=function(type,...args){return /webgl/.test(type)?null:original.call(this,type,...args)}
  })
  await page.goto(origin+'/play')
  await page.getByRole('alert').filter({hasText:'WebGL is unavailable'}).waitFor()
  await page.getByRole('button',{name:'2D tactical',exact:true}).click()
  await page.getByRole('img',{name:'Shared simulation tactical pitch',exact:true}).waitFor()
  const read=()=>page.evaluate(()=>{const e=globalThis.document.querySelector('[data-testid="training-renderer"]');return {time:globalThis.performance.now(),tick:Number(e.dataset.tick),z:Number(e.dataset.playerZ),focused:globalThis.document.activeElement?.getAttribute('aria-label'),hidden:globalThis.document.hidden,running:[...globalThis.document.querySelectorAll('button')].some(b=>b.textContent==='Pause training')}})
  await page.getByRole('button',{name:'Start training',exact:true}).click()
  await page.getByLabel('Training controls',{exact:true}).focus()
  const before=await read()
  await page.keyboard.down('KeyW');await page.waitForTimeout(300);await page.keyboard.up('KeyW')
  const fixedWait=await read()
  await page.keyboard.down('KeyW')
  let eventualError=null
  try{await page.waitForFunction(z=>Number(globalThis.document.querySelector('[data-testid="training-renderer"]').getAttribute('data-player-z'))<z,before.z,{timeout:15000})}catch(e){eventualError=e.message}
  await page.keyboard.up('KeyW')
  const eventual=await read()
  await page.getByRole('button',{name:'Reset training',exact:true}).click()
  await page.getByRole('button',{name:'Start training',exact:true}).click()
  const corrected=await checkFallbackKeyboardMovement(page)
  await page.screenshot({path:`${output}/fallback-${width}.png`,fullPage:true})
  await page.getByRole('button',{name:'Reset training',exact:true}).click()
  // Keep RAF/physics running but actually disable movement-key delivery.
  await page.evaluate(()=>globalThis.addEventListener('keydown',e=>{if(e.code==='KeyW')e.stopImmediatePropagation()},true))
  await page.getByRole('button',{name:'Start training',exact:true}).click()
  let rejected=false
  try{await checkFallbackKeyboardMovement(page,3000)}catch(e){assert.equal(e.name,'TimeoutError');rejected=true}
  const disabled=await read()
  assert.ok(rejected,'Corrected check must reject genuinely disabled movement')
  assert.ok(disabled.tick>0,'Negative control must run the simulation')
  assert.equal(disabled.z,0,'Negative control must disable actual movement')
  report.cases.push({width,before,fixedWait,eventual,eventualError,corrected,disabled,negativeControlDetected:rejected,events:await page.evaluate(()=>globalThis.observations)})
  await page.close()
 }
}finally{
 await writeFile(output+'/diagnosis.json',JSON.stringify(report,null,2)+'\n')
 await browser?.close()
 try{process.kill(-server.pid,'SIGTERM')}catch{/* Already stopped. */}
}
console.log(JSON.stringify(report,null,2))

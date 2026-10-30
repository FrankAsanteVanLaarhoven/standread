import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {build} from 'esbuild'
import {chromium} from '@playwright/test'
import {freePort,localProcessEnv} from './auth-test-fixture.mjs'
import {monitorRuntime} from './browser-runtime-guard.mjs'
import {createTeamSetup} from '../lib/league/team-contract.ts'
import {createSimulation,stepSimulation,recordReplay,replaySimulation,stateHash,normalizeInput,M21_RULES} from '../lib/league/simulation.ts'
const output='docs/quality/m2-1/architecture-resolution';await mkdir(output,{recursive:true})
const port=await freePort(),origin=`http://127.0.0.1:${port}`
const server=spawn('pnpm',['exec','next','start','-p',String(port),'-H','127.0.0.1'],{stdio:'ignore',env:localProcessEnv({STANDREAD_LOCAL_TEAM_PRACTICE:'1',VERCEL_ENV:'preview',VERCEL_URL:'preview.example.test',VERCEL_PROJECT_PRODUCTION_URL:'production.example.test',PREVIEW_BETTER_AUTH_SECRET:'preview-only-public-ci-fixture-never-deploy',PREVIEW_DATABASE_URL:'postgresql://preview_fixture:fixture_password@preview-db.example.test/pr1'})})
let browser
const pct=(a,p)=>{const s=[...a].sort((a,b)=>a-b);return s[Math.min(s.length-1,Math.floor(s.length*p))]??null}
try{
 let ready=false
 for(let i=0;i<200;i++){try{if((await globalThis.fetch(origin+'/play')).ok){ready=true;break}}catch{/* local startup pending */}await new Promise(r=>globalThis.setTimeout(r,100))}
 assert.ok(ready,'local compiled fixture failed to start')
 browser=await chromium.launch({headless:false,args:['--use-angle=metal']})
 const context=await browser.newContext({viewport:{width:1920,height:1080},deviceScaleFactor:1})
 const page=await context.newPage(),runtime=monitorRuntime(page,origin)
 await page.addInitScript(()=>{
  globalThis.m21DrawTimes=[];globalThis.m21RafTimes=[];let stamp=-1,lastDraw=-1
  const original=globalThis.requestAnimationFrame.bind(globalThis)
  globalThis.requestAnimationFrame=cb=>original(t=>{if(stamp!==t){stamp=t;globalThis.m21RafTimes.push(t)}cb(t)})
  for(const C of [globalThis.WebGLRenderingContext,globalThis.WebGL2RenderingContext])for(const method of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']){const fn=C?.prototype[method];if(fn)C.prototype[method]=function(...args){if(stamp!==lastDraw){lastDraw=stamp;globalThis.m21DrawTimes.push(globalThis.performance.now())}return fn.apply(this,args)}}
 })
 await page.goto(origin+'/play?mode=team&profile=1');await page.getByRole('heading',{name:'22-player practice'}).waitFor();await page.locator('canvas').waitFor()
 assert.equal(await page.locator('[aria-label="Select training player"] button').count(),11)
 assert.match(await page.locator('meta[name="robots"]').getAttribute('content'),/noindex/)
 const surface=page.locator('[aria-label="Training controls"]'),scene=page.getByTestId('training-renderer')
 const snapshot=()=>scene.evaluate(el=>({tick:Number(el.dataset.tick),hash:el.dataset.stateHash,x:Number(el.dataset.playerX),z:Number(el.dataset.playerZ),id:el.dataset.controlledId}))
 await page.getByRole('button',{name:'Start training',exact:true}).click();await surface.focus();await page.keyboard.down('KeyW');await page.waitForTimeout(400);await page.keyboard.up('KeyW')
 assert.ok((await snapshot()).z<3,'manual keyboard movement did not reach team authority')
 await page.getByRole('button',{name:'Pause training',exact:true}).click();await page.waitForTimeout(150);const paused=await snapshot()
 await page.getByRole('button',{name:'2D tactical',exact:true}).click();await page.waitForTimeout(150)
 assert.equal((await snapshot()).hash,paused.hash,'renderer switch advanced gameplay')
 assert.equal(await scene.locator('svg[aria-label="Shared simulation tactical pitch"] circle[fill="#6cff72"],svg[aria-label="Shared simulation tactical pitch"] circle[fill="#5296ff"]').count(),22)
 await page.getByRole('button',{name:'3D stadium',exact:true}).click();await page.locator('canvas').waitFor()
 await page.getByRole('button',{name:'Reset training',exact:true}).click();await page.getByRole('button',{name:'Start training',exact:true}).click();await surface.focus();await page.keyboard.down('KeyE');await page.waitForTimeout(450);await page.keyboard.up('KeyE')
 // Selecting during a held pass exercises the UI path to the independent regression.
 await page.keyboard.down('KeyE');await page.getByRole('button',{name:/Player 7 · M/}).click();await page.waitForTimeout(150);await page.keyboard.up('KeyE');assert.equal((await snapshot()).id,'home-6')
 await page.getByRole('button',{name:'Pause training',exact:true}).click();await page.waitForTimeout(150)
 const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Download replay',exact:true}).click();const download=await downloadPromise
 const recorded=JSON.parse(await readFile(await download.path(),'utf8'));const verified=replaySimulation(recorded)
 assert.equal(recorded.rulesVersion,M21_RULES);assert.equal(Object.keys(verified.state.bodies).length,22);assert.equal(stateHash(verified.state),(await snapshot()).hash)
 await writeFile(`${output}/browser-replay.json`,JSON.stringify(recorded,null,2)+'\n')
 await page.getByRole('button',{name:'Replay recording',exact:true}).click();await page.getByText('Replay complete',{exact:false}).waitFor({timeout:15000});assert.equal((await snapshot()).hash,recorded.finalStateHash)
 await page.getByRole('button',{name:'Reset training',exact:true}).click();await page.getByRole('button',{name:'Start training',exact:true}).click();await surface.focus();await page.keyboard.down('Space');await page.waitForTimeout(400);await page.keyboard.up('Space')
 await page.getByRole('button',{name:'Pause training',exact:true}).click();await page.waitForTimeout(150)
 const shotDownload=page.waitForEvent('download');await page.getByRole('button',{name:'Download replay',exact:true}).click();const shot=JSON.parse(await readFile(await(await shotDownload).path(),'utf8'));assert.ok(replaySimulation(shot).events.some(e=>e.kind==='shoot'),'manual shooting missing')
 await page.getByRole('button',{name:'Reset training',exact:true}).click();await page.getByRole('button',{name:'Start training',exact:true}).click();await page.waitForTimeout(1000)
 const before=await page.evaluate(()=>{globalThis.m21DrawTimes=[];globalThis.m21RafTimes=[];return {time:globalThis.performance.now(),tick:Number(globalThis.document.querySelector('[data-testid="training-renderer"]').dataset.tick)}})
 await page.waitForTimeout(30000)
 const measured=await page.evaluate(start=>{const c=globalThis.document.querySelector('canvas'),gl=c.getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');return {durationMs:globalThis.performance.now()-start.time,tick:Number(globalThis.document.querySelector('[data-testid="training-renderer"]').dataset.tick),draws:globalThis.m21DrawTimes,raf:globalThis.m21RafTimes,canvas:{width:c.width,height:c.height},gpu:gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER),js:globalThis.performance.getEntriesByType('resource').filter(r=>r.name.includes('.js')).map(r=>({path:new URL(r.name).pathname,encodedBodySize:r.encodedBodySize,transferSize:r.transferSize}))}},before)
 const intervals=a=>a.slice(1).map((t,i)=>t-a[i]),drawIntervals=intervals([before.time,...measured.draws,before.time+measured.durationMs]),rafIntervals=intervals(measured.raf)
 assert.ok(Math.abs(measured.tick-before.tick-measured.durationMs/1000*60)<12,'integrated clock fell behind elapsed time')
 const cadence={drawSubmissionsPerSecond:measured.draws.length/(measured.durationMs/1000),submissionIntervalP95Ms:pct(drawIntervals,.95),rafIntervalP95Ms:pct(rafIntervals,.95),measurement:'Browser-observed RAF/draw-submission intervals; not GPU completion/presented FPS. Boundaries included for submissions.'}
 await page.getByRole('button',{name:'Pause training',exact:true}).click();await page.waitForTimeout(150)
 await page.screenshot({path:`${output}/desktop.png`,fullPage:true})
 // Browser CPU probe uses the same core; it has no timer and the playable session is paused.
 const bundled=await build({write:false,bundle:true,platform:'browser',format:'iife',stdin:{resolveDir:process.cwd(),contents:"import * as core from './lib/league/simulation.ts';import {createTeamSetup} from './lib/league/team-contract.ts';globalThis.m21Core={...core,createTeamSetup};"}})
 await page.addScriptTag({content:bundled.outputFiles[0].text})
 const parity=[]
 for(const control of ['human','automatic']){
  const setup=createTeamSetup(control),inputs=Array.from({length:600},(_,i)=>normalizeInput(control==='human'?{x:i<40?.4:0,z:i<60?-.6:0,passTargetId:i===90?'home-6':null,shoot:i===160,pause:i===200||i===220,selectId:i===250?'home-2':null,reset:i===400}:{}))
  let state=createSimulation(setup,42,M21_RULES);const hashes=inputs.map(input=>{state=stepSimulation(state,input);return stateHash(state)})
  const replay=recordReplay(setup,42,inputs,M21_RULES)
  const result=await page.evaluate(({setup,inputs,replay})=>{const c=globalThis.m21Core;let s=c.createSimulation(setup,42,c.M21_RULES);const hashes=inputs.map(input=>{s=c.stepSimulation(s,input);return c.stateHash(s)});return {hashes,final:c.stateHash(c.replaySimulation(replay).state)}},{setup,inputs,replay})
  assert.deepEqual(result.hashes,hashes);assert.equal(result.final,replay.finalStateHash);parity.push({control,ticks:600,allIntermediateHashesMatch:true,finalHash:result.final})
 }
 const viewports=[]
 for(const [width,height] of [[768,1024],[390,844]]){
  await page.setViewportSize({width,height});await page.waitForTimeout(200)
  assert.equal(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth>globalThis.innerWidth),false,'responsive horizontal overflow')
  await page.getByRole('button',{name:'Reset training',exact:true}).click();await page.getByRole('button',{name:'Start training',exact:true}).click();await page.getByRole('button',{name:'Move up',exact:true}).dispatchEvent('pointerdown',{pointerId:1});await page.waitForTimeout(250);await page.getByRole('button',{name:'Move up',exact:true}).dispatchEvent('pointerup',{pointerId:1});assert.ok((await snapshot()).z<3,'touch movement failed')
  await page.getByRole('button',{name:'Pause training',exact:true}).click();await page.screenshot({path:`${output}/${width===390?'mobile':'tablet'}.png`,fullPage:true});viewports.push({width,height,noOverflow:true,touchMovement:true})
 }
 await page.getByRole('link',{name:'5-player training',exact:true}).click();await page.getByRole('heading',{name:'Enter the training stadium'}).waitFor();assert.equal(await page.locator('[aria-label="Select training player"] button').count(),3)
 await page.getByRole('link',{name:'22-player practice',exact:true}).click();await page.getByRole('heading',{name:'22-player practice'}).waitFor();assert.equal(await page.locator('[aria-label="Select training player"] button').count(),11);assert.equal((await snapshot()).tick,0,'mode remount retained an advancing session')
 runtime.assertClean()
 const recovery=await context.newPage();await recovery.addInitScript(()=>{const get=globalThis.HTMLCanvasElement.prototype.getContext;globalThis.HTMLCanvasElement.prototype.getContext=function(type,...args){return type==='webgl2'?null:get.call(this,type,...args)}})
 await recovery.goto(origin+'/play?mode=team');await recovery.getByRole('alert').filter({hasText:'WebGL is unavailable'}).waitFor();await recovery.getByRole('button',{name:'2D tactical'}).click();await recovery.getByRole('button',{name:'Start training',exact:true}).click();await recovery.locator('[aria-label="Training controls"]').focus();await recovery.keyboard.down('KeyW');await recovery.waitForTimeout(250);await recovery.keyboard.up('KeyW');assert.ok(Number(await recovery.getByTestId('training-renderer').getAttribute('data-player-z'))<3)
 const rejected=await context.request.get(origin+'/play?mode=team',{headers:{host:'not-local.example.test'}});assert.equal(rejected.status(),404)
 const files=['lib/league/simulation.ts','lib/league/team-policy.ts','lib/league/team-contract.ts','lib/league/team-collision.ts','lib/league/motor.ts','lib/league/football-interaction.ts','lib/league/play-session.ts','components/os/league/play-training.tsx','components/os/league/play-stadium.tsx','components/os/league/play-profile.tsx','app/play/page.tsx']
 const report={scope:'Local compiled PlayTraining22player runtime, explicit loopback opt-in; no external service or deployment',browser:browser.version(),originClass:'127.0.0.1 only',viewport:{width:1920,height:1080,dpr:1},canvas:measured.canvas,gpu:measured.gpu,durationMs:measured.durationMs,ticksAdvanced:measured.tick-before.tick,...cadence,jsResources:measured.js,encodedJsBytes:measured.js.reduce((n,r)=>n+r.encodedBodySize,0),parity,viewports,replayVerified:true,manualSelectionPassShootPauseReset:true,rendererSwitchSameHash:true,webglRecovery2D:true,externalHostTeamRejected:true,runtime:runtime.evidence,sourceHashes:Object.fromEntries(await Promise.all(files.map(async f=>[f,createHash('sha256').update(await readFile(f)).digest('hex')]))) }
 await writeFile(`${output}/browser.json`,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2))
}finally{await browser?.close();server.kill('SIGTERM');await new Promise(resolve=>{if(server.exitCode!==null)resolve();else{server.once('exit',resolve);globalThis.setTimeout(()=>{server.kill('SIGKILL');resolve()},3000)}})}

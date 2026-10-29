import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import os from 'node:os'
import { chromium } from '@playwright/test'
import { build } from 'esbuild'
import { freePort, localProcessEnv } from './auth-test-fixture.mjs'
import { monitorRuntime } from './browser-runtime-guard.mjs'
const output=process.env.STANDREAD_TEST_RESULTS_DIR || 'docs/quality/m1-3'
await mkdir(output,{recursive:true})
const port=await freePort(), origin=`http://127.0.0.1:${port}`
const server=spawn('pnpm',['exec','next','start','-p',String(port),'-H','127.0.0.1'],{detached:true,stdio:'ignore',env:localProcessEnv({VERCEL_ENV:'preview',VERCEL_URL:'preview.example.test',VERCEL_PROJECT_PRODUCTION_URL:'production.example.test',PREVIEW_BETTER_AUTH_SECRET:'preview-only-public-ci-fixture-never-deploy',PREVIEW_DATABASE_URL:'postgresql://preview_fixture:fixture_password@preview-db.example.test/pr1'})})
let browser
const report={scope:'Local five-player original rig; opt-in read-only profiling. Input event -> WebGL draw submission, not physical-device-to-photon latency.',hardware:{platform:os.platform(),arch:os.arch(),cpu:os.cpus()[0]?.model,logicalCpus:os.cpus().length},status:'RUNNING'}
const percentile=(xs,p)=>xs[Math.min(xs.length-1,Math.floor(xs.length*p))] ?? null
try{
  let ready=false
  for(let i=0;i<100;i++){try{if((await globalThis.fetch(origin+'/play')).ok){ready=true;break}}catch{/*startup*/}await new Promise(r=>globalThis.setTimeout(r,100))}
  assert.ok(ready,'production fixture must be ready')
  browser=await chromium.launch({headless:false,args:['--use-angle=metal']})
  const context=await browser.newContext({viewport:{width:1920,height:1080},deviceScaleFactor:1,recordVideo:{dir:`${output}/video`,size:{width:1280,height:720}}})
  const page=await context.newPage(),runtime=monitorRuntime(page,origin)
  await page.addInitScript(()=>{
    globalThis.m13DrawTimes=[];globalThis.m13InputTimes=[];globalThis.m13FrameTime=0;globalThis.m13LastDraw=-1
    const raf=globalThis.requestAnimationFrame.bind(globalThis)
    globalThis.requestAnimationFrame=callback=>raf(time=>{globalThis.m13FrameTime=time;callback(time)})
    for(const Constructor of [globalThis.WebGLRenderingContext,globalThis.WebGL2RenderingContext]){
      if(!Constructor)continue
      for(const method of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']){
        const original=Constructor.prototype[method];if(!original)continue
        Constructor.prototype[method]=function(...args){
          if(globalThis.m13LastDraw!==globalThis.m13FrameTime){globalThis.m13LastDraw=globalThis.m13FrameTime;globalThis.m13DrawTimes.push(globalThis.performance.now())}
          return original.apply(this,args)
        }
      }
    }
    globalThis.addEventListener('keydown',event=>{if(['KeyW','KeyE','Space'].includes(event.code)&&!event.repeat)globalThis.m13InputTimes.push({code:event.code,time:globalThis.performance.now()})},true)
  })
  await page.goto(origin+'/play?profile=1');await page.locator('canvas').waitFor();await page.waitForTimeout(5000)
  const metadata=await page.evaluate(()=>{
    const canvas=globalThis.document.querySelector('canvas'),gl=canvas.getContext('webgl2'),debug=gl.getExtension('WEBGL_debug_renderer_info')
    return{gpu:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),vendor:debug?gl.getParameter(debug.UNMASKED_VENDOR_WEBGL):gl.getParameter(gl.VENDOR),viewport:{width:globalThis.innerWidth,height:globalThis.innerHeight},dpr:globalThis.devicePixelRatio,canvas:{width:canvas.width,height:canvas.height,cssWidth:canvas.clientWidth,cssHeight:canvas.clientHeight},userAgent:globalThis.navigator.userAgent}
  })
  report.browser={version:browser.version(),...metadata};report.instrumentation='Video recording, draw-call wrappers and local performance marks enabled; timing includes their overhead.'
  await page.getByRole('button',{name:'Start training',exact:true}).click()
  await page.getByLabel('Training controls',{exact:true}).focus()
  const started=await page.evaluate(()=>{globalThis.performance.clearMarks('standread:frame');globalThis.m13DrawTimes=[];globalThis.m13InputTimes=[];return globalThis.performance.now()})
  for(let cycle=0;cycle<3;cycle++){
    if(cycle){await page.getByRole('button',{name:'Reset training',exact:true}).click();await page.getByRole('button',{name:'Start training',exact:true}).click();await page.getByLabel('Training controls',{exact:true}).focus()}
    await page.keyboard.down('KeyW');await page.waitForTimeout(650);await page.keyboard.down('ShiftLeft');await page.waitForTimeout(1000)
    await page.keyboard.down('KeyD');await page.waitForTimeout(650);await page.keyboard.up('KeyD');await page.keyboard.up('KeyW');await page.keyboard.up('ShiftLeft');await page.waitForTimeout(600)
    await page.keyboard.press('KeyE');await page.waitForTimeout(2000);await page.keyboard.press('Space');await page.waitForTimeout(2300)
    await page.getByLabel('Camera',{exact:true}).selectOption(cycle===1?'player':'broadcast');await page.waitForTimeout(500)
    await page.screenshot({path:`${output}/movement-${cycle}.png`})
  }
  const elapsed=await page.evaluate(start=>globalThis.performance.now()-start,started)
  if(elapsed<30000)await page.waitForTimeout(30000-elapsed)
  const measured=await page.evaluate(start=>({durationMs:globalThis.performance.now()-start,frames:globalThis.m13DrawTimes.filter(t=>t>=start),inputs:globalThis.m13InputTimes,marks:globalThis.performance.getEntriesByName('standread:frame').filter(e=>e.startTime>=start).map(e=>({time:e.startTime,...e.detail}))}),started)
  const intervals=measured.frames.slice(1).map((t,i)=>t-measured.frames[i]).sort((a,b)=>a-b)
  assert.ok(intervals.length>30,'actual WebGL frames required')
  const latencies=[]
  for(const event of measured.inputs){
    const ack=measured.marks.find(m=>m.time>=event.time&&(event.code==='KeyW'?m.speed>0.01:m.kickStart!==null&&m.animation===(event.code==='KeyE'?'pass':'shoot')))
    const draw=ack&&measured.frames.find(t=>t>=ack.time)
    const contact = event.code === 'KeyW' ? null : measured.marks.find(m=>m.time>=event.time && m.alignment)
    const contactDraw = contact && measured.frames.find(t=>t>=contact.time)
    latencies.push({code:event.code,eventMs:event.time,acknowledged:!!draw,eventToDrawMs:draw?draw-event.time:null,
      eventToContactDrawMs:contactDraw?contactDraw-event.time:null})
  }
  const latencyValues=latencies.filter(x=>x.acknowledged).map(x=>x.eventToDrawMs).sort((a,b)=>a-b)
  const alignments=measured.marks.filter(m=>m.alignment).map(m=>m.alignment)
  report.render={durationSeconds:measured.durationMs/1000,drawFrames:measured.frames.length,fps:intervals.length/(intervals.reduce((a,b)=>a+b,0)/1000),frameMs:{p50:percentile(intervals,.5),p95:percentile(intervals,.95),p99:percentile(intervals,.99)},fractionAtOrBelow16_7ms:intervals.filter(v=>v<=16.7).length/intervals.length}
  report.input={scope:'Browser key event -> first WebGL draw after acknowledged canonical state; no physical/gamepad latency claim',samples:latencies,p50Ms:percentile(latencyValues,.5),p95Ms:percentile(latencyValues,.95)}
  report.input.contactReleaseMs = latencies.filter(x=>x.eventToContactDrawMs!==null).map(x=>({code:x.code,ms:x.eventToContactDrawMs}))
  const seconds=Array.from({length:Math.floor(measured.durationMs/1000)},(_,i)=>measured.frames.filter(t=>t>=started+i*1000&&t<started+(i+1)*1000).length)
  report.render.minimumCompleteSecondFrames=Math.min(...seconds)
  report.animation={observedStates:[...new Set(measured.marks.map(m=>m.animation))],contacts:alignments,visibleContactMaxErrorM:Math.max(0,...alignments.filter(x=>x.visible).map(x=>x.errorM)),missedContactFrames:alignments.filter(x=>!x.visible).length}
  report.frameSamples=measured.frames.length;report.runtime=runtime.evidence
  runtime.assertClean()
  assert.ok(alignments.length>0,'actual rendered kicks required')
  for(const alignment of alignments.filter(x=>x.visible))assert.ok(alignment.errorM<0.005,'actual Three rig and ball must align within 5 mm on contact')
  await page.getByRole('button',{name:'Pause training',exact:true}).click()
  const video=page.video();await page.close();await context.close();report.video=await video.path()
  // Isolated browser simulation timings: deliberately separate from scene FPS.
  const compiled=await build({bundle:true,platform:'browser',format:'iife',write:false,stdin:{contents:"import * as core from './lib/league/simulation.ts'; import { TRAINING_SETUP } from './lib/league/play-session.ts';globalThis.m13Core={...core,TRAINING_SETUP};",resolveDir:process.cwd()}})
  const corePage=await browser.newPage();await corePage.goto('about:blank');await corePage.addScriptTag({content:compiled.outputFiles[0].text})
  report.simulation=await corePage.evaluate(()=>{
    const c=globalThis.m13Core,commands=Array.from({length:1800},(_,i)=>c.normalizeInput({z:i%300<120?-1:0,sprint:i%300<90,passTargetId:i%300===140?'support':null,shoot:i%300===240}))
    let s=c.createSimulation(c.TRAINING_SETUP,334461,c.M13_RULES);const times=[],hashes=[]
    for(const command of commands){const now=globalThis.performance.now();s=c.stepSimulation(s,command);times.push(globalThis.performance.now()-now);hashes.push(c.stateHash(s))}
    for(const hz of [30,60,144]){let clock=c.createClock(c.createSimulation(c.TRAINING_SETUP,334461,c.M13_RULES));for(let frame=0;frame<hz*30;frame++)clock=c.advanceClock(clock,1/hz,(tick,state)=>{if(tick&&c.stateHash(state)!==hashes[tick-1])throw Error('intermediate browser replay divergence');return commands[tick]});if(c.stateHash(clock.state)!==c.stateHash(s))throw Error('browser schedule divergence')}
    const record=c.recordReplay(c.TRAINING_SETUP,334461,commands,c.M13_RULES);if(c.stateHash(c.replaySimulation(record).state)!==c.stateHash(s))throw Error('browser JSON replay divergence')
    times.sort((a,b)=>a-b);return{ticks:commands.length,finalHash:c.stateHash(s),trajectoryHash:record.trajectoryHash,stepMs:{p50:times[900],p95:times[1710],p99:times[1782]},schedules:[30,60,144]}
  })
  report.status='PASS'
} catch(error){report.status='FAIL';report.failure=error.message;throw error}
finally{await writeFile(`${output}/performance.json`,JSON.stringify(report,null,2)+'\n');await browser?.close();if(server.pid)try{process.kill(-server.pid,'SIGTERM')}catch{/*already exited*/}}
process.stdout.write(`PASS: M1.3 hardware browser, input/contact measurements and replay; ${report.render?.fps.toFixed(1)} FPS\n`)

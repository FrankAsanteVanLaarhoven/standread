import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {runInThisContext} from 'node:vm'
import {build} from 'esbuild'
import {chromium} from '@playwright/test'
import {evidenceRoot,loadFixture} from './inputs.mjs'

const root=evidenceRoot
const f=await loadFixture()
const initial={node:JSON.parse(await readFile(root+'/node-336.json','utf8')),chromium:JSON.parse(await readFile(root+'/chromium-336.json','utf8'))}
const source=`
import {stepSimulation,normalizeInput} from './lib/league/simulation.ts';
import {canonical} from './experiments/m22-baseline/measure.mjs';
globalThis.__continue=async ({state,inputs,endTick})=>{
 const rows=[];let finalText=canonical(state);
 const physical=s=>({tick:s.tick,playTicks:s.playTicks,bodies:s.bodies,ball:s.ball,holder:s.holder,flight:s.flight,velocity:s.interaction.velocity,receiving:s.interaction.receiving,blockedClaims:s.interaction.blockedClaims,kick:s.interaction.kick,previousInput:s.previousInput});
 while(state.tick<endTick){state=stepSimulation(state,state.tick<600?inputs[state.tick]:normalizeInput({}));finalText=canonical(state);const [full,body,decisions,events]=await Promise.all([finalText,canonical(physical(state)),canonical(state.team.intents),canonical(state.events)].map(globalThis.__hashText));rows.push({tick:state.tick,full,physical:body,decisions,events})}
 return {rows,finalText};
};`
const bundle=(await build({bundle:true,write:false,platform:'browser',format:'iife',stdin:{resolveDir:process.cwd(),contents:source}})).outputFiles[0].text
runInThisContext(bundle)
globalThis.__hashText=async text=>createHash('sha256').update(text).digest('hex')
const nodeA=await globalThis.__continue({state:globalThis.structuredClone(initial.node),inputs:f.inputs,endTick:3600})
const nodeB=await globalThis.__continue({state:globalThis.structuredClone(initial.chromium),inputs:f.inputs,endTick:3600})
const browser=await chromium.launch({headless:true})
try{
 const page=await browser.newPage()
 const {createServer}=await import('node:http')
 const server=createServer((_q,r)=>r.end('<!doctype html><title>Local causal continuation</title>'))
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 try{
  await page.goto('http://127.0.0.1:'+server.address().port)
  await page.addScriptTag({content:bundle})
  await page.evaluate(()=>{globalThis.__hashText=async text=>Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',new globalThis.TextEncoder().encode(text)))).map(b=>b.toString(16).padStart(2,'0')).join('')})
  const chromeA=await page.evaluate(args=>globalThis.__continue(args),{state:initial.node,inputs:f.inputs,endTick:3600})
  const chromeB=await page.evaluate(args=>globalThis.__continue(args),{state:initial.chromium,inputs:f.inputs,endTick:3600})
  const first=(a,b,key)=>a.rows.find((r,i)=>r[key]!==b.rows[i][key])?.tick??null
  const compare=(a,b)=>Object.fromEntries(['full','physical','decisions','events'].map(k=>[k,first(a,b,k)]))
  const report={node:process.version,v8:process.versions.v8,chromium:browser.version(),scope:'Within-runtime causal turn intervention and actual cross-runtime continuation,337..3600;264 frozen inputs followed by3000 neutral inputs',nodeIntervention:compare(nodeA,nodeB),chromiumIntervention:compare(chromeA,chromeB),actualCrossRuntime:compare(nodeA,chromeB),rows:nodeA.rows.length,allFrames:{nodeA:nodeA.rows,nodeB:nodeB.rows,chromiumA:chromeA.rows,chromiumB:chromeB.rows}}
  assert.ok(Object.values(report.nodeIntervention).every(x=>x===null),'Node causal turn intervention changed future')
  assert.ok(Object.values(report.chromiumIntervention).every(x=>x===null),'Chromium causal turn intervention changed future')
  await writeFile(root+'/continuation-results.json',JSON.stringify(report,null,2)+'\n')
  if(report.actualCrossRuntime.full!==null){
   const endTick=report.actualCrossRuntime.full
   const x=await globalThis.__continue({state:globalThis.structuredClone(initial.node),inputs:f.inputs,endTick})
   const y=await page.evaluate(args=>globalThis.__continue(args),{state:initial.chromium,inputs:f.inputs,endTick})
   await writeFile(root+'/continuation-first-node.json',x.finalText+'\n');await writeFile(root+'/continuation-first-chromium.json',y.finalText+'\n')
  }
  console.log(JSON.stringify({...report,allFrames:'retained in JSON'},null,2))
 }finally{await new Promise(r=>server.close(r))}
}finally{await browser.close()}

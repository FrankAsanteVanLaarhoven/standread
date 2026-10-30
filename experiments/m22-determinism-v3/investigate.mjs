import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {createServer} from 'node:http'
import {runInThisContext} from 'node:vm'
import {build} from 'esbuild'
import {chromium} from '@playwright/test'
import {instrument,entry} from './probes.mjs'
import {evidenceRoot,loadFixture,loadReference} from './inputs.mjs'

const root=evidenceRoot
await mkdir(root,{recursive:true})
const hash=x=>createHash('sha256').update(x).digest('hex')
const fixture=await loadFixture(),expected=await loadReference()
const opts={bundle:true,write:false,platform:'browser',format:'iife',stdin:{resolveDir:process.cwd(),contents:entry}}
const plain=await build(opts)
const probed=await build({...opts,plugins:[{name:'offline-probes',setup(b){b.onLoad({filter:/\/lib\/league\/(simulation|motor|football-interaction)\.ts$/},async args=>({contents:instrument(args.path,await readFile(args.path,'utf8')),loader:'ts',resolveDir:args.path.slice(0,args.path.lastIndexOf('/'))}))}}]})
await writeFile(root+'/plain-bundle.js.source',plain.outputFiles[0].text)
await writeFile(root+'/probed-bundle.js.source',probed.outputFiles[0].text)
runInThisContext(plain.outputFiles[0].text);const nodePlain=globalThis.__auditRun(fixture)
runInThisContext(probed.outputFiles[0].text);const nodeProbe=globalThis.__auditRun(fixture,true)
const digest=r=>hash(r.texts.map(t=>t+'\n').join(''))
const server=createServer((_q,r)=>r.end('<!doctype html><title>Local numeric investigation</title>'))
await new Promise(r=>server.listen(0,'127.0.0.1',r))
let browser
try{
 browser=await chromium.launch({headless:true})
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message))
 await page.goto(`http://127.0.0.1:${server.address().port}`)
 await page.addScriptTag({content:plain.outputFiles[0].text});const chromePlain=await page.evaluate(f=>globalThis.__auditRun(f),fixture)
 await page.addScriptTag({content:probed.outputFiles[0].text});const chromeProbe=await page.evaluate(f=>globalThis.__auditRun(f,true),fixture)
 const difference=(a,b)=>a.texts.findIndex((s,i)=>s!==b.texts[i])
 const firstTraceDifference=nodeProbe.records.findIndex((r,i)=>JSON.stringify(r)!==JSON.stringify(chromeProbe.records[i]))
 const tick336=nodeProbe.records.filter(r=>r.tick===336),other336=chromeProbe.records.filter(r=>r.tick===336)
 const first336=tick336.findIndex((r,i)=>JSON.stringify(r)!==JSON.stringify(other336[i]))
 const report={node:process.version,platform:process.platform,arch:process.arch,chromium:browser.version(),fixture:fixture.id,fixtureSHA256:hash(JSON.stringify(fixture)),plainBundleSHA256:hash(plain.outputFiles[0].text),probedBundleSHA256:hash(probed.outputFiles[0].text),nodeFrozenMatch:digest(nodePlain)===expected.trajectorySHA256,nodePlainSHA256:digest(nodePlain),chromiumPlainSHA256:digest(chromePlain),firstCanonicalDifference:difference(nodePlain,chromePlain),nodeInstrumentationFirstDifference:difference(nodePlain,nodeProbe),chromiumInstrumentationFirstDifference:difference(chromePlain,chromeProbe),firstRawTraceDifference:firstTraceDifference>=0?{node:nodeProbe.records[firstTraceDifference],chromium:chromeProbe.records[firstTraceDifference]}:null,firstRawTraceDifferenceAt336:first336>=0?{node:tick336[first336],chromium:other336[first336]}:null,errors}
 await writeFile(root+'/operation-report.json',JSON.stringify(report,null,2)+'\n')
 await writeFile(root+'/node-operation-trace.json',JSON.stringify(nodeProbe.records,null,2)+'\n')
 await writeFile(root+'/chromium-operation-trace.json',JSON.stringify(chromeProbe.records,null,2)+'\n')
 await writeFile(root+'/node-336.json',nodePlain.texts[336]+'\n');await writeFile(root+'/chromium-336.json',chromePlain.texts[336]+'\n')
 console.log(JSON.stringify(report,null,2))
 assert.equal(digest(nodePlain),expected.trajectorySHA256,'Node isolated reproduction differs from frozen reference; evidence retained')
}finally{await browser?.close();await new Promise(r=>server.close(r))}

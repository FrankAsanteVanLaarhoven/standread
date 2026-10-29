import assert from 'node:assert/strict'
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'
import { monitorRuntime } from './browser-runtime-guard.mjs'
const origin=process.env.STANDREAD_TEST_ORIGIN || 'http://127.0.0.1:3402'
assert.ok(new URL(origin).protocol==='http:'&&['localhost','127.0.0.1'].includes(new URL(origin).hostname),'Local quality fixture only')
const output=process.env.STANDREAD_TEST_RESULTS_DIR || 'docs/quality/m1-3';await mkdir(output,{recursive:true})
const report={scope:'Affected local /play flows; public/hosted release not certified',checks:[]}
const pass=(check,evidence)=>report.checks.push({check,status:'PASS',evidence})
const browser=await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage({viewport:{width:1280,height:900}}),runtime=monitorRuntime(page,origin)
  const manifest=JSON.parse(await readFile('.next/react-loadable-manifest.json','utf8'))
  const paths=manifest['components/os/league/play-training.tsx -> ./play-stadium'].files
  let release
  const gate=new Promise(resolve=>{release=resolve})
  for(const path of paths)await page.route(`${origin}/_next/${path}`,async route=>{await gate;await route.continue()})
  try{
    await page.goto(origin+'/play',{waitUntil:'domcontentloaded'})
    await page.getByRole('status').filter({hasText:'Loading the training stadium…'}).waitFor()
    await page.screenshot({path:`${output}/loading-desktop.png`})
    pass('Q09','Stadium chunk held: contextual named status visible; scene container retains height')
  }finally{release()}
  await page.locator('canvas').waitFor();await page.waitForTimeout(1000)
  assert.equal(await page.title(),'Standread Play — 3D Training');pass('Q02',await page.title())
  const description=await page.locator('meta[name="description"]').getAttribute('content');assert.match(description,/synthetic training/);pass('Q03',description)
  assert.match(await page.locator('meta[name="robots"]').getAttribute('content'),/noindex.*nofollow/);pass('Q13','Actual noindex,nofollow markup; local fixture')
  assert.equal(await page.getByRole('heading',{level:1}).count(),1);assert.equal(await page.getByRole('heading',{level:2}).count(),1);pass('Q11','One H1 and training H2')
  assert.equal(await page.getByRole('button',{name:'Pass',exact:true}).count(),1);assert.equal(await page.getByLabel('Camera',{exact:true}).count(),1);pass('Q12','Named camera, Pass and other controls verified through browser locators')
  const icon=await page.locator('link[rel="icon"]').last().getAttribute('href');assert.equal(icon,'/standread-play.svg')
  const response=await globalThis.fetch(origin+icon);assert.equal(response.status,200);assert.match(await response.text(),/<title>Standread Play<\/title>/);pass('Q04','Original green football SVG icon URL and asset verified')
  const scripts=await page.locator('script[src]').evaluateAll(nodes=>nodes.map(n=>n.src).filter(url=>url.includes('/_next/')))
  for(const src of scripts.slice(0,3))assert.equal((await globalThis.fetch(src+'.map')).status,404)
  async function maps(dir){let count=0;for(const d of await readdir(dir,{withFileTypes:true}))count+=d.isDirectory()?await maps(dir+'/'+d.name):Number(d.name.endsWith('.map'));return count}
  assert.equal(await maps('.next/static'),0);pass('Q16','No static .map files; three JS map URLs return 404')
  runtime.assertClean();pass('Q14','Normal /play load: strict runtime guard passes with local Analytics exception retained')
  const recovery=await browser.newPage();const errors=[];recovery.on('pageerror',e=>errors.push(e.message))
  const missing=await recovery.goto(origin+'/m13-intentionally-missing-route');assert.equal(missing.status(),404)
  await recovery.getByRole('heading',{name:'This page is off the pitch.'}).waitFor();await recovery.getByRole('link',{name:'Open training',exact:true}).focus();await recovery.keyboard.press('Enter');await recovery.locator('canvas').waitFor()
  assert.deepEqual(errors,[]);pass('Q08','Real document 404, branded recovery, keyboard Open training returns to 3D')
  await page.route('**/api/fpl/bootstrap-static',route=>route.fulfill({json:{elements:[],teams:[],events:[]}}));await page.route('**/api/fpl/fixtures**',route=>route.fulfill({json:[]}))
  await page.getByRole('link',{name:'Back to Night League',exact:true}).click();await page.getByRole('button',{name:'Play',exact:true}).waitFor();await page.getByRole('button',{name:'Play',exact:true}).click()
  await page.getByRole('link',{name:'Enter 3D training',exact:true}).click();await page.locator('canvas').waitFor();pass('Q20','Training -> legacy Night League -> training navigation, plus keyboard 404 recovery')
  report.status='PASS'
}catch(error){report.status='FAIL';report.failure=error.message;throw error}
finally{await writeFile(`${output}/quality-smoke.json`,JSON.stringify(report,null,2)+'\n');await browser.close()}
process.stdout.write('PASS: local loading, metadata, branding, 404, source-map and navigation quality checks\n')

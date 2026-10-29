import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {writeFile,readFile,readdir} from 'node:fs/promises'
import {chromium} from '@playwright/test'
import {freePort,localProcessEnv} from './auth-test-fixture.mjs'
const out='docs/quality/m2-1/architecture-resolution',port=await freePort(),origin=`http://127.0.0.1:${port}`
const server=spawn('pnpm',['exec','next','start','-p',String(port),'-H','127.0.0.1'],{stdio:'ignore',env:localProcessEnv({STANDREAD_LOCAL_TEAM_PRACTICE:'1',VERCEL_ENV:'preview',VERCEL_URL:'preview.example.test',VERCEL_PROJECT_PRODUCTION_URL:'production.example.test',PREVIEW_BETTER_AUTH_SECRET:'preview-only-public-ci-fixture-never-deploy',PREVIEW_DATABASE_URL:'postgresql://preview_fixture:fixture_password@preview-db.example.test/pr1'})})
let browser,release
try{
 let ready=false;for(let i=0;i<100;i++){try{if((await globalThis.fetch(origin+'/play')).ok){ready=true;break}}catch{/* local startup */}await new Promise(r=>globalThis.setTimeout(r,100))}assert.ok(ready)
 browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage()
 const gate=new Promise(resolve=>{release=resolve})
 await page.route('**/*.js',async route=>{await gate;await route.continue()})
 await page.goto(origin+'/play?mode=team',{waitUntil:'commit'})
 await page.getByRole('status').filter({hasText:'Loading the training stadium'}).waitFor({timeout:10000})
 const loadingVisible=true;release();await page.locator('canvas').waitFor();await page.unroute('**/*.js')
 const icon=await page.locator('link[rel="icon"]').last().getAttribute('href'),iconResponse=await context.request.get(new URL(icon,origin).href)
 assert.equal(iconResponse.status(),200);const svg=await iconResponse.text();assert.match(svg,/<svg/)
 const missing=await context.request.get(origin+'/m21-intentionally-missing');assert.equal(missing.status(),404);assert.match(await missing.text(),/This page is off the pitch/)
 const mode=page.getByRole('link',{name:'5-player training',exact:true});await mode.focus();assert.equal(await mode.evaluate(el=>el===globalThis.document.activeElement),true);await page.screenshot({path:`${out}/keyboard-focus.png`});await page.keyboard.press('Enter');await page.getByRole('heading',{name:'Enter the training stadium'}).waitFor()
 const mapFiles=[];async function walk(dir){for(const item of await readdir(dir,{withFileTypes:true})){if(item.isDirectory())await walk(`${dir}/${item.name}`);else if(item.name.endsWith('.map'))mapFiles.push(`${dir}/${item.name}`)}}await walk('.next/static');assert.deepEqual(mapFiles,[],'unexpected public client source maps')
 const measured=JSON.parse(await readFile(`${out}/browser.json`,'utf8')),chunk=measured.jsResources.find(r=>r.path.startsWith('/_next/')&&r.path.endsWith('.js')).path
 assert.equal((await context.request.get(origin+chunk+'.map')).status(),404)
 const report={classification:'Additional local boundary checks, no game timing',delayedClientLoadingVisible:loadingVisible,icon:{path:icon,status:iconResponse.status(),brandedSvg:true},unknownRouteStatus:404,brandedRecoveryText:true,keyboardModeLinkFocusAndEnter:true,publicClientSourceMaps:mapFiles,guessedMapStatus:404}
 await writeFile(`${out}/quality-runtime.json`,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2))
}finally{release?.();await browser?.close();server.kill('SIGTERM')}

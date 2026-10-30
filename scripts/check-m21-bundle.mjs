import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import path from 'node:path'
// Pre-measurement local budget: same scene/dependencies, at most5% raw client growth.
const options={entryPoints:['components/os/league/play-training.tsx'],bundle:true,write:false,platform:'browser',format:'iife',minify:true,sourcemap:false,define:{'process.env.NODE_ENV':'"production"'}}
const files=['lib/league/simulation.ts','lib/league/motor.ts','lib/league/football-interaction.ts','lib/league/play-session.ts','components/os/league/play-training.tsx','components/os/league/play-stadium.tsx','components/os/league/play-profile.tsx']
const originals={}
for(const f of files){const result=spawnSync('git',['show',`HEAD:${f}`],{encoding:'utf8'});assert.equal(result.status,0);originals[path.resolve(f)]=result.stdout}
const before=await build({...options,plugins:[{name:'frozen-head',setup(b){b.onLoad({filter:/\.[tj]sx?$/},args=>originals[args.path]?{contents:originals[args.path],loader:args.path.endsWith('tsx')?'tsx':'ts',resolveDir:path.dirname(args.path)}:undefined)}}]})
const after=await build(options)
const baselineBytes=before.outputFiles[0].contents.length,currentBytes=after.outputFiles[0].contents.length
const browser=JSON.parse(await readFile('docs/quality/m2-1/architecture-resolution/browser.json','utf8'))
const report={scope:'Raw minified PlayTraining client, same dependencies and scene; independent from actual HTTP gzip transfer',baseline:'unchanged HEAD source via in-memory esbuild loader, no checkout/source mutation',baselineBytes,currentBytes,deltaBytes:currentBytes-baselineBytes,ratio:currentBytes/baselineBytes,maxRatio:1.05,passed:currentBytes<=baselineBytes*1.05,actualCompiledRouteEncodedJsBytes:browser.encodedJsBytes,publicSourceMaps:false}
assert.ok(report.passed,'raw client exceeded5% local growth budget')
await writeFile('docs/quality/m2-1/architecture-resolution/bundle.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2))

import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
export const evidenceRoot=process.env.STANDREAD_DETERMINISM_ROOT || 'docs/quality/m2-2-determinism-v3'
export async function loadFixture(){
 const p=process.env.STANDREAD_DETERMINISM_FIXTURE || 'docs/quality/m2-2-gates-v2/amendment-v2.2/fixtures.json'
 const data=JSON.parse(await readFile(p,'utf8')),f=Array.isArray(data)?data.find(f=>f.id==='passing-triangle-20261030-original'):data
 assert.equal(f.id,'passing-triangle-20261030-original');assert.equal(f.seed,20261030);assert.equal(f.inputs.length,600)
 return f
}
export async function loadReference(){
 const p=process.env.STANDREAD_DETERMINISM_REFERENCE || 'docs/quality/m2-2-gates-v2/amendment-v2.2/node-results.json'
 const data=JSON.parse(await readFile(p,'utf8'))
 return data.cases?data.cases.find(c=>c.id==='passing-triangle-20261030-original'):data
}

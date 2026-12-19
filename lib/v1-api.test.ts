import assert from 'node:assert/strict'
import test from 'node:test'
import { GET as getHome } from '../app/api/v1/home/route.ts'
import { GET as getStreams } from '../app/api/v1/media/streams/route.ts'
import { GET as getEntitlements, POST as postEntitlements } from '../app/api/v1/entitlements/route.ts'
import { GET as getSimSession } from '../app/api/v1/sim/session/route.ts'

test('v1 API routes enforce fail-closed rights, billing freeze 501, and SimProto v1 contract', async () => {
  const home = await getHome().then((r) => r.json())
  assert.equal(home.navigation.length, 13)
  assert.equal(home.providers.length, 7)

  // Media fail-closed negative control (missing ingest / unauthorized)
  const denied = await getStreams(new Request('http://127.0.0.1:3210/api/v1/media/streams?streamId=unknown-pirated'))
  assert.equal(denied.status, 403)
  const deniedBody = await denied.json()
  assert.equal('playbackUrl' in deniedBody, false)

  // Billing freeze gate
  const ent = await getEntitlements().then((r) => r.json())
  assert.equal(ent.billingEnabled, false)
  assert.equal(ent.selfServiceUpgradeAllowed, false)
  const purchase = await postEntitlements()
  assert.equal(purchase.status, 501)

  // Sim session contract
  const sim = await getSimSession().then((r) => r.json())
  assert.equal(sim.proto, 'standread.simproto/1')
  assert.equal(sim.tickHz, 60)
  assert.equal(sim.unrealClient.version, '5.8.3')
  assert.equal(sim.m22NativeParityGate, 'UNRESOLVED')
  assert.equal(sim.supportedRulesVersions.length, 3)
})


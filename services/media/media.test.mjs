import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluatePlaybackRights } from './rights-gate.ts'
import { startWatchPartyServer } from './watch-party-server.mjs'

test('rights gate fails closed on unauthorized, expired, wrong-territory, and low-tier streams', () => {
  const base = {
    streamId: 's1',
    title: 'Authorized Test',
    sourceType: 'authorized-match-feed',
    rightsGranted: true,
    allowedTerritories: ['GB', 'IE'],
    requiredTier: 'pro',
    expiresAtIso: '2030-01-01T00:00:00Z',
    playbackUrl: 'https://example.invalid/authorized.m3u8',
  }
  const ok = evaluatePlaybackRights({ stream: base, viewerTerritory: 'gb', viewerTier: 'pro', nowIso: '2026-12-19T00:00:00Z' })
  assert.equal(ok.allowed, true)
  assert.equal(ok.status, 200)

  // Negative controls — zero playbackUrl leaked on ANY denial
  const unauth = evaluatePlaybackRights({ stream: { ...base, sourceType: 'unauthorized-broadcast' }, viewerTerritory: 'GB', viewerTier: 'enterprise' })
  assert.equal(unauth.allowed, false); assert.equal(unauth.status, 403); assert.equal('playbackUrl' in unauth, false)

  const geo = evaluatePlaybackRights({ stream: base, viewerTerritory: 'US', viewerTier: 'enterprise' })
  assert.equal(geo.allowed, false); assert.equal(geo.reason, 'TERRITORY_RESTRICTED')

  const exp = evaluatePlaybackRights({ stream: { ...base, expiresAtIso: '2020-01-01T00:00:00Z' }, viewerTerritory: 'GB', viewerTier: 'enterprise' })
  assert.equal(exp.allowed, false); assert.equal(exp.reason, 'RIGHTS_EXPIRED')

  const tier = evaluatePlaybackRights({ stream: base, viewerTerritory: 'GB', viewerTier: 'free' })
  assert.equal(tier.allowed, false); assert.equal(tier.reason, 'ENTITLEMENT_INSUFFICIENT')
})

test('watch-party WebSocket sync stays well under 500ms, moderates chat, and enforces rights kill-switch', async () => {
  const srv = await startWatchPartyServer({ port: 0 })
  const open = async () => {
    const ws = new WebSocket(srv.url)
    const msgs = []
    ws.addEventListener('message', (e) => msgs.push(JSON.parse(String(e.data))))
    await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }) })
    return { ws, msgs }
  }
  const c1 = await open()
  const c2 = await open()
  try {
    await new Promise((r) => setTimeout(r, 80))
    const t1 = c1.msgs.find((m) => m.type === 'clock_sync')
    const t2 = c2.msgs.find((m) => m.type === 'clock_sync')
    assert.ok(t1 && t2)
    assert.ok(Math.abs(t1.roomClockMs - t2.roomClockMs) <= 500)

    // Moderation negative control
    c1.ws.send(JSON.stringify({ type: 'chat', author: 'troll', text: 'check out scam-link now' }))
    await new Promise((r) => setTimeout(r, 60))
    assert.ok(c1.msgs.some((m) => m.type === 'moderation' && m.code === 'BLOCKED_CONTENT'))
    assert.ok(!c2.msgs.some((m) => m.type === 'chat_message'))

    // Poll vote
    c2.ws.send(JSON.stringify({ type: 'poll_vote', pollId: 'poll-1', option: 'a' }))
    await new Promise((r) => setTimeout(r, 60))
    assert.ok(c1.msgs.some((m) => m.type === 'poll_update' && m.votes.a === 1))

    // Kill-switch revokes active sessions
    srv.killStream('LICENSE_REVOKED')
    await new Promise((r) => setTimeout(r, 60))
    assert.ok(c1.msgs.some((m) => m.type === 'rights_revoked' && m.reason === 'LICENSE_REVOKED'))
  } finally {
    c1.ws.close(); c2.ws.close(); await srv.close()
  }
})


import assert from 'node:assert/strict'
import { test } from 'node:test'
import { unexpectedConsoleErrors, isExpectedCancellation } from './browser-runtime-guard.mjs'
const origin = 'http://127.0.0.1:3400'
const url = `${origin}/_vercel/insights/script.js`
const response = { url, status: 404, resourceType: 'script' }
const error = { message: 'Failed to load resource: the server responded with a status of 404 (Not Found)', argumentCount: 0, location: { url } }
test('correlated local Analytics diagnostic alone is allowed', () => assert.deepEqual(unexpectedConsoleErrors([error], [response], origin), []))
for (const [name, changed, responses, base] of [
  ['application arguments', { ...error, argumentCount: 1 }, [response], origin],
  ['unrelated message', { ...error, message: 'application failed' }, [response], origin],
  ['unrelated attribution', { ...error, location: { url: `${origin}/app.js` } }, [response], origin],
  ['missing response', error, [], origin],
  ['wrong status', error, [{ ...response, status: 500 }], origin],
  ['wrong resource type', error, [{ ...response, resourceType: 'fetch' }], origin],
  ['hosted environment', error, [response], 'https://preview.example.test'],
]) test(`rejects ${name}`, () => assert.deepEqual(unexpectedConsoleErrors([changed], responses, base), [changed]))

const cancellation = { url: `${origin}/app?_rsc=fixture`, resourceType: 'fetch', headers: { prefetch: '1', rsc: '1' }, failure: { errorText: 'net::ERR_ABORTED' } }
test('only framework-marked aborted app prefetch is expected', () => {
  assert.equal(isExpectedCancellation(cancellation, [], origin), true)
  for (const changed of [
    { ...cancellation, headers: {} },
    { ...cancellation, failure: { errorText: 'net::ERR_CONNECTION_REFUSED' } },
    { ...cancellation, url: `${origin}/api/auth/get-session?_rsc=fixture` },
    { ...cancellation, resourceType: 'script' },
  ]) assert.equal(isExpectedCancellation(changed, [], origin), false)
})

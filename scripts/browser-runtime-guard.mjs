import assert from 'node:assert/strict'

// Only the local fixture lacks Vercel's hosted Analytics script. Correlate the
// browser-generated diagnostic with its exact failed script response; application
// console.error calls have arguments and must never qualify for this exception.
export function isLocalAnalyticsResponse(response, origin) {
  const base = new URL(origin)
  return base.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(base.hostname)
    && response.url === `${base.origin}/_vercel/insights/script.js`
    && response.status === 404 && response.resourceType === 'script'
}

export function unexpectedConsoleErrors(errors, responses, origin) {
  return errors.filter(error => !(error.argumentCount === 0
    && error.message === 'Failed to load resource: the server responded with a status of 404 (Not Found)'
    && responses.some(response => isLocalAnalyticsResponse(response, origin) && error.location.url === response.url)))
}

export function isExpectedCancellation(request, responses, origin) {
  if (request.failure?.errorText !== 'net::ERR_ABORTED') return false
  if (responses.some(response => isLocalAnalyticsResponse(response, origin) && request.url === response.url)) return true
  const url = new URL(request.url)
  return url.origin === new URL(origin).origin && url.pathname === '/app'
    && url.searchParams.has('_rsc') && request.resourceType === 'fetch'
    && request.headers?.prefetch === '1' && request.headers?.rsc === '1'
}

export function monitorRuntime(page, origin) {
  const evidence = { pageErrors: [], consoleErrors: [], failedResponses: [], failedRequests: [] }
  page.on('pageerror', error => evidence.pageErrors.push({ message: error.message, stack: error.stack, pageUrl: page.url() }))
  page.on('console', message => {
    if (message.type() === 'error') evidence.consoleErrors.push({ message: message.text(), pageUrl: page.url(), location: message.location(), argumentCount: message.args().length })
  })
  page.on('response', response => {
    if (response.status() >= 400) evidence.failedResponses.push({ url: response.url(), status: response.status(), resourceType: response.request().resourceType(), pageUrl: page.url() })
  })
  page.on('requestfailed', request => evidence.failedRequests.push({ url: request.url(), failure: request.failure(), resourceType: request.resourceType(), headers: { prefetch: request.headers()['next-router-prefetch'], rsc: request.headers().rsc }, pageUrl: page.url() }))
  return {
    evidence,
    assertClean() {
      assert.deepEqual(evidence.pageErrors, [], 'Uncaught application exceptions')
      assert.deepEqual(unexpectedConsoleErrors(evidence.consoleErrors, evidence.failedResponses, origin), [], 'Unexpected application console errors')
      assert.deepEqual(evidence.failedResponses.filter(response => !isLocalAnalyticsResponse(response, origin)), [], 'Unexpected failed resources')
      assert.deepEqual(evidence.failedRequests.filter(request => !isExpectedCancellation(request, evidence.failedResponses, origin)), [], 'Unexpected failed requests')
    },
  }
}

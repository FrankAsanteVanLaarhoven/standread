import assert from 'node:assert/strict'

/** Observe canonical movement while input is held, rather than assuming RAFs
 * and React's snapshot publication finish inside a fixed wall-clock sleep. */
export async function checkFallbackKeyboardMovement(page, timeout=15000) {
  const renderer=page.getByTestId('training-renderer')
  const before={tick:Number(await renderer.getAttribute('data-tick')),z:Number(await renderer.getAttribute('data-player-z'))}
  await page.getByLabel('Training controls',{exact:true}).focus()
  await page.keyboard.down('KeyW')
  try {
    await page.waitForFunction(before=>{
      const e=globalThis.document.querySelector('[data-testid="training-renderer"]')
      return Number(e?.getAttribute('data-tick'))>before.tick && Number(e?.getAttribute('data-player-z'))<before.z
    },before,{timeout})
  } finally { await page.keyboard.up('KeyW') }
  const after={tick:Number(await renderer.getAttribute('data-tick')),z:Number(await renderer.getAttribute('data-player-z'))}
  assert.ok(after.tick>before.tick,'fallback simulation must advance')
  assert.ok(after.z<before.z,'fallback keyboard movement must update canonical state')
  return {before,after}
}

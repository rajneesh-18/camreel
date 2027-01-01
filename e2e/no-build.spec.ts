import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

// The example loads camreel and Three.js from a CDN. Serve this checkout's files
// at those addresses, so the test covers the code here and needs no network.
test('the single-file example runs without a build step', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('requestfailed', (request) => errors.push(request.url()))
  const script = (path: string) => ({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: readFileSync(path) })
  await page.route('https://cdn.jsdelivr.net/npm/**', (route) => {
    const [, name, file] = new URL(route.request().url()).pathname.match(/^\/npm\/(three|camreel)@[\d.]+\/(.+)$/)!
    return route.fulfill(script(name === 'three' ? `node_modules/three/${file}` : file!))
  })
  await page.route('**/no-build', (route) => route.fulfill({ contentType: 'text/html', body: readFileSync('examples/no-build/index.html') }))
  await page.goto('/no-build')
  const views = new Set<string>()
  for (const id of ['one', 'two', 'three']) {
    await page.evaluate((id) => document.getElementById(id)!.scrollIntoView({ block: 'center' }), id)
    await page.waitForTimeout(1500)
    views.add(await page.evaluate(() => {
      // Read the canvas in the same task as a draw, before it is cleared.
      dispatchEvent(new Event('resize'))
      return new Promise<string>((done) => requestAnimationFrame(() => done(document.querySelector('canvas')!.toDataURL())))
    }))
  }
  expect(errors).toEqual([])
  expect(views.size).toBe(3)
})

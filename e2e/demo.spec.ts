import { expect, test, type Page } from '@playwright/test'

const pages = {
  lens: { path: '/', sections: ['intro', 'apart', 'iris', 'together'] },
  lighthouse: { path: '/lighthouse/', sections: ['dawn', 'noon', 'dusk', 'night'] },
  plain: { path: '/plain/', sections: ['lift', 'needle', 'spin', 'out'] },
  radio: { path: '/radio/', sections: ['radio', 'tune', 'reach', 'power', 'end'] },
}

/** Counts WebGL draw calls in `window.draws`. */
async function countDraws(page: Page) {
  await page.addInitScript(() => {
    const counter = window as unknown as { draws: number }
    counter.draws = 0
    const gl = WebGL2RenderingContext.prototype
    for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced'] as const) {
      const draw = gl[name] as (...args: unknown[]) => void
      ;(gl as unknown as Record<string, unknown>)[name] = function (this: unknown, ...args: unknown[]) {
        counter.draws++
        return draw.apply(this, args)
      }
    }
  })
}
const draws = (page: Page) => page.evaluate(() => (window as unknown as { draws: number }).draws)

/** Waits for the scene to draw and then stop drawing. */
async function settle(page: Page) {
  await expect.poll(() => draws(page)).toBeGreaterThan(0)
  await expect(async () => {
    const before = await draws(page)
    await page.waitForTimeout(400)
    expect(await draws(page)).toBe(before)
  }).toPass({ timeout: 20_000 })
}

/** Checks that two screenshots match, and keeps both when they don't. */
async function expectSame(actual: Buffer, expected: Buffer) {
  if (!actual.equals(expected)) {
    await test.info().attach('expected', { body: expected, contentType: 'image/png' })
    await test.info().attach('actual', { body: actual, contentType: 'image/png' })
  }
  expect(actual.equals(expected)).toBe(true)
}

const centre = (page: Page, id: string) =>
  page.evaluate((id) => document.getElementById(id)!.scrollIntoView({ block: 'center' }), id)

test.beforeEach(async ({ page }) => {
  const webgl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))
  expect(webgl, 'this browser has no WebGL 2, so nothing else can pass').toBe(true)
})

for (const [name, { path, sections }] of Object.entries(pages)) {
  test(`${name}: every section has its own view, and the page goes idle`, async ({ page }, info) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await countDraws(page)
    await page.goto(path)
    const views = new Set<string>()
    for (const [i, id] of sections.entries()) {
      await centre(page, id)
      await settle(page)
      await page.screenshot({ path: info.outputPath(`${i}-${id}.png`) })
      // Compare the scene alone, without the text over it.
      await page.addStyleTag({ content: 'main { visibility: hidden }' })
      views.add((await page.screenshot()).toString('base64'))
      await page.evaluate(() => document.head.lastElementChild!.remove())
    }
    expect(views.size).toBe(sections.length)
    expect(errors).toEqual([])
  })
}

test('the debug panel finds, frees and restores the camera', async ({ page, isMobile }) => {
  await countDraws(page)
  await page.goto('/?debug')
  const shot = page.getByRole('button', { name: '#apart' })
  await shot.click()
  await expect(shot).toHaveAttribute('aria-current', 'true')
  await settle(page)
  const before = await page.screenshot()

  await page.getByRole('button', { name: 'Move camera' }).click()
  const source = page.locator('[data-camreel-debug] pre')
  await expect(source).toContainText("at: '#apart'")
  const original = await source.textContent()
  const scrollY = await page.evaluate(() => window.scrollY)
  await page.mouse.move(200, 200)
  await page.mouse.down()
  await page.mouse.move(120, 160, { steps: 5 })
  await page.mouse.up()
  await expect(source).not.toHaveText(original!)
  if (isMobile) await expect(source).toContainText('portrait: {')
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY)

  await page.keyboard.press('Escape')
  await page.mouse.move(0, 0)
  await expect(source).toBeHidden()
  await settle(page)
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur())
  await expectSame(await page.screenshot(), before)
})

for (const path of ['/?debug', '/plain/?debug']) {
  test(`a shot kept in the panel is used straight away on ${path}`, async ({ page, isMobile }) => {
    await countDraws(page)
    await page.goto(path)
    const panel = page.locator('[data-camreel-debug]')
    const shots = panel.locator('li button')
    await shots.nth(1).click()
    await settle(page)
    const before = await page.screenshot()

    await panel.getByRole('button', { name: 'Move camera' }).click()
    await page.mouse.move(200, 200)
    await page.mouse.down()
    await page.mouse.move(140, 170, { steps: 5 })
    await page.mouse.up()
    await panel.getByRole('slider', { name: 'Lens' }).fill('60')
    // The source is written on the next frame.
    await expect(panel.locator('pre')).toContainText('fov: 60')
    if (isMobile) await expect(panel.locator('pre')).toContainText('portrait: {')
    await panel.getByRole('button', { name: 'Keep' }).click()
    await expect(shots.nth(1)).toContainText('edited')

    await shots.nth(2).click()
    await settle(page)
    await shots.nth(1).click()
    await settle(page)
    expect((await page.screenshot()).equals(before)).toBe(false)
    await expect(shots.nth(1)).toContainText('edited')
  })
}

test('turning the screen switches to the other set of shots and back', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await countDraws(page)
  const wide = { width: 760, height: 420 }
  await page.setViewportSize(wide)
  await page.goto('/radio/?debug')
  const view = async () => {
    await page.locator('[data-camreel-debug] li button').nth(2).click()
    await settle(page)
    await page.mouse.move(0, 0)
    // Leave out the panel: Chrome can draw its buttons a shade differently.
    return page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 420 } })
  }
  const before = await view()
  await page.setViewportSize({ width: 420, height: 900 })
  await view()
  await page.getByRole('button', { name: 'Move camera' }).click()
  await expect(page.locator('[data-camreel-debug] pre')).toContainText('portrait: { position: [-9, -1.8, 12]')
  await page.keyboard.press('Escape')
  await page.setViewportSize(wide)
  await expectSame(await view(), before)
  expect(errors).toEqual([])
})

test('with reduced motion, the scene holds a shot and then cuts to the next', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await countDraws(page)
  await page.goto('/')
  await page.addStyleTag({ content: 'main { visibility: hidden }' })
  const centreOf = (id: string) => page.evaluate((id) => {
    const element = document.getElementById(id)!
    return element.offsetTop + (element.offsetHeight - innerHeight) / 2
  }, id)
  const [from, to] = [await centreOf('apart'), await centreOf('iris')]
  const at = async (part: number) => {
    // Whole pixels: at a fraction, Firefox can draw the fixed canvas a pixel lower.
    await page.evaluate((y) => scrollTo(0, y), Math.round(from + (to - from) * part))
    await settle(page)
    return page.screenshot()
  }
  const start = await at(0)
  await expectSame(await at(0.3), start)
  const end = await at(0.7)
  expect(end.equals(start)).toBe(false)
  await expectSame(await at(1), end)
})

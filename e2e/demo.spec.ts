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
  expect((await page.screenshot()).equals(before)).toBe(true)
})

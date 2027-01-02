import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

// Small pages that check where camreel thinks each section is, as shown by the
// debug panel, in layouts that only a real browser can lay out.
async function open(page: Page, css: string, body: string, options = '') {
  await page.route('**/files/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace('/files/', '')
    return route.fulfill({ contentType: 'text/javascript', body: readFileSync(path) })
  })
  await page.route('**/layout-test', (route) => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><style>body { margin: 0 } canvas { position: fixed; inset: 0; width: 100%; height: 100% } section { height: 1500px } ${css}</style>
      <script type="importmap">{ "imports": {
        "three": "/files/node_modules/three/build/three.module.js",
        "three/addons/": "/files/node_modules/three/examples/jsm/" } }</script>
      <canvas></canvas>${body}
      <script type="module">
        import { PerspectiveCamera } from 'three'
        import { createReel } from '/files/dist/three.js'
        import { debugReel } from '/files/dist/three-debug.js'
        const reel = createReel({ canvas: document.querySelector('canvas'), render() {}, smooth: 0, ${options} })
        reel.camera(new PerspectiveCamera(), ['#a', '#b', '#c'].map((id, i) => ({ at: { target: id, align: 'start' }, position: [i, 0, 1] })))
        debugReel(reel)
      </script>`,
  }))
  await page.goto('/layout-test')
}
const rows = (page: Page) => page.locator('[data-camreel-debug] li')
const sections = '<section id="a"></section><section id="b"></section><section id="c"></section><section></section>'

test('sections that slide into place are measured where they end up', async ({ page }) => {
  await open(page, 'section { transform: translateY(200px); transition: transform 5s }', sections)
  await expect(rows(page)).toHaveText(['#a (start)0px', '#b (start)1500px', '#c (start)3000px'])
})

const bodies = {
  'a plain body': 'margin-top: 18px; padding-top: 1px',
  'a positioned body': 'position: relative; margin-top: 18px; padding-top: 1px',
}
for (const [name, css] of Object.entries(bodies)) {
  test(`measures the same from any scroll position in ${name}`, async ({ page }) => {
    await open(page, `body { ${css} } main { position: relative; margin-top: 20px; border: 3px solid }`, `<main>${sections}</main>`)
    const check = () => expect(async () => {
      const found = (await rows(page).allTextContents()).map((text) => Number(text.match(/(\d+)px/)![1]))
      expect(found).toHaveLength(3)
      // Dense screens scroll by fractions of a pixel, so allow for rounding.
      for (const [i, top] of [42, 1542, 3042].entries()) expect(Math.abs(found[i]! - top)).toBeLessThanOrEqual(1)
    }).toPass({ timeout: 5000 })
    await check()
    await page.evaluate(() => { scrollTo(0, 2000); dispatchEvent(new Event('resize')) })
    await check()
  })
}

for (const position of ['static', 'relative']) {
  test(`measures inside a ${position} scroll container`, async ({ page }) => {
    await open(
      page,
      `#box { position: ${position}; margin-top: 90px; border: 5px solid; height: 400px; overflow: auto }`,
      `<div id="box">${sections}</div>`,
      "container: document.querySelector('#box')",
    )
    const expected = ['#a (start)0px', '#b (start)1500px', '#c (start)3000px']
    await expect(rows(page)).toHaveText(expected)
    await page.evaluate(() => { document.querySelector('#box')!.scrollTop = 1700; dispatchEvent(new Event('resize')) })
    await expect(rows(page)).toHaveText(expected)
    await expect(rows(page).nth(1).getByRole('button')).toHaveAttribute('aria-current', 'true')
  })
}

for (const inside of [false, true]) {
  test(`measures an svg section ${inside ? 'inside a container' : 'on the page'}`, async ({ page }) => {
    const body = sections.replace('<section id="b"></section>', '<svg id="b"></svg>')
    await open(
      page,
      `svg { display: block; width: 100%; height: 1500px }
      #box { margin-top: 90px; border: 5px solid; ${inside ? 'height: 400px; overflow: auto' : 'border: 0; margin: 0'} }`,
      `<div id="box">${body}</div>`,
      inside ? "container: document.querySelector('#box')" : '',
    )
    const expected = ['#a (start)0px', '#b (start)1500px', '#c (start)3000px']
    await expect(rows(page)).toHaveText(expected)
    await page.evaluate((inside) => {
      if (inside) document.querySelector('#box')!.scrollTop = 1700
      else scrollTo(0, 1700)
      dispatchEvent(new Event('resize'))
    }, inside)
    await expect(rows(page)).toHaveText(expected)
  })
}

test('a section hidden on this screen is skipped, and comes back when shown', async ({ page }) => {
  await open(page, '#b { display: none }', sections)
  await expect(rows(page)).toHaveText(['#a (start)0px', '#b (start)not found', '#c (start)1500px'])
  await page.evaluate(() => { document.getElementById('b')!.style.display = 'block' })
  await expect(rows(page)).toHaveText(['#a (start)0px', '#b (start)1500px', '#c (start)3000px'])
})

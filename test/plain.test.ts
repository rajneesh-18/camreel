// @vitest-environment jsdom
import { Object3D, PerspectiveCamera, Vector3 } from 'three'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createReel, type Shot } from '../src/three.js'
import { debugReel } from '../src/three-debug.js'

let scrollY = 0
let frames: FrameRequestCallback[] = []
let resized: (() => void)[] = []
let canvas: HTMLCanvasElement
let canvasSize = { width: 1200, height: 800 }

// Three stacked 1000px sections in a 1000px viewport.
beforeEach(() => {
  scrollY = 0
  frames = []
  resized = []
  canvasSize = { width: 1200, height: 800 }
  document.body.innerHTML = '<section id="a"></section><section id="b"></section><section id="c"></section>'
  document.querySelectorAll('section').forEach((section, i) => {
    Object.defineProperties(section, { offsetTop: { value: i * 1000 }, offsetHeight: { value: 1000 } })
  })
  vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY)
  vi.stubGlobal('innerHeight', 1000)
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(1000)
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(3000)
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))
  vi.stubGlobal('cancelAnimationFrame', () => { frames = [] })
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resized.push(callback) }
    observe() {}
    disconnect() {}
  })
  canvas = document.createElement('canvas')
  Object.defineProperties(canvas, {
    clientWidth: { get: () => canvasSize.width },
    clientHeight: { get: () => canvasSize.height },
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const scrollTo = (y: number) => {
  scrollY = y
  window.dispatchEvent(new Event('scroll'))
}
const shots: Shot[] = [
  { at: '#a', position: [0, 0, 10], lookAt: [0, 0, 0], fov: 50, portrait: { position: [0, 0, 20] } },
  { at: '#b', position: [10, 0, 0] },
  { at: '#c', position: [0, 0, -10], fov: 30 },
]

test('moves a camera, objects and values from your own loop', () => {
  const reel = createReel({ canvas, smooth: 0 })
  const camera = new PerspectiveCamera()
  const box = new Object3D()
  let light = -1
  reel.camera(camera, shots)
  reel.object(box, [{ at: 0, scale: 1, curve: 'linear' }, { at: 1, scale: 3 }])
  const stop = reel.value([{ at: 0, value: 0, curve: 'linear' }, { at: 1, value: 10 }], (value) => { light = value })
  scrollTo(1000)
  expect(reel.update(0.016)).toBe(false)
  expect(camera.position.toArray()).toEqual([10, 0, 0])
  expect(camera.fov).toBeCloseTo(40)
  expect(box.scale.x).toBeCloseTo(2)
  expect(light).toBeCloseTo(5)
  expect(reel.progress).toBeCloseTo(0.5)
  expect(reel.sectionProgress(document.querySelector<HTMLElement>('#b')!)).toBeCloseTo(0.5)
  stop()
  scrollTo(2000)
  reel.update(0.016)
  expect(light).toBeCloseTo(5)
  expect(frames).toHaveLength(0) // no render function, so no loop of its own
  reel.dispose()
})

test('with render, draws only while something moves', () => {
  let now = 0
  const render = vi.fn()
  const reel = createReel({ canvas, render, smooth: 0.1 })
  reel.camera(new PerspectiveCamera(), shots)
  const run = () => {
    let count = 0
    while (frames.length && count < 500) {
      expect(frames).toHaveLength(1) // never two loops at once
      frames.shift()!(now += 16)
      count++
    }
    return count
  }
  expect(run()).toBe(1)
  scrollTo(1000)
  const moving = run()
  expect(moving).toBeGreaterThan(10)
  expect(moving).toBeLessThan(200)
  expect(render).toHaveBeenCalledTimes(1 + moving)
  scrollTo(0)
  reel.dispose()
  reel.invalidate()
  scrollTo(500)
  expect(frames).toHaveLength(0)
})

test('switches to portrait settings when the canvas changes shape', () => {
  const reel = createReel({ canvas, smooth: 0 })
  const camera = new PerspectiveCamera()
  reel.camera(camera, shots)
  reel.update(0)
  expect(camera.position.z).toBe(10)
  canvasSize = { width: 400, height: 800 }
  for (const callback of resized) callback()
  reel.update(0)
  expect(camera.position.z).toBe(20)
  reel.dispose()
})

test('the debug panel works without React and goes away with the reel', () => {
  const reel = createReel({ canvas, smooth: 0 })
  expect(() => debugReel(reel)).toThrow('reel.camera')
  const camera = new PerspectiveCamera()
  reel.camera(camera, shots)
  debugReel(reel)
  reel.update(0)
  const root = document.querySelector('[data-camreel-debug]')!.shadowRoot!
  expect([...root.querySelectorAll('li')].map((row) => row.textContent)).toEqual(['#a0px', '#b1000px', '#c2000px'])
  root.querySelector<HTMLButtonElement>('.move')!.click()
  camera.position.set(1, 2, 3)
  reel.update(0)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  root.querySelector<HTMLButtonElement>('.keep')!.click()
  reel.update(0)
  expect(camera.position.toArray()).toEqual([1, 2, 3])
  reel.dispose()
  expect(document.querySelector('[data-camreel-debug]')).toBeNull()
})

test('the plain version never reaches React', async () => {
  const { readFileSync } = await import('node:fs')
  const seen = new Set<string>()
  const outside = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    for (const [, from] of readFileSync(`src/${file}`, 'utf8').matchAll(/from '([^']+)'/g)) {
      if (from!.startsWith('./')) visit(from!.slice(2).replace('.js', '.ts'))
      else outside.add(from!)
    }
  }
  visit('three.ts')
  expect([...outside]).toEqual(['three'])
  visit('three-debug.ts')
  expect([...outside].sort()).toEqual(['three', 'three/addons/controls/OrbitControls.js'])
})

test('dispose takes the shift off the camera', () => {
  const reel = createReel({ canvas: document.createElement('canvas'), smooth: 0 })
  const camera = new PerspectiveCamera()
  reel.camera(camera, [{ at: 0, position: [0, 0, 5], shift: [0.2, 0] }])
  reel.update(0)
  expect(camera.view?.enabled).toBe(true)
  reel.dispose()
  expect(camera.view?.enabled).toBe(false)
})

test('follows a page moved just before the frame, as smooth-scroll libraries do', () => {
  const reel = createReel({ canvas, smooth: 0 })
  const camera = new PerspectiveCamera()
  reel.camera(camera, [{ at: '#a', position: [0, 0, 0], curve: 'linear' }, { at: '#b', position: [1000, 0, 0] }])
  scrollY = 400 // no scroll event yet
  reel.update(0.016)
  expect(camera.position.x).toBeCloseTo(400)
  reel.dispose()
})

test('rejects values of different shapes instead of animating NaN', () => {
  const reel = createReel({ canvas })
  const apply = () => {}
  expect(() => reel.value([{ at: 0, value: [1, 2, 3] }, { at: 1, value: [1, 2] }], apply)).toThrow('an array of 3 and an array of 2')
  expect(() => reel.value([{ at: 0, value: 1, portrait: { value: [1] as never } }], apply)).toThrow('a number and an array of 1')
  expect(() => reel.value([{ at: 0, value: [1] }, { at: 1, value: [2] }], apply)).not.toThrow()
  expect(() => reel.value([] as { at: number; value: number }[], apply)).not.toThrow()
  reel.dispose()
})

test('warns once about a page position that looks like pixels or a percentage', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const reel = createReel({ canvas })
  let value = -1
  reel.value([{ at: 0, value: 0 }, { at: 50, value: 1 }, { at: NaN, value: 7 }], (next) => { value = next })
  reel.update(0)
  reel.measure()
  reel.update(0)
  expect(warn.mock.calls.map(([message]) => String(message).split(' is')[0])).toEqual(['[camreel] at: 50', '[camreel] at: NaN'])
  expect(value).not.toBeNaN()
  reel.dispose()
})

test('warns about sections that stick to the screen', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  document.getElementById('b')!.style.position = 'sticky'
  const reel = createReel({ canvas })
  reel.camera(new PerspectiveCamera(), shots)
  reel.update(0)
  reel.measure()
  reel.update(0)
  expect(warn).toHaveBeenCalledTimes(1)
  expect(warn.mock.calls[0]![0]).toContain('#b is position: sticky')
  reel.dispose()
})

test('roll tilts the picture clockwise, and does not add up', () => {
  const reel = createReel({ canvas, smooth: 0 })
  const camera = new PerspectiveCamera()
  reel.camera(camera, [
    { at: '#a', position: [0, 0, 10], lookAt: [0, 0, 0], roll: 0, curve: 'linear' },
    { at: '#b', position: [0, 0, 10], roll: 90 },
  ])
  const up = () => {
    camera.updateMatrixWorld()
    return new Vector3(0, 1, 0).project(camera)
  }
  reel.update(0)
  expect(up().x).toBeCloseTo(0)
  expect(up().y).toBeGreaterThan(0.1)
  scrollTo(1000)
  for (let i = 0; i < 5; i++) reel.update(0)
  expect(up().x).toBeGreaterThan(0.1) // what pointed up now points right
  expect(up().y).toBeCloseTo(0)
  reel.dispose()
})

test('onShot reports the nearest shot, once per change', () => {
  const reel = createReel({ canvas, smooth: 0 })
  const seen: number[] = []
  const given = [...shots, { at: '#c', position: [0, 0, 1] } as const] // the last one hides the one before
  reel.camera(new PerspectiveCamera(), given, {
    onShot: (index, shot) => {
      seen.push(index)
      expect(shot).toBe(given[index])
    },
  })
  for (const y of [0, 100, 499, 501, 1000, 1400, 1600, 2000, 0]) {
    scrollTo(y)
    reel.update(0.016)
  }
  expect(seen).toEqual([0, 1, 3, 0])
  reel.dispose()
})

test('scrollTo goes to where a shot is reached', () => {
  const scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const reel = createReel({ canvas })
  const { scrollTo } = reel
  scrollTo('#b')
  scrollTo(1)
  scrollTo({ target: '#b', align: 'start', offset: 50 }, 'instant')
  scrollTo('#missing')
  expect(scrolled.mock.calls).toEqual([
    [{ top: 1000, behavior: 'smooth' }], [{ top: 2000, behavior: 'smooth' }], [{ top: 1050, behavior: 'instant' }],
  ])
  reel.dispose()
})

/** A reel with the debug panel open, and ways to use it. */
function openPanel() {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const reel = createReel({ canvas, smooth: 0 })
  const camera = new PerspectiveCamera()
  reel.camera(camera, shots)
  debugReel(reel)
  const root = document.querySelector('[data-camreel-debug]')!.shadowRoot!
  const button = (name: string) => root.querySelector<HTMLButtonElement>(name)!
  const press = (name: string) => {
    button(name).click()
    reel.update(0)
  }
  reel.update(0)
  return { reel, camera, root, button, press }
}

test('Reset puts back the shots from the code', () => {
  const { reel, camera, root, button, press } = openPanel()
  expect(button('.reset').hidden).toBe(true)
  for (const x of [1, 2]) {
    press('.move')
    camera.position.set(x, 2, 3)
    press('.keep')
    expect(camera.position.x).toBe(x)
  }
  expect(button('.reset').hidden).toBe(false)
  press('.reset')
  expect(camera.position.toArray()).toEqual([0, 0, 10])
  expect(button('.reset').hidden).toBe(true)
  expect(root.querySelector('li')!.textContent).toBe('#a0px')
  reel.dispose()
})

test('the panel folds away and comes back', () => {
  const { reel, root, button, press } = openPanel()
  const body = root.querySelector<HTMLElement>('.body')!
  press('.fold')
  expect(body.hidden).toBe(true)
  expect(button('.fold').textContent).toBe('Show')
  expect(button('.fold').getAttribute('aria-expanded')).toBe('false')
  press('.fold')
  expect(body.hidden).toBe(false)
  reel.dispose()
})

test('the panel edits the shift of one shot, and Cancel takes it off', () => {
  const { reel, camera, root, button, press } = openPanel()
  const aspect = camera.aspect
  const slide = (name: string, value: string) => {
    const input = root.querySelector<HTMLInputElement>(name)!
    input.value = value
    input.dispatchEvent(new Event('input'))
    reel.update(0)
  }
  press('.move')
  slide('.right', '0.2')
  expect(camera.view?.enabled).toBe(true)
  press('.cancel')
  expect(camera.view?.enabled).toBeFalsy()

  press('.move')
  slide('.right', '0.2')
  slide('.up', '-0.1')
  expect(camera.aspect).toBeCloseTo(aspect)
  expect(root.querySelector('pre')!.textContent).toContain('shift: [0.2, -0.1]')
  press('.keep')
  expect(camera.view!.offsetX / camera.view!.fullWidth).toBeCloseTo(-0.2)
  scrollTo(1000)
  reel.update(0)
  expect(camera.view!.offsetX).toBeCloseTo(0) // the next shot had none, and still has none
  press('.move')
  expect(root.querySelector('pre')!.textContent).toContain('shift: [0, 0]')
  press('.cancel')
  expect(button('.reset').hidden).toBe(false)
  press('.reset')
  reel.dispose()
})

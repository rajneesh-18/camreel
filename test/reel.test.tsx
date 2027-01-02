import { createRef, StrictMode } from 'react'
// @vitest-environment jsdom
import { act, useThree } from '@react-three/fiber'
import { create } from '@react-three/test-renderer'
import { AnimationClip, AnimationMixer, type Group, Object3D, Vector3, VectorKeyframeTrack, type PerspectiveCamera } from 'three'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ReelDebug } from '../src/debug.js'
import { editShot, shotSource, shotsSource } from '../src/format.js'
import { Reel, ReelCamera, ReelGroup, useReel, useReelValue, useSectionProgress, type ReelProps, type Shot } from '../src/index.js'

const VIEWPORT = 1000
let scrollY = 0
let onResize = () => {}
let reduced = false

// Three stacked sections, 1000px each, so centres land at scroll 0, 1000 and 2000.
beforeEach(() => {
  scrollY = 0
  reduced = false
  document.body.innerHTML = '<section id="a"></section><section id="b"></section><section id="c"></section>'
  vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY)
  vi.stubGlobal('innerHeight', VIEWPORT)
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(VIEWPORT)
  vi.stubGlobal('matchMedia', () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { onResize = callback }
    observe() {}
    disconnect() {}
  })
  layout(1000)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function layout(height: number) {
  const sections = [...document.querySelectorAll('section')]
  sections.forEach((section, i) => {
    Object.defineProperties(section, {
      offsetTop: { configurable: true, value: i * height },
      offsetHeight: { configurable: true, value: height },
    })
  })
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: sections.length * height })
}

function scrollTo(y: number) {
  scrollY = y
  window.dispatchEvent(new Event('scroll'))
}

async function mount(props: Partial<ReelProps> = {}) {
  let camera!: PerspectiveCamera
  let progress!: () => number
  const Probe = () => {
    camera = useThree((state) => state.camera) as PerspectiveCamera
    progress = useSectionProgress('#b')
    return null
  }
  const renderer = await create(
    <Reel smooth={0} {...props}>
      <ReelCamera shots={[
        { at: '#a', position: [0, 0, 10], lookAt: [0, 0, 0], fov: 50 },
        { at: '#b', position: [10, 0, 0], lookAt: [0, 0, 0] },
        { at: '#c', position: [0, 10, 0], fov: 30 },
      ]} />
      <ReelGroup poses={[{ at: 0, scale: 1, curve: 'linear' }, { at: 1, scale: 3 }]} />
      <Probe />
      {props.children}
    </Reel>,
  )
  const frame = (delta = 0.016) => renderer.advanceFrames(1, delta)
  await frame()
  return { renderer, frame, camera, progress }
}

test('camera reaches each shot when its section is centred', async () => {
  const { frame, camera } = await mount()
  expect(camera.position.toArray()).toEqual([0, 0, 10])
  scrollTo(1000)
  await frame()
  expect(camera.position.toArray()).toEqual([10, 0, 0])
  expect(camera.getWorldDirection(camera.position.clone()).x).toBeCloseTo(-1)
  expect(camera.fov).toBeCloseTo(40) // #b sets no fov, so it is halfway from 50 to 30
})

test('group and section progress follow the page', async () => {
  const { renderer, frame, progress } = await mount()
  scrollTo(1000)
  await frame()
  expect(renderer.scene.children[0]!.instance.scale.x).toBeCloseTo(2)
  expect(progress()).toBeCloseTo(0.5)
})

test('keys move with their sections when layout changes', async () => {
  const { frame, camera } = await mount()
  layout(2000)
  onResize()
  scrollTo(2500) // centre of #b is now 3000 - 500
  await frame()
  expect(camera.position.toArray()).toEqual([10, 0, 0])
})

test('smoothing catches up gradually, even after an idle gap', async () => {
  const { frame, camera } = await mount({ smooth: 0.2 })
  scrollTo(2000)
  await frame(30)
  expect(camera.position.y).toBeLessThan(5)
  for (let i = 0; i < 300; i++) await frame()
  expect(camera.position.toArray()).toEqual([0, 10, 0])
})

test('starts at a restored scroll position', async () => {
  scrollY = 2000
  const { camera } = await mount({ smooth: 1 })
  expect(camera.position.toArray()).toEqual([0, 10, 0])
})

test('reduced motion cuts between shots unless ignored', async () => {
  reduced = true
  const cut = await mount()
  scrollTo(400)
  await cut.frame()
  expect(cut.camera.position.toArray()).toEqual([0, 0, 10])
  const ignore = await mount({ reducedMotion: 'ignore' })
  expect(ignore.camera.position.x).toBeGreaterThan(0)
})

test('a missing section warns once and its key is skipped', async () => {
  document.querySelector('#b')!.remove()
  layout(1000)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const { frame, camera } = await mount()
  await frame()
  expect(warn.mock.calls.filter(([message]) => String(message).includes('"#b"'))).toHaveLength(1)
  scrollTo(500)
  await frame()
  expect(camera.position.x).toBe(0)
})

test('debug panel lists shots, frees the camera and gives it back', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(((options: ScrollToOptions) => scrollTo(options.top!)) as typeof window.scrollTo)
  const { renderer, frame, camera } = await mount({ children: <ReelDebug /> })
  const root = document.querySelector('[data-camreel-debug]')!.shadowRoot!
  const rows = () => [...root.querySelectorAll<HTMLButtonElement>('li button')]
  expect(rows().map((row) => row.textContent)).toEqual(['#a0px', '#b1000px', '#c2000px'])

  rows()[1]!.click()
  await frame()
  expect(rows()[1]!.getAttribute('aria-current')).toBe('true')
  expect(camera.position.toArray()).toEqual([10, 0, 0])

  const move = root.querySelector<HTMLButtonElement>('.move')!
  move.click()
  camera.position.set(1, 2, 3)
  await frame()
  expect(camera.position.toArray()).toEqual([1, 2, 3])
  expect(root.querySelector('pre')!.textContent).toContain('position: [1, 2, 3]')

  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  await frame()
  expect(camera.position.toArray()).toEqual([10, 0, 0])

  await renderer.unmount()
  expect(document.querySelector('[data-camreel-debug]')).toBeNull()
})

test('copied shots are valid source and keep the shot\'s other settings', () => {
  const source = shotSource(editShot(
    { at: { target: "[data-x='1']", align: 'start' }, fov: 40, curve: 'settle' },
    { position: [1.23456, -0.001, 3], lookAt: [0, 0, 0] }, false,
  ))
  expect(new Function(`return ${source}`)()).toEqual({
    at: { target: "[data-x='1']", align: 'start' }, position: [1.23, 0, 3], lookAt: [0, 0, 0], fov: 40, curve: 'settle',
  })
})

test('portrait overrides apply only on a tall canvas', async () => {
  const shots: Shot[] = [{ at: 0, position: [1, 0, 0], fov: 40, portrait: { position: [9, 0, 0] } }]
  const view = async (width: number, height: number) => {
    let camera!: PerspectiveCamera
    const Probe = () => { camera = useThree((state) => state.camera) as PerspectiveCamera; return null }
    const renderer = await create(<Reel smooth={0}><ReelCamera shots={shots} /><Probe /></Reel>, { width, height })
    await renderer.advanceFrames(1, 0.016)
    return [camera.position.x, camera.fov]
  }
  expect(await view(1200, 800)).toEqual([1, 40])
  expect(await view(400, 800)).toEqual([9, 40])
})

test('orbit goes around the look-at point and still hits every shot', async () => {
  const shots: Shot[] = [
    { at: '#a', position: [1, 0, 8], lookAt: [1, 0, 0] },
    { at: '#b', position: [1.1, 0, -6] },
    { at: '#c', position: [1, 5, 0], lookAt: [1, 0, 0] },
  ]
  let camera!: PerspectiveCamera
  const Probe = () => { camera = useThree((state) => state.camera) as PerspectiveCamera; return null }
  const renderer = await create(<Reel smooth={0}><ReelCamera path="orbit" shots={shots} /><Probe /></Reel>)
  const at = async (y: number) => { scrollTo(y); await renderer.advanceFrames(1, 0.016); return camera.position.clone() }
  const close = (p: Vector3, [x, y, z]: number[]) => expect(p.distanceTo(new Vector3(x, y, z))).toBeLessThan(1e-6)
  close(await at(0), [1, 0, 8])
  close(await at(1000), [1.1, 0, -6])
  close(await at(2000), [1, 5, 0])
  for (let y = 0; y <= 1000; y += 50) {
    expect((await at(y)).distanceTo(new Vector3(1, 0, 0))).toBeGreaterThan(5.99)
  }
})

test('a phone address bar hiding does not move the shots', async () => {
  const { frame, camera } = await mount()
  scrollTo(700)
  await frame()
  const before = camera.position.toArray()
  vi.stubGlobal('innerHeight', VIEWPORT + 80)
  window.dispatchEvent(new Event('resize'))
  await frame()
  expect(camera.position.toArray()).toEqual(before)
})

test('notices content that grows without a resize event', async () => {
  const { frame, camera } = await mount()
  layout(2000)
  scrollTo(2500)
  await frame()
  expect(camera.position.toArray()).toEqual([10, 0, 0])
})

test('follows a scroll container', async () => {
  const box = document.createElement('div')
  const section = document.createElement('section')
  box.append(section)
  document.body.append(box)
  Object.defineProperties(box, { clientHeight: { value: 400 }, scrollHeight: { value: 1400 } })
  Object.defineProperties(box, { offsetTop: { value: 50 } })
  Object.defineProperties(section, { offsetTop: { value: 50 + 700 }, offsetHeight: { value: 200 } })
  const shots: Shot[] = [
    { at: 0, position: [0, 0, 0], curve: 'linear' },
    { at: { target: { current: section } }, position: [6, 0, 0] }, // centred at 700 + 100 - 200 = 600
  ]
  let camera!: PerspectiveCamera
  const Probe = () => { camera = useThree((state) => state.camera) as PerspectiveCamera; return null }
  const renderer = await create(
    <Reel smooth={0} container={{ current: box }}><ReelCamera shots={shots} /><Probe /></Reel>,
  )
  box.scrollTop = 300
  box.dispatchEvent(new Event('scroll'))
  await renderer.advanceFrames(1, 0.016)
  expect(camera.position.x).toBeCloseTo(3)
})

test('copying on a portrait canvas changes only the portrait overrides', () => {
  const source = shotSource(editShot(
    { at: '#a', position: [1, 1, 1], hold: 0.5 }, { position: [2, 2, 2], lookAt: [0, 1, 0], fov: 60 }, true,
  ))
  expect(new Function(`return ${source}`)()).toEqual({
    at: '#a', position: [1, 1, 1], hold: 0.5, portrait: { position: [2, 2, 2], lookAt: [0, 1, 0], fov: 60 },
  })
})

test('shift moves the picture on screen without moving the camera', async () => {
  const shots: Shot[] = [{ at: 0, position: [0, 0, 5], lookAt: [0, 0, 0], shift: [0.2, 0.1] }]
  let camera!: PerspectiveCamera
  const Probe = () => { camera = useThree((state) => state.camera) as PerspectiveCamera; return null }
  const renderer = await create(<Reel smooth={0}><ReelCamera shots={shots} /><Probe /></Reel>)
  await renderer.advanceFrames(1, 0.016)
  camera.updateMatrixWorld()
  // Screen coordinates run from -1 to 1, so a fifth of the width is 0.4.
  const centre = new Vector3(0, 0, 0).project(camera)
  expect(centre.x).toBeCloseTo(0.4)
  expect(centre.y).toBeCloseTo(0.2)
  expect(camera.position.toArray()).toEqual([0, 0, 5])
  await renderer.update(<Reel smooth={0}><Probe /></Reel>)
  expect(camera.view?.enabled).toBeFalsy()
})

test('useReelValue drives numbers, colours and animation clips', async () => {
  const model = new Object3D()
  const mixer = new AnimationMixer(model)
  const action = mixer.clipAction(new AnimationClip('lift', 2, [new VectorKeyframeTrack('.position', [0, 2], [0, 0, 0, 0, 8, 0])])).play()
  action.paused = true // as in the README
  let intensity = -1
  let colour: number[] = []
  const Values = () => {
    useReelValue([{ at: 0, value: 0, curve: 'linear' }, { at: 1, value: 10 }], (value) => { intensity = value })
    useReelValue([{ at: 0, value: [1, 0, 0], curve: 'linear' }, { at: 1, value: [0, 0, 1] }], (value) => { colour = [...value] })
    useReelValue([{ at: 0, value: 0, curve: 'linear' }, { at: 1, value: 2 }], (time) => {
      action.time = time
      mixer.update(0)
    })
    return null
  }
  const { frame } = await mount({ children: <Values /> })
  expect(intensity).toBe(0)
  scrollTo(1000) // halfway: the page scrolls 2000px
  await frame()
  expect(intensity).toBeCloseTo(5)
  expect(colour).toEqual([0.5, 0, 0.5])
  expect(model.position.y).toBeCloseTo(4)
  // Reaching the end must not stop it from playing back.
  scrollTo(2000)
  await frame()
  expect(model.position.y).toBeCloseTo(8)
  scrollTo(500)
  await frame()
  expect(model.position.y).toBeCloseTo(2)
})

test('each section is measured once per layout, however many tracks use it', async () => {
  const section = document.querySelector('#b')!
  const measure = vi.fn(() => 1000)
  Object.defineProperty(section, 'offsetTop', { get: measure })
  const poses = [{ at: '#a', scale: 1 }, { at: '#b', scale: 2 }]
  const { frame } = await mount({ children: Array.from({ length: 50 }, (_, i) => <ReelGroup key={i} poses={poses} />) })
  await frame()
  // StrictMode is off, so one measure pass on mount.
  expect(measure).toHaveBeenCalledTimes(1)
})

test('measure() picks up sections that were replaced at the same page size', async () => {
  let measure!: () => void
  const Grab = () => { const reel = useReel(); measure = () => reel.measure(); return null }
  const { frame, camera } = await mount({ children: <Grab /> })
  const [a, b] = [document.querySelector('#a')!, document.querySelector('#b')!]
  a.id = 'b'
  b.id = 'a'
  measure()
  await frame()
  expect(camera.position.toArray()).toEqual([10, 0, 0])
})

test('the panel marks a shot that another one covers', async () => {
  await mount({ children: <><ReelCamera shots={[{ at: 0, position: [0, 0, 1] }, { at: '#a', position: [0, 0, 2] }, { at: 1, position: [0, 0, 3] }]} /><ReelDebug /></> })
  const rows = [...document.querySelector('[data-camreel-debug]')!.shadowRoot!.querySelectorAll('li button')]
  expect(rows.map((row) => row.textContent)).toEqual(['0%hidden by #a', '#a0px', '100%2000px'])
})

test('unmounting leaves no listeners or elements behind', async () => {
  const live = new Map<string, number>()
  const count = (type: string, by: number) => live.set(type, (live.get(type) ?? 0) + by)
  const add = window.addEventListener.bind(window)
  const remove = window.removeEventListener.bind(window)
  vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, ...rest: [never]) => { count(type, 1); add(type, ...rest) }) as never)
  vi.spyOn(window, 'removeEventListener').mockImplementation(((type: string, ...rest: [never]) => { count(type, -1); remove(type, ...rest) }) as never)
  const before = document.body.children.length
  for (let i = 0; i < 20; i++) {
    const { renderer } = await mount({ children: <ReelDebug /> })
    expect(live.get('scroll')).toBe(1)
    await renderer.unmount()
  }
  expect([live.get('scroll'), live.get('resize'), live.get('keydown')]).toEqual([0, 0, 0])
  expect(document.body.children.length).toBe(before)
})

test('smoothing takes the same time at 30 and 120 frames a second', async () => {
  const after = async (fps: number) => {
    scrollY = 0
    const { renderer, frame, camera } = await mount({ smooth: 0.3 })
    scrollTo(1000)
    for (let i = 0; i < fps / 5; i++) await frame(1 / fps)
    const { x } = camera.position
    await renderer.unmount()
    return x
  }
  expect(await after(30)).toBeCloseTo(await after(120), 5)
})

test('keeping a shot uses it at once, until the code changes the list', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(((options: ScrollToOptions) => scrollTo(options.top!)) as typeof window.scrollTo)
  const first: Shot[] = [{ at: '#a', position: [0, 0, 10], lookAt: [0, 0, 0], fov: 50 }, { at: '#b', position: [10, 0, 0] }]
  let camera!: PerspectiveCamera
  const Probe = () => { camera = useThree((state) => state.camera) as PerspectiveCamera; return null }
  const scene = (shots: Shot[]) => <Reel smooth={0}><ReelCamera shots={shots} /><Probe /><ReelDebug /></Reel>
  const renderer = await create(scene(first))
  const frame = () => renderer.advanceFrames(1, 0.016)
  await frame()
  const root = document.querySelector('[data-camreel-debug]')!.shadowRoot!
  const press = (name: string) => root.querySelector<HTMLButtonElement>(name)!.click()
  const label = () => root.querySelector('li')!.textContent

  press('.move')
  camera.position.set(1, 2, 3)
  const lens = root.querySelector<HTMLInputElement>('.lens input')!
  lens.value = '70'
  lens.dispatchEvent(new Event('input'))
  await frame()
  await act(async () => press('.keep'))
  await frame()
  expect(label()).toBe('#aedited, 0px')
  expect(camera.fov).toBe(70)
  scrollTo(1000)
  await frame()
  expect(camera.position.toArray()).toEqual([10, 0, 0])
  scrollTo(0)
  await frame()
  expect(camera.position.toArray()).toEqual([1, 2, 3])
  expect(first[0]!.position).toEqual([0, 0, 10])

  await renderer.update(scene([{ at: '#a', position: [4, 4, 4] }]))
  await frame()
  expect(camera.position.toArray()).toEqual([4, 4, 4])
  expect(label()).toBe('#a0px')
})

test('cancelling puts the lens and camera back', async () => {
  const { frame, camera } = await mount({ children: <ReelDebug /> })
  const root = document.querySelector('[data-camreel-debug]')!.shadowRoot!
  root.querySelector<HTMLButtonElement>('.move')!.click()
  camera.position.set(1, 2, 3)
  camera.fov = 90
  root.querySelector<HTMLButtonElement>('.cancel')!.click()
  await frame()
  expect(camera.position.toArray()).toEqual([0, 0, 10])
  expect(camera.fov).toBe(50)
})

test('the whole list copies as valid source', () => {
  const shots: Shot[] = [
    { at: '#a', position: [1, 2, 3], shift: [0.2, 0], portrait: { position: [4, 5, 6] } },
    { at: 0.5, curve: 'cut', hold: 1 },
  ]
  expect(new Function(`return ${shotsSource(shots)}`)()).toEqual(shots)
})

test('changing the lens of one shot leaves the others alone when none sets fov', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(((options: ScrollToOptions) => scrollTo(options.top!)) as typeof window.scrollTo)
  const shots: Shot[] = [{ at: '#a', position: [0, 0, 10], lookAt: [0, 0, 0] }, { at: '#b', position: [10, 0, 0], lookAt: [0, 0, 0] }]
  let camera!: PerspectiveCamera
  const Probe = () => { camera = useThree((state) => state.camera) as PerspectiveCamera; return null }
  const renderer = await create(<Reel smooth={0}><ReelCamera shots={shots} /><Probe /><ReelDebug /></Reel>)
  const frame = () => renderer.advanceFrames(1, 0.016)
  await frame()
  const fov = camera.fov
  const root = document.querySelector('[data-camreel-debug]')!.shadowRoot!
  root.querySelector<HTMLButtonElement>('.move')!.click()
  const lens = root.querySelector<HTMLInputElement>('.lens input')!
  lens.value = '20'
  lens.dispatchEvent(new Event('input'))
  await frame()
  await act(async () => root.querySelector<HTMLButtonElement>('.keep')!.click())
  await frame()
  expect(camera.fov).toBe(20)
  scrollTo(1000)
  await frame()
  expect(camera.fov).toBe(fov)
})

test('measure works when taken out of useReel', async () => {
  let measure!: () => void
  const Probe = () => { ({ measure } = useReel()); return null }
  await mount({ children: <Probe /> })
  expect(() => measure()).not.toThrow()
})

test('unmounting removes every listener, also in strict mode', async () => {
  const live = new Map<string, number>()
  const count = (by: number) => (type: string) => { live.set(type, (live.get(type) ?? 0) + by) }
  const { addEventListener, removeEventListener } = window
  vi.spyOn(window, 'addEventListener').mockImplementation(function (this: Window, ...args: Parameters<typeof addEventListener>) {
    count(1)(args[0]); addEventListener.apply(window, args)
  } as typeof addEventListener)
  vi.spyOn(window, 'removeEventListener').mockImplementation(function (this: Window, ...args: Parameters<typeof removeEventListener>) {
    count(-1)(args[0]); removeEventListener.apply(window, args)
  } as typeof removeEventListener)
  const shots: Shot[] = [{ at: '#a', position: [0, 0, 10] }]
  const renderer = await create(<StrictMode><Reel><ReelCamera shots={shots} /><ReelDebug /></Reel></StrictMode>)
  await renderer.advanceFrames(1, 0.016)
  for (const type of ['scroll', 'resize', 'keydown']) expect(live.get(type), type).toBe(1)
  expect(document.querySelectorAll('[data-camreel-debug]')).toHaveLength(1)
  await renderer.unmount()
  for (const type of ['scroll', 'resize', 'keydown']) expect(live.get(type), type).toBe(0)
  expect(document.querySelector('[data-camreel-debug]')).toBeNull()
})

test('suggests the # when a section name is missing it', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const renderer = await create(
    <Reel><ReelCamera shots={[{ at: 'b', position: [0, 0, 1] }, { at: 'nowhere', position: [0, 0, 2] }]} /></Reel>,
  )
  await renderer.advanceFrames(1, 0.016)
  const messages = warn.mock.calls.map(([message]) => String(message))
  expect(messages.find((message) => message.includes('"b"'))).toContain('Did you mean "#b"?')
  expect(messages.find((message) => message.includes('"nowhere"'))).not.toContain('Did you mean')
})

test('finds ids that are not valid CSS, and survives a selector that makes no sense', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  document.getElementById('b')!.id = '3d:intro'
  let camera!: PerspectiveCamera
  const Probe = () => {
    camera = useThree((state) => state.camera) as PerspectiveCamera
    return null
  }
  const renderer = await create(
    <Reel smooth={0}>
      <ReelCamera shots={[
        { at: '#a', position: [0, 0, 1] },
        { at: '#3d:intro', position: [0, 0, 2] },
        { at: '##', position: [0, 0, 3] },
      ]} />
      <Probe />
    </Reel>,
  )
  scrollTo(1000)
  await renderer.advanceFrames(1, 0.016)
  expect(camera.position.z).toBe(2)
  expect(warn.mock.calls.some(([message]) => String(message).includes('"##"'))).toBe(true)
})

test('ReelGroup hands out its group through ref', async () => {
  const object = createRef<Group>()
  const callback = vi.fn()
  const poses = [{ at: 0, position: [1, 2, 3] }] as const
  const renderer = await create(
    <Reel smooth={0}>
      <ReelGroup ref={object} poses={poses} name="first" />
      <ReelGroup ref={callback} poses={poses} />
    </Reel>,
  )
  await renderer.advanceFrames(1, 0.016)
  expect(object.current!.name).toBe('first')
  expect(object.current!.position.toArray()).toEqual([1, 2, 3])
  expect(callback.mock.calls[0]![0].isGroup).toBe(true)
  await renderer.unmount()
  expect(object.current).toBeNull()
})

test('a copied shot keeps a custom curve', () => {
  const slowStart = (t: number) => t * t
  expect(shotSource({ at: 0, curve: slowStart })).toContain('curve: slowStart,')
  const [unnamed] = [(t: number) => t * 2]
  expect(shotSource({ at: 0, curve: unnamed })).toMatch(/curve: \(t\) => t \* 2,/)
})

test('enabled={false} leaves the camera to something else', async () => {
  let camera!: PerspectiveCamera
  const Probe = () => {
    camera = useThree((state) => state.camera) as PerspectiveCamera
    return null
  }
  const shots = [{ at: 0, position: [0, 0, 5] }, { at: 1, position: [0, 0, 9] }] as const
  const scene = (enabled: boolean) => <Reel smooth={0}><ReelCamera shots={shots} enabled={enabled} /><Probe /></Reel>
  const renderer = await create(scene(true))
  await renderer.advanceFrames(1, 0.016)
  expect(camera.position.z).toBe(5)
  await renderer.update(scene(false))
  camera.position.set(1, 2, 3)
  scrollTo(2000)
  await renderer.advanceFrames(2, 0.016)
  expect(camera.position.toArray()).toEqual([1, 2, 3])
  await renderer.update(scene(true))
  await renderer.advanceFrames(1, 0.016)
  expect(camera.position.toArray()).toEqual([0, 0, 9])
})

test('onShot works with a new function and new shots on every render', async () => {
  const onShot = vi.fn()
  const scene = () => (
    <Reel smooth={0}>
      <ReelCamera
        shots={[{ at: '#a', position: [0, 0, 1] }, { at: '#b', position: [0, 0, 2] }]}
        onShot={(index) => onShot(index)}
      />
    </Reel>
  )
  const renderer = await create(scene())
  await renderer.advanceFrames(2, 0.016)
  await renderer.update(scene())
  await renderer.advanceFrames(2, 0.016)
  scrollTo(1000)
  await renderer.advanceFrames(2, 0.016)
  expect(onShot.mock.calls).toEqual([[0], [1]])
})

test('scrollTo jumps for visitors who prefer reduced motion', async () => {
  reduced = true
  const scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  let scrollTo!: ReturnType<typeof useReel>['scrollTo']
  const Probe = () => {
    scrollTo = useReel().scrollTo
    return null
  }
  await create(<Reel><Probe /></Reel>)
  scrollTo('#b')
  expect(scrolled).toHaveBeenCalledWith({ top: 1000, behavior: 'auto' })
})

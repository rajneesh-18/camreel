// @vitest-environment jsdom
import { useThree } from '@react-three/fiber'
import { create } from '@react-three/test-renderer'
import type { PerspectiveCamera } from 'three'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Reel, ReelCamera, ReelGroup, useSectionProgress, type ReelProps } from '../src/index.js'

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
    section.getBoundingClientRect = () => ({ top: i * height - scrollY, height }) as DOMRect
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

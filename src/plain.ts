import type { Object3D, OrthographicCamera, PerspectiveCamera } from 'three'
import {
  applyPose, applyShot, applyValue, createPoseTracks, createShotTracks, createShotWatcher, createValueTracks,
  isPortrait,
  listen, usesShift, watchReducedMotion, type AnyValueKey, type ApplyValue, type OnShot, type Path, type Size,
} from './core.js'
import { ScrollState, type Anchor, type Target } from './scroll.js'
import type { Pose, Shot, ValueKey } from './types.js'

export interface ReelOptions {
  /** Your renderer's canvas. */
  canvas: HTMLElement
  /**
   * Draws the scene. When given, camreel runs the animation loop, and only while
   * something is moving. Leave it out to call `update` from your own loop.
   */
  render?: () => void
  /** Seconds the scene takes to catch up with the page. 0 disables smoothing. Default 0.15. */
  smooth?: number
  /**
   * For visitors who prefer reduced motion: 'cut' jumps between keys instead of
   * moving through them, 'ignore' animates anyway. Default 'cut'.
   */
  reducedMotion?: 'cut' | 'ignore'
  /** The scrolling element, when it isn't the page itself. */
  container?: HTMLElement | null
}

export type Remove = () => void

export interface Reel {
  /**
   * Moves a camera through a list of shots. With path 'orbit' it swings around
   * the look-at point instead of taking the direct line. `onShot` is called with
   * the nearest shot at the start, and whenever that changes. Returns a function
   * that stops it.
   */
  camera(
    camera: PerspectiveCamera | OrthographicCamera,
    shots: readonly Shot[],
    options?: { path?: Path; onShot?: OnShot },
  ): Remove
  /** Moves an object through a list of poses. Returns a function that stops it. */
  object(object: Object3D, poses: readonly Pose[]): Remove
  /**
   * Animates anything else: calls `apply` on every update with the value at the
   * current scroll position. An array value is reused, so copy it if you keep it.
   * Returns a function that stops it.
   */
  value(keys: readonly ValueKey<number>[], apply: (value: number) => void): Remove
  value(keys: readonly ValueKey<readonly number[]>[], apply: (value: number[]) => void): Remove
  /**
   * Moves everything to the current scroll position. `delta` is the time since
   * the last call, in seconds. Returns true while still catching up with the page.
   */
  update(delta: number): boolean
  /** Asks for a new frame, for example after a model loads. Needs `render`. */
  invalidate(): void
  /** Measures every section again, after a change that keeps the page's size. */
  measure(): void
  /** Scrolls the page to where a key with this `at` is reached. Smooth unless the visitor prefers reduced motion. */
  scrollTo(at: Anchor, behavior?: ScrollBehavior): void
  /** An element's progress through the viewport, 0 as it enters to 1 as it leaves. */
  sectionProgress(target: Target): number
  /** Smoothed page progress, 0 to 1. */
  readonly progress: number
  /** Removes every listener and stops the loop. */
  dispose(): void
}

interface Internals {
  scroll: ScrollState
  camera: PerspectiveCamera | OrthographicCamera | null
  onUpdate: Set<() => void>
  onDispose: Set<() => void>
}

const internals = new WeakMap<Reel, Internals>()

/** Internal: what the debug panel needs. */
export function internalsOf(reel: Reel): Internals {
  const found = internals.get(reel)
  if (!found) throw new Error('[camreel] Expected a reel made by createReel, from the same copy of camreel.')
  return found
}

/** Ties a Three.js scene to the page's scroll. */
export function createReel(options: ReelOptions): Reel {
  const { canvas, render, smooth = 0.15, reducedMotion = 'cut', container = null } = options
  const scroll = new ScrollState()
  const inner: Internals = { scroll, camera: null, onUpdate: new Set(), onDispose: new Set() }
  const size: Size = { width: 0, height: 0 }
  const movers = new Set<{ rebuild(): void; move(): void; remove: Remove }>()
  let frame = 0
  let last = 0
  let disposed = false

  function invalidate() {
    if (render && !frame && !disposed) frame = requestAnimationFrame(loop)
  }

  function loop(now: number) {
    // Cleared first, so a request made while drawing gets its own frame.
    frame = 0
    const moving = update((now - last) / 1000)
    last = now
    render!()
    if (moving) invalidate()
  }

  function readSize() {
    const { clientWidth, clientHeight } = canvas
    if (clientWidth === size.width && clientHeight === size.height) return
    size.width = clientWidth
    size.height = clientHeight
    const portrait = isPortrait(size)
    if (portrait !== scroll.portrait) {
      scroll.portrait = portrait
      for (const mover of movers) mover.rebuild()
    }
    invalidate()
  }

  function update(delta: number): boolean {
    const moving = scroll.step(delta, smooth)
    for (const mover of movers) mover.move()
    for (const callback of inner.onUpdate) callback()
    return moving
  }

  function add(rebuild: () => () => void, removed?: () => void) {
    const mover = {
      rebuild: () => { mover.move = rebuild() },
      move: () => {},
      remove: () => { if (movers.delete(mover)) removed?.() },
    }
    mover.rebuild()
    movers.add(mover)
    invalidate()
    return mover
  }

  readSize()
  const observer = new ResizeObserver(readSize)
  observer.observe(canvas)
  const stopListening = listen(scroll, container, invalidate)
  const stopWatching = watchReducedMotion(scroll, reducedMotion, invalidate)

  const reel: Reel = {
    camera(camera, given, { path = 'straight', onShot } = {}) {
      let shots = given
      const watch = createShotWatcher()
      const edit = (edited: readonly Shot[]) => {
        shots = scroll.shots = edited
        mover.rebuild()
        invalidate()
      }
      inner.camera = camera
      scroll.shots = shots
      scroll.editShots = edit
      const mover = add(
        () => {
          const sample = createShotTracks(shots, scroll.portrait, path)
          return () => {
            applyShot(camera, scroll, size, sample(scroll))
            if (onShot) watch(shots, scroll, onShot)
          }
        },
        () => {
          if (usesShift(shots)) camera.clearViewOffset()
          if (scroll.editShots !== edit) return
          scroll.shots = []
          scroll.editShots = null
          scroll.lookAt = null
        },
      )
      return mover.remove
    },
    object(object, poses) {
      return add(() => {
        const sample = createPoseTracks(poses, scroll.portrait)
        return () => applyPose(object, sample(scroll))
      }).remove
    },
    value(keys: readonly AnyValueKey[], apply: ApplyValue) {
      return add(() => {
        const sample = createValueTracks(keys, scroll.portrait)
        return () => applyValue(keys, apply, sample(scroll))
      }).remove
    },
    update,
    invalidate,
    measure: () => scroll.measure(),
    scrollTo: scroll.scrollTo,
    sectionProgress: (target) => scroll.sectionProgress(target),
    get progress() {
      return scroll.progress
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      stopListening()
      stopWatching()
      for (const callback of inner.onDispose) callback()
      for (const mover of movers) mover.remove()
    },
  }
  internals.set(reel, inner)
  return reel
}

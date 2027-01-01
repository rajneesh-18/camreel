'use client'
import { useFrame, useThree, type ThreeElements } from '@react-three/fiber'
import {
  createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type ReactNode, type RefObject,
} from 'react'
import type { Group, PerspectiveCamera } from 'three'
import { clamp, ScrollState, type Anchor, type Target } from './scroll.js'
import { toOrbit } from './orbit.js'
import { compileTrack, type Curve, type Sampler, type TrackKey } from './track.js'

export type Vec3 = readonly [x: number, y: number, z: number]

interface Key {
  /** Where on the page this key is reached. */
  at: Anchor
  /** How to travel to the next key. Default 'smooth'. */
  curve?: Curve
  /** Screens of scrolling to stay at this key, centred on it. Default 0. */
  hold?: number
}

type Overrides<K> = Partial<Omit<K, 'at' | 'portrait'>>

export interface Shot extends Key {
  position?: Vec3
  lookAt?: Vec3
  /** Perspective cameras only. */
  fov?: number
  /**
   * Slides the picture across the screen, as a fraction of its width and height,
   * to leave room for text. [0.2, 0] moves everything right by a fifth.
   */
  shift?: readonly [x: number, y: number]
  /** Most useful with orthographic cameras. */
  zoom?: number
  /** Replaces any of the above when the canvas is taller than it is wide. */
  portrait?: Overrides<Shot>
}

export interface Pose extends Key {
  position?: Vec3
  /** Radians, interpolated per axis, so full turns work. */
  rotation?: Vec3
  scale?: number | Vec3
  /** Replaces any of the above when the canvas is taller than it is wide. */
  portrait?: Overrides<Pose>
}

// Negative priorities run before the app's own useFrame callbacks without
// taking over rendering, so those callbacks can layer motion on top.
const SCROLL_PRIORITY = -100
const APPLY_PRIORITY = -99

const ReelContext = createContext<ScrollState | null>(null)

export interface ReelProps {
  children?: ReactNode
  /** Seconds the scene takes to catch up with the page. 0 disables smoothing. Default 0.15. */
  smooth?: number
  /**
   * For visitors who prefer reduced motion: 'cut' jumps between keys instead of
   * moving through them, 'ignore' animates anyway. Default 'cut'.
   */
  reducedMotion?: 'cut' | 'ignore'
  /** The scrolling element, when it isn't the page itself. */
  container?: RefObject<HTMLElement | null>
}

/** Tracks page scroll for everything inside it. Place it inside `<Canvas>`. */
export function Reel({ children, smooth = 0.15, reducedMotion = 'cut', container }: ReelProps) {
  const [scroll] = useState(() => new ScrollState())
  const invalidate = useThree((state) => state.invalidate)

  useLayoutEffect(() => {
    const element = container?.current ?? null
    if (container && !element) {
      console.warn('[camreel] The container ref is empty, so the page scroll is used instead.')
    }
    scroll.container = element
    scroll.onMeasure = invalidate
    const onScroll = () => {
      scroll.read()
      invalidate()
    }
    const onLayout = () => scroll.measure()
    onLayout()
    // Start in place when the browser restores a scroll position.
    scroll.y = scroll.targetY

    const observer = new ResizeObserver(onLayout)
    const box = element ?? document.body
    for (const observed of [box, ...box.children]) observer.observe(observed)
    const source = element ?? window
    source.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onLayout)
    return () => {
      observer.disconnect()
      source.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onLayout)
    }
  }, [scroll, invalidate, container])

  useLayoutEffect(() => {
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const update = () => {
      scroll.reduced = reducedMotion === 'cut' && !!query?.matches
      invalidate()
    }
    update()
    query?.addEventListener('change', update)
    return () => query?.removeEventListener('change', update)
  }, [scroll, invalidate, reducedMotion])

  useFrame((_, delta) => {
    if (scroll.step(delta, smooth)) invalidate()
  }, SCROLL_PRIORITY)

  return <ReelContext value={scroll}>{children}</ReelContext>
}

/** Live scroll state. Read it inside `useFrame`; it does not re-render. */
export function useReel(): Readonly<Pick<ScrollState, 'y' | 'max' | 'progress' | 'reduced' | 'measure'>> {
  return useScrollState()
}

/** Internal: the full state, shared with the debug panel. */
export function useScrollState(): ScrollState {
  const scroll = useContext(ReelContext)
  if (!scroll) throw new Error('[camreel] This must be used inside <Reel>, within <Canvas>.')
  return scroll
}

/**
 * Returns a function giving an element's progress through the viewport:
 * 0 as its top enters at the bottom, 1 as its bottom leaves at the top.
 */
export function useSectionProgress(target: Target): () => number {
  const scroll = useScrollState()
  const cache = useRef<{ version: number; target: Target; bounds: ReturnType<ScrollState['bounds']> }>(null)
  return useCallback(() => {
    if (cache.current?.version !== scroll.version || cache.current.target !== target) {
      cache.current = { version: scroll.version, target, bounds: scroll.bounds(target) }
    }
    const { bounds } = cache.current
    if (!bounds) return 0
    return clamp((scroll.y + scroll.viewport - bounds.top) / (bounds.height + scroll.viewport), 0, 1)
  }, [scroll, target])
}

type Channels<K> = { [name: string]: (key: K) => readonly number[] | undefined }
type Values = { [name: string]: number[] | undefined }

/** Applies each key's portrait overrides when the canvas is portrait. */
function useOriented<K extends Key & { portrait?: Partial<K> }>(keys: readonly K[]): readonly K[] {
  const portrait = useThree((state) => state.size.height > state.size.width)
  return useMemo(
    () => (portrait ? keys.map((key) => (key.portrait ? { ...key, ...key.portrait } : key)) : keys),
    [keys, portrait],
  )
}

/** Samples each channel at the current scroll offset, every frame. */
function useTracks<K extends Key>(keys: readonly K[], channels: Channels<K>, apply: (values: Values) => void) {
  const scroll = useScrollState()
  const invalidate = useThree((state) => state.invalidate)
  const compiled = useRef<{
    keys: readonly K[]
    version: number
    tracks: { name: string; sample: Sampler }[]
    values: Values
  }>(null)

  useEffect(() => invalidate(), [keys, invalidate])

  useFrame(() => {
    if (compiled.current?.keys !== keys || compiled.current.version !== scroll.version) {
      const placed = keys.map((key) => ({ key, y: scroll.resolve(key.at) }))
      const tracks: { name: string; sample: Sampler }[] = []
      const values: Values = {}
      for (const [name, read] of Object.entries(channels)) {
        const trackKeys: TrackKey[] = []
        for (const { key, y } of placed) {
          const value = read(key)
          if (y !== null && value) trackKeys.push({ y, value, curve: key.curve, hold: (key.hold ?? 0) * scroll.viewport })
        }
        const sample = compileTrack(trackKeys)
        if (!sample) continue
        tracks.push({ name, sample })
        values[name] = []
      }
      compiled.current = { keys, version: scroll.version, tracks, values }
    }
    const { tracks, values } = compiled.current
    for (const { name, sample } of tracks) sample(scroll.y, values[name]!, scroll.reduced)
    apply(values)
  }, APPLY_PRIORITY)
}

const shotChannels: Channels<Shot & { orbit?: Vec3 }> = {
  position: (shot) => shot.position,
  orbit: (shot) => shot.orbit,
  shift: (shot) => shot.shift,
  lookAt: (shot) => shot.lookAt,
  fov: (shot) => (shot.fov === undefined ? undefined : [shot.fov]),
  zoom: (shot) => (shot.zoom === undefined ? undefined : [shot.zoom]),
}

export interface ReelCameraProps {
  shots: readonly Shot[]
  /**
   * How the camera travels between positions. 'straight' takes the direct line;
   * 'orbit' swings around the look-at point, so it can't pass through your model.
   * Default 'straight'.
   */
  path?: 'straight' | 'orbit'
}

/** Moves the canvas's default camera through a list of shots. */
export function ReelCamera({ shots, path = 'straight' }: ReelCameraProps) {
  const camera = useThree((state) => state.camera)
  const scroll = useScrollState()

  const size = useThree((state) => state.size)
  const portrait = size.height > size.width
  const oriented = useOriented(shots)
  const keys = useMemo(() => (path === 'orbit' ? toOrbit(oriented) : oriented), [path, oriented])

  useLayoutEffect(() => {
    scroll.portrait = portrait
    scroll.shots = shots
    return () => {
      scroll.shots = []
      scroll.lookAt = null
    }
  }, [scroll, shots, portrait])

  const shifts = shots.some((shot) => shot.shift || shot.portrait?.shift)
  useLayoutEffect(() => {
    if (shifts) return () => (camera as PerspectiveCamera).clearViewOffset()
  }, [camera, shifts])

  useTracks(keys, shotChannels, ({ position, orbit, lookAt, fov, shift, zoom }) => {
    if (scroll.freeCamera) return
    scroll.lookAt = lookAt ?? null
    if (position) camera.position.fromArray(position)
    if (orbit && lookAt) {
      camera.position.setFromSphericalCoords(orbit[0]!, orbit[1]!, orbit[2]!)
      camera.position.x += lookAt[0]!
      camera.position.y += lookAt[1]!
      camera.position.z += lookAt[2]!
    }
    if (lookAt) camera.lookAt(lookAt[0]!, lookAt[1]!, lookAt[2]!)
    let lensChanged = false
    if (fov && (camera as PerspectiveCamera).isPerspectiveCamera) {
      const perspective = camera as PerspectiveCamera
      lensChanged = perspective.fov !== fov[0]
      perspective.fov = fov[0]!
    }
    if (zoom && camera.zoom !== zoom[0]) {
      camera.zoom = zoom[0]!
      lensChanged = true
    }
    if (shift) {
      const { view } = camera as PerspectiveCamera
      const { width, height } = size
      const x = -shift[0]! * width
      const y = shift[1]! * height
      if (
        !view?.enabled || view.offsetX !== x || view.offsetY !== y ||
        view.fullWidth !== width || view.fullHeight !== height
      ) {
        ;(camera as PerspectiveCamera).setViewOffset(width, height, x, y, width, height)
      }
    }
    if (lensChanged) camera.updateProjectionMatrix()
  })
  return null
}

const poseChannels: Channels<Pose> = {
  position: (pose) => pose.position,
  rotation: (pose) => pose.rotation,
  scale: ({ scale }) => (typeof scale === 'number' ? [scale, scale, scale] : scale),
}

export type ReelGroupProps = Omit<ThreeElements['group'], 'ref'> & { poses: readonly Pose[] }

/** A group that moves through a list of poses as the page scrolls. */
export function ReelGroup({ poses, ...props }: ReelGroupProps) {
  const group = useRef<Group>(null)
  useTracks(useOriented(poses), poseChannels, ({ position, rotation, scale }) => {
    if (!group.current) return
    if (position) group.current.position.fromArray(position)
    if (rotation) group.current.rotation.set(rotation[0]!, rotation[1]!, rotation[2]!)
    if (scale) group.current.scale.fromArray(scale)
  })
  return <group {...props} ref={group} />
}

export interface ValueKey<T extends number | readonly number[]> extends Key {
  value: T
  /** Replaces any of the above when the canvas is taller than it is wide. */
  portrait?: Overrides<ValueKey<T>>
}

const valueChannels: Channels<ValueKey<number | readonly number[]>> = {
  value: ({ value }) => (typeof value === 'number' ? [value] : value),
}

/**
 * Animates anything else: lights, materials, uniforms, animation clips. Calls
 * `apply` every rendered frame with the value at the current scroll position.
 * An array value is reused between frames, so copy it if you keep it.
 */
export function useReelValue(keys: readonly ValueKey<number>[], apply: (value: number) => void): void
export function useReelValue(
  keys: readonly ValueKey<readonly number[]>[],
  apply: (value: number[]) => void,
): void
export function useReelValue(
  keys: readonly ValueKey<number | readonly number[]>[],
  apply: ((value: number) => void) | ((value: number[]) => void),
): void {
  const single = typeof keys[0]?.value === 'number'
  useTracks(useOriented(keys), valueChannels, ({ value }) => {
    if (value) (apply as (value: number | number[]) => void)(single ? value[0]! : value)
  })
}

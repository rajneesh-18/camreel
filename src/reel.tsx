'use client'
import { useFrame, useThree, type ThreeElements } from '@react-three/fiber'
import {
  createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState,
  type ReactNode,
} from 'react'
import type { Group, PerspectiveCamera } from 'three'
import { clamp, ScrollState, type Anchor, type Target } from './scroll.js'
import { compileTrack, type Curve, type Sampler, type TrackKey } from './track.js'

export type Vec3 = readonly [x: number, y: number, z: number]

interface Key {
  /** Where on the page this key is reached. */
  at: Anchor
  /** How to travel to the next key. Default 'smooth'. */
  curve?: Curve
}

export interface Shot extends Key {
  position?: Vec3
  lookAt?: Vec3
  /** Perspective cameras only. */
  fov?: number
  /** Most useful with orthographic cameras. */
  zoom?: number
}

export interface Pose extends Key {
  position?: Vec3
  /** Radians, interpolated per axis, so full turns work. */
  rotation?: Vec3
  scale?: number | Vec3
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
}

/** Tracks page scroll for everything inside it. Place it inside `<Canvas>`. */
export function Reel({ children, smooth = 0.15, reducedMotion = 'cut' }: ReelProps) {
  const [scroll] = useState(() => new ScrollState())
  const invalidate = useThree((state) => state.invalidate)

  useLayoutEffect(() => {
    const onScroll = () => {
      scroll.read()
      invalidate()
    }
    const onLayout = () => {
      scroll.measure()
      invalidate()
    }
    onLayout()
    // Start in place when the browser restores a scroll position.
    scroll.y = scroll.targetY

    const observer = new ResizeObserver(onLayout)
    observer.observe(document.body)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onLayout)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onLayout)
    }
  }, [scroll, invalidate])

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
export function useReel(): Readonly<Pick<ScrollState, 'y' | 'max' | 'progress' | 'reduced'>> {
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
          if (y !== null && value) trackKeys.push({ y, value, curve: key.curve })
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

const shotChannels: Channels<Shot> = {
  position: (shot) => shot.position,
  lookAt: (shot) => shot.lookAt,
  fov: (shot) => (shot.fov === undefined ? undefined : [shot.fov]),
  zoom: (shot) => (shot.zoom === undefined ? undefined : [shot.zoom]),
}

/** Moves the canvas's default camera through a list of shots. */
export function ReelCamera({ shots }: { shots: readonly Shot[] }) {
  const camera = useThree((state) => state.camera)
  const scroll = useScrollState()

  useLayoutEffect(() => {
    scroll.shots = shots
    return () => {
      scroll.shots = []
      scroll.lookAt = null
    }
  }, [scroll, shots])

  useTracks(shots, shotChannels, ({ position, lookAt, fov, zoom }) => {
    if (scroll.freeCamera) return
    scroll.lookAt = lookAt ?? null
    if (position) camera.position.fromArray(position)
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
  useTracks(poses, poseChannels, ({ position, rotation, scale }) => {
    if (!group.current) return
    if (position) group.current.position.fromArray(position)
    if (rotation) group.current.rotation.set(rotation[0]!, rotation[1]!, rotation[2]!)
    if (scale) group.current.scale.fromArray(scale)
  })
  return <group {...props} ref={group} />
}

'use client'
import { useFrame, useThree, type ThreeElements } from '@react-three/fiber'
import {
  createContext, useCallback, useContext, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState,
  type ReactNode, type Ref, type RefObject,
} from 'react'
import type { Group, PerspectiveCamera } from 'three'
import {
  applyPose, applyShot, applyValue, createPoseTracks, createShotTracks, createShotWatcher, createValueTracks,
  isPortrait,
  listen, usesShift, watchReducedMotion, type AnyValueKey, type ApplyValue, type OnShot, type Path, type Values,
} from './core.js'
import { ScrollState, type Target } from './scroll.js'
import type { Pose, Shot, ValueKey } from './types.js'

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
    return listen(scroll, element, invalidate)
  }, [scroll, invalidate, container])

  useLayoutEffect(
    () => watchReducedMotion(scroll, reducedMotion, invalidate),
    [scroll, invalidate, reducedMotion],
  )

  useFrame((_, delta) => {
    if (scroll.step(delta, smooth)) invalidate()
  }, SCROLL_PRIORITY)

  return <ReelContext value={scroll}>{children}</ReelContext>
}

/** Live scroll state. Read it inside `useFrame`; it does not re-render. */
export function useReel(): Readonly<Pick<ScrollState, 'y' | 'max' | 'progress' | 'reduced' | 'measure' | 'scrollTo'>> {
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
  return useCallback(() => scroll.sectionProgress(target), [scroll, target])
}

const usePortrait = () => useThree((state) => isPortrait(state.size))

/** Samples the tracks at the current scroll offset, every frame. */
function useTracks(sample: (scroll: ScrollState) => Values, apply: (values: Values) => void) {
  const scroll = useScrollState()
  const invalidate = useThree((state) => state.invalidate)
  useEffect(() => invalidate(), [sample, invalidate])
  useFrame(() => apply(sample(scroll)), APPLY_PRIORITY)
}

export interface ReelCameraProps {
  shots: readonly Shot[]
  /**
   * How the camera travels between positions. 'straight' takes the direct line;
   * 'orbit' swings around the look-at point, so it can't pass through your model.
   * Default 'straight'.
   */
  path?: Path
  /** False leaves the camera alone, so that something else, such as OrbitControls, can move it. Default true. */
  enabled?: boolean
  /** Called with the nearest shot at the start, and whenever that changes. */
  onShot?: OnShot
}

/** Moves the canvas's default camera through a list of shots. */
export function ReelCamera({ shots: given, path = 'straight', enabled = true, onShot }: ReelCameraProps) {
  // Shots edited in the debug panel, for as long as the list they came from stays.
  const [edit, setEdit] = useState<{ given: readonly Shot[]; shots: readonly Shot[] } | null>(null)
  const shots = edit?.given === given ? edit.shots : given
  const camera = useThree((state) => state.camera)
  const scroll = useScrollState()

  const invalidate = useThree((state) => state.invalidate)
  const size = useThree((state) => state.size)
  const portrait = usePortrait()

  useLayoutEffect(() => {
    scroll.portrait = portrait
    scroll.shots = shots
    scroll.editShots = (shots) => setEdit({ given, shots })
    return () => {
      scroll.shots = []
      scroll.editShots = null
      scroll.lookAt = null
    }
  }, [scroll, given, shots, portrait])

  const [watch] = useState(createShotWatcher)
  const shifts = usesShift(shots)
  useLayoutEffect(() => {
    if (shifts) return () => (camera as PerspectiveCamera).clearViewOffset()
  }, [camera, shifts])

  const sample = useMemo(() => createShotTracks(shots, portrait, path), [shots, portrait, path])
  useEffect(() => invalidate(), [enabled, invalidate])
  useTracks(sample, (values) => {
    if (enabled) applyShot(camera, scroll, size, values)
    if (onShot) watch(shots, scroll, onShot)
  })
  return null
}

export type ReelGroupProps = ThreeElements['group'] & { poses: readonly Pose[] }

/** A group that moves through a list of poses as the page scrolls. */
export function ReelGroup({ poses, ref, ...props }: ReelGroupProps) {
  const group = useRef<Group>(null)
  useImperativeHandle(ref as Ref<Group>, () => group.current!, [])
  const portrait = usePortrait()
  const sample = useMemo(() => createPoseTracks(poses, portrait), [poses, portrait])
  useTracks(sample, (values) => {
    if (group.current) applyPose(group.current, values)
  })
  return <group {...props} ref={group} />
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
export function useReelValue(keys: readonly AnyValueKey[], apply: ApplyValue): void {
  const portrait = usePortrait()
  const sample = useMemo(() => createValueTracks(keys, portrait), [keys, portrait])
  useTracks(sample, (values) => applyValue(keys, apply, values))
}

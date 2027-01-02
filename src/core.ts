import type { Camera, Object3D, OrthographicCamera, PerspectiveCamera } from 'three'
import { toOrbit } from './orbit.js'
import type { ScrollState } from './scroll.js'
import { compileTrack, type Sampler, type TrackKey } from './track.js'
import type { Key, Pose, Shot, ValueKey, Vec3 } from './types.js'

// Everything the React and plain Three.js versions share.

export type Channels<K> = { [name: string]: (key: K) => readonly number[] | undefined }
export type Values = { [name: string]: number[] | undefined }
export type Path = 'straight' | 'orbit'
export interface Size { width: number; height: number }

export const isPortrait = (size: Size) => size.height > size.width

/** Applies each key's portrait overrides when the canvas is portrait. */
export function orient<K extends Key & { portrait?: Partial<K> }>(keys: readonly K[], portrait: boolean): readonly K[] {
  return portrait ? keys.map((key) => (key.portrait ? { ...key, ...key.portrait } : key)) : keys
}

/**
 * Returns a function that samples every channel at the current scroll offset.
 * The result is reused between calls.
 */
export function createTracks<K extends Key>(keys: readonly K[], channels: Channels<K>) {
  let version = -1
  let tracks: { sample: Sampler; out: number[] }[] = []
  let values: Values = {}
  return (scroll: ScrollState): Values => {
    if (version !== scroll.version) {
      version = scroll.version
      tracks = []
      values = {}
      const placed = keys.map((key) => ({ key, y: scroll.resolve(key.at) }))
      for (const [name, read] of Object.entries(channels)) {
        const trackKeys: TrackKey[] = []
        for (const { key, y } of placed) {
          const value = read(key)
          if (y !== null && value) trackKeys.push({ y, value, curve: key.curve, hold: (key.hold ?? 0) * scroll.viewport })
        }
        const sample = compileTrack(trackKeys)
        if (sample) tracks.push({ sample, out: (values[name] = []) })
      }
    }
    for (const { sample, out } of tracks) sample(scroll.y, out, scroll.reduced)
    return values
  }
}

const shotChannels: Channels<Shot & { orbit?: Vec3 }> = {
  position: (shot) => shot.position,
  orbit: (shot) => shot.orbit,
  shift: (shot) => shot.shift,
  lookAt: (shot) => shot.lookAt,
  fov: (shot) => (shot.fov === undefined ? undefined : [shot.fov]),
  zoom: (shot) => (shot.zoom === undefined ? undefined : [shot.zoom]),
  roll: (shot) => (shot.roll === undefined ? undefined : [shot.roll]),
}

export function createShotTracks(shots: readonly Shot[], portrait: boolean, path: Path) {
  const oriented = orient(shots, portrait)
  return createTracks(path === 'orbit' ? toOrbit(oriented) : oriented, shotChannels)
}

export function applyShot(camera: Camera, scroll: ScrollState, size: Size, values: Values): void {
  const { position, orbit, lookAt, fov, shift, zoom, roll } = values
  if (scroll.freeCamera) return
  scroll.lookAt = lookAt ?? null
  if (position) camera.position.fromArray(position)
  if (orbit && lookAt) {
    camera.position.setFromSphericalCoords(orbit[0]!, orbit[1]!, orbit[2]!)
    camera.position.x += lookAt[0]!
    camera.position.y += lookAt[1]!
    camera.position.z += lookAt[2]!
  }
  if (lookAt) {
    camera.lookAt(lookAt[0]!, lookAt[1]!, lookAt[2]!)
    // Turning the camera one way turns the picture the other. Without a look-at
    // point nothing resets the camera, so a roll would add up frame after frame.
    if (roll) camera.rotateZ((roll[0]! * Math.PI) / 180)
  }

  const lens = camera as PerspectiveCamera | OrthographicCamera
  let changed = false
  if (fov && 'fov' in lens && lens.fov !== fov[0]) {
    lens.fov = fov[0]!
    changed = true
  }
  if (zoom && lens.zoom !== zoom[0]) {
    lens.zoom = zoom[0]!
    changed = true
  }
  if (shift) {
    const { view } = lens
    const { width, height } = size
    const x = -shift[0]! * width
    const y = shift[1]! * height
    if (
      !view?.enabled || view.offsetX !== x || view.offsetY !== y ||
      view.fullWidth !== width || view.fullHeight !== height
    ) {
      lens.setViewOffset(width, height, x, y, width, height)
      changed = false // setViewOffset updates the projection itself
    }
  }
  if (changed) lens.updateProjectionMatrix()
}

export type OnShot = (index: number, shot: Shot) => void

/** Returns a function that reports the nearest shot whenever it becomes a different one. */
export function createShotWatcher() {
  let version = -1
  let watched: readonly Shot[] = []
  let places: (number | null)[] = []
  let current = -1
  return (shots: readonly Shot[], scroll: ScrollState, onShot: OnShot): void => {
    if (version !== scroll.version || watched !== shots) {
      version = scroll.version
      watched = shots
      places = shots.map((shot) => scroll.resolve(shot.at))
    }
    let nearest = -1
    let distance = Infinity
    places.forEach((y, i) => {
      // Of two shots at one offset only the later is seen.
      if (y !== null && Math.abs(y - scroll.y) <= distance) {
        nearest = i
        distance = Math.abs(y - scroll.y)
      }
    })
    if (nearest < 0 || nearest === current) return
    current = nearest
    onShot(nearest, shots[nearest]!)
  }
}

export const usesShift = (shots: readonly Shot[]) => shots.some((shot) => shot.shift || shot.portrait?.shift)

const poseChannels: Channels<Pose> = {
  position: (pose) => pose.position,
  rotation: (pose) => pose.rotation,
  scale: ({ scale }) => (typeof scale === 'number' ? [scale, scale, scale] : scale),
}

export function createPoseTracks(poses: readonly Pose[], portrait: boolean) {
  return createTracks(orient(poses, portrait), poseChannels)
}

export function applyPose(object: Object3D, { position, rotation, scale }: Values): void {
  if (position) object.position.fromArray(position)
  if (rotation) object.rotation.set(rotation[0]!, rotation[1]!, rotation[2]!)
  if (scale) object.scale.fromArray(scale)
}

export type AnyValueKey = ValueKey<number | readonly number[]>
export type ApplyValue = ((value: number) => void) | ((value: number[]) => void)

const valueChannels: Channels<AnyValueKey> = {
  value: ({ value }) => (typeof value === 'number' ? [value] : value),
}

const shape = (value: number | readonly number[]) =>
  typeof value === 'number' ? 'a number' : `an array of ${value.length}`

export function createValueTracks(keys: readonly AnyValueKey[], portrait: boolean) {
  const shapes = new Set(keys.flatMap(({ value, portrait }) => [value, portrait?.value ?? value].map(shape)))
  if (shapes.size > 1) {
    // Halfway between them is NaN, which is hard to trace back to here.
    throw new Error(`[camreel] Every value in a list needs the same shape, but this one mixes ${[...shapes].join(' and ')}.`)
  }
  return createTracks(orient(keys, portrait), valueChannels)
}

export function applyValue(keys: readonly AnyValueKey[], apply: ApplyValue, { value }: Values): void {
  if (!value) return
  const single = typeof keys[0]!.value === 'number'
  ;(apply as (value: number | number[]) => void)(single ? value[0]! : value)
}

/** Follows the page, or `container`, and starts at its current offset. Returns a cleanup. */
export function listen(scroll: ScrollState, container: HTMLElement | null, changed: () => void): () => void {
  scroll.container = container
  scroll.onMeasure = changed
  const onScroll = () => {
    scroll.read()
    changed()
  }
  const onLayout = () => scroll.measure()
  onLayout()
  // Start in place when the browser restores a scroll position.
  scroll.y = scroll.targetY

  const observer = new ResizeObserver(onLayout)
  const box = container ?? document.body
  for (const observed of [box, ...box.children]) observer.observe(observed)
  const source = container ?? window
  source.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onLayout)
  return () => {
    observer.disconnect()
    source.removeEventListener('scroll', onScroll)
    window.removeEventListener('resize', onLayout)
  }
}

export function watchReducedMotion(scroll: ScrollState, mode: 'cut' | 'ignore', changed: () => void): () => void {
  const query = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  const update = () => {
    scroll.reduced = mode === 'cut' && !!query?.matches
    changed()
  }
  update()
  query?.addEventListener('change', update)
  return () => query?.removeEventListener('change', update)
}

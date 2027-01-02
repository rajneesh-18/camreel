import type { Anchor } from './scroll.js'
import type { Curve } from './track.js'

export type Vec3 = readonly [x: number, y: number, z: number]

export interface Key {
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
  /** Tilts the picture, in degrees clockwise. */
  roll?: number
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

export interface ValueKey<T extends number | readonly number[]> extends Key {
  value: T
  /** Replaces any of the above when the canvas is taller than it is wide. */
  portrait?: Overrides<ValueKey<T>>
}

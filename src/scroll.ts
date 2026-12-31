import type { RefObject } from 'react'
import type { Shot } from './reel.js'

export type Target = string | RefObject<HTMLElement | null>

/**
 * Where on the page a key sits:
 * - `'#features'`: when that element is centred in the viewport
 * - `0.5`: halfway down the page
 * - `{ target, align, offset }`: full control, offset in pixels
 */
export type Anchor =
  | string
  | number
  | { target: Target; align?: 'start' | 'center' | 'end'; offset?: number }

const SETTLED_PX = 0.1
// With frameloop="demand" the first delta after a pause covers the whole pause.
const MAX_DELTA = 0.05

export class ScrollState {
  /** Smoothed scroll offset in pixels. */
  y = 0
  /** The page's actual scroll offset in pixels. */
  targetY = 0
  /** Largest possible scroll offset. */
  max = 0
  viewport = 0
  /** True when the visitor asked for reduced motion and the reel honours it. */
  reduced = false
  /** Increases whenever layout changes, so cached offsets can be recomputed. */
  version = 0
  /** The mounted ReelCamera's shots, for the debug panel. */
  shots: readonly Shot[] = []
  /** Where the camera was last pointed, if its shots say. */
  lookAt: readonly number[] | null = null
  /** True while the debug panel, not the shots, controls the camera. */
  freeCamera = false
  private warned = new Set<string>()

  /** Smoothed page progress, 0 to 1. */
  get progress(): number {
    return this.max > 0 ? this.y / this.max : 0
  }

  read(): void {
    // iOS rubber-banding reports offsets outside the page.
    this.targetY = clamp(window.scrollY, 0, this.max)
  }

  measure(): void {
    this.viewport = window.innerHeight
    this.max = Math.max(0, document.documentElement.scrollHeight - this.viewport)
    this.version++
    this.read()
  }

  /** Moves `y` toward the page offset. Returns true while still moving. */
  step(delta: number, smooth: number): boolean {
    const gap = this.targetY - this.y
    if (this.reduced || smooth <= 0 || Math.abs(gap) < SETTLED_PX) {
      this.y = this.targetY
      return false
    }
    this.y += gap * (1 - Math.exp(-Math.min(delta, MAX_DELTA) / smooth))
    return true
  }

  /** Page offsets of an element's edges, or null if it isn't on the page. */
  bounds(target: Target): { top: number; height: number } | null {
    const element =
      typeof target === 'string' ? document.querySelector<HTMLElement>(target) : target.current
    if (!element) {
      const name = typeof target === 'string' ? `"${target}"` : 'a ref'
      if (!this.warned.has(name)) {
        this.warned.add(name)
        console.warn(`[camreel] No element found for ${name}. Its keys are skipped until it appears.`)
      }
      return null
    }
    const rect = element.getBoundingClientRect()
    return { top: rect.top + window.scrollY, height: rect.height }
  }

  /** Scroll offset at which an anchor is reached, or null if its element is missing. */
  resolve(anchor: Anchor): number | null {
    if (typeof anchor === 'number') return clamp(anchor, 0, 1) * this.max
    const { target, align = 'center', offset = 0 } =
      typeof anchor === 'string' ? { target: anchor } : anchor
    const bounds = this.bounds(target)
    if (!bounds) return null
    const factor = align === 'start' ? 0 : align === 'end' ? 1 : 0.5
    return clamp(bounds.top + (bounds.height - this.viewport) * factor + offset, 0, this.max)
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

import type { Shot } from './types.js'

/** An element: a CSS selector, the element itself, or a React ref to it. */
export type Target = string | HTMLElement | { readonly current: HTMLElement | null }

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
  /** The scrolling element, or null for the page itself. */
  container: HTMLElement | null = null
  /** Smoothed scroll offset in pixels. */
  y = 0
  /** The page's actual scroll offset in pixels. */
  targetY = 0
  /** Largest possible scroll offset. */
  max = 0
  viewport = 0
  /** True when the visitor asked for reduced motion and the reel honours it. */
  reduced = false
  /** True when the canvas is taller than it is wide. */
  portrait = false
  /** Increases whenever layout changes, so cached offsets can be recomputed. */
  version = 0
  /** The mounted ReelCamera's shots, for the debug panel. */
  shots: readonly Shot[] = []
  /** Replaces the camera's shots until the page reloads or the code changes them. */
  editShots: ((shots: readonly Shot[]) => void) | null = null
  /** Where the camera was last pointed, if its shots say. */
  lookAt: readonly number[] | null = null
  /** True while the debug panel, not the shots, controls the camera. */
  freeCamera = false
  private scrollHeight = 0
  /** Measured elements, kept until the next layout change. */
  private measured = new Map<Target, { top: number; height: number }>()
  private warned = new Set<string>()

  /** Smoothed page progress, 0 to 1. */
  get progress(): number {
    return this.max > 0 ? this.y / this.max : 0
  }

  private get offset(): number {
    return this.container ? this.container.scrollTop : window.scrollY
  }

  read(): void {
    // Content can grow without resizing anything we observe, for example
    // inside a body with a fixed height.
    const { scrollHeight } = this.container ?? document.documentElement
    if (scrollHeight !== this.scrollHeight) return this.measure()
    // iOS rubber-banding reports offsets outside the page.
    this.targetY = clamp(this.offset, 0, this.max)
  }

  /**
   * Finds and measures every section again. Happens by itself when the page's
   * size changes; call it if sections move or are replaced without that.
   * An arrow function, so it works as `const { measure } = useReel()`.
   */
  measure = (): void => {
    const element = this.container ?? document.documentElement
    this.scrollHeight = element.scrollHeight
    // On phones innerHeight changes as the address bar hides, but clientHeight
    // doesn't, so shots stay put. How far the page can scroll does change.
    this.viewport = element.clientHeight
    const visible = this.container ? this.viewport : window.innerHeight
    this.max = Math.max(0, this.scrollHeight - visible)
    this.version++
    this.measured.clear()
    this.targetY = clamp(this.offset, 0, this.max)
    this.onMeasure()
  }

  /** Set by Reel to request a frame. */
  onMeasure = () => {}

  /**
   * Scrolls the page to where a key with this `at` is reached. Scrolls smoothly,
   * except for visitors who prefer reduced motion. An arrow function, like `measure`.
   */
  scrollTo = (at: Anchor, behavior: ScrollBehavior = this.reduced ? 'auto' : 'smooth'): void => {
    const top = this.resolve(at)
    if (top !== null) this.scrollToOffset(top, behavior)
  }

  scrollToOffset(top: number, behavior?: ScrollBehavior): void {
    ;(this.container ?? window).scrollTo({ top, behavior })
  }

  /** Moves `y` toward the page offset. Returns true while still moving. */
  step(delta: number, smooth: number): boolean {
    // Smooth-scroll libraries move the page just before a frame, and the scroll
    // event for that only arrives with the next one.
    this.targetY = clamp(this.offset, 0, this.max)
    const gap = this.targetY - this.y
    if (this.reduced || smooth <= 0 || Math.abs(gap) < SETTLED_PX) {
      this.y = this.targetY
      return false
    }
    this.y += gap * (1 - Math.exp(-Math.min(delta, MAX_DELTA) / smooth))
    return true
  }

  /** Scroll offsets of an element's edges, or null if it isn't on the page. */
  bounds(target: Target): { top: number; height: number } | null {
    const known = this.measured.get(target)
    if (known) return known
    const element =
      typeof target === 'string' ? query(target)
      : 'current' in target ? target.current
      : target
    if (!element) {
      const name = typeof target === 'string' ? `"${target}"` : 'a ref'
      // A forgotten # is the usual slip.
      const hint = typeof target === 'string' && document.getElementById(target) ? ` Did you mean "#${target}"?` : ''
      this.warn(`No element found for ${name}.${hint} Its keys are skipped until it appears.`)
      return null
    }
    // Hidden, for example by a media query: it has no place on the page.
    // Older browsers can't tell. TypeScript thinks they all can.
    if ((element.checkVisibility as undefined | (() => boolean))?.call(element) === false) return null
    const bounds = this.locate(element)
    this.measured.set(target, bounds)
    return bounds
  }

  /** Once per message: layout is measured often. */
  private warn(message: string): void {
    if (this.warned.has(message)) return
    this.warned.add(message)
    console.warn(`[camreel] ${message}`)
  }

  private locate(element: HTMLElement): { top: number; height: number } {
    const { container } = this
    const { position } = getComputedStyle(element)
    if (position === 'sticky' || position === 'fixed') {
      const name = element.id ? `#${element.id}` : `<${element.localName}>`
      this.warn(`${name} is position: ${position}, so it has no steady place on the page. Point its keys at its parent instead.`)
    }
    // SVG elements have no layout offsets, only a place on screen.
    if (!('offsetTop' in element)) {
      const { top, height } = (element as Element).getBoundingClientRect()
      const origin = container ? container.getBoundingClientRect().top + container.clientTop : 0
      return { top: top - origin + this.offset, height }
    }
    const origin = container ? layoutTop(container) + container.clientTop : 0
    return { top: layoutTop(element) - origin, height: element.offsetHeight }
  }

  /** 0 as an element's top enters at the bottom, 1 as its bottom leaves at the top. */
  sectionProgress(target: Target): number {
    const bounds = this.bounds(target)
    if (!bounds) return 0
    return clamp((this.y + this.viewport - bounds.top) / (bounds.height + this.viewport), 0, 1)
  }

  /** Scroll offset at which an anchor is reached, or null if its element is missing. */
  resolve(anchor: Anchor): number | null {
    if (typeof anchor === 'number') {
      if (!(anchor >= 0 && anchor <= 1)) {
        this.warn(`at: ${anchor} is outside the page. Numbers run from 0 (top) to 1 (bottom). For pixels, use { target, align: 'start', offset }.`)
      }
      return clamp(anchor || 0, 0, 1) * this.max
    }
    const { target, align = 'center', offset = 0 } =
      typeof anchor === 'string' ? { target: anchor } : anchor
    const bounds = this.bounds(target)
    if (!bounds) return null
    const factor = align === 'start' ? 0 : align === 'end' ? 1 : 0.5
    return clamp(bounds.top + (bounds.height - this.viewport) * factor + offset, 0, this.max)
  }
}

/** The first match. Ids such as '#3d' are valid HTML but not valid CSS, so those are looked up by id. */
function query(selector: string): HTMLElement | null {
  try {
    return document.querySelector<HTMLElement>(selector)
  } catch {
    return selector.startsWith('#') ? document.getElementById(selector.slice(1)) : null
  }
}

/**
 * Distance from the top of the page's content, ignoring scrolling. Unlike
 * getBoundingClientRect it also ignores transforms, so a section that is still
 * sliding into place is measured where it will end up.
 */
function layoutTop(element: HTMLElement): number {
  let top = element.offsetTop
  let parent = element.offsetParent as HTMLElement | null
  while (parent && parent !== document.body) {
    top += parent.offsetTop + parent.clientTop
    parent = parent.offsetParent as HTMLElement | null
  }
  // Offsets inside an unpositioned body already count from the top of the page,
  // and body.offsetTop is always 0, even when it has a margin.
  // Browsers disagree on whether a border on the body counts, so with one the
  // result can be off by its width.
  if (parent && getComputedStyle(parent).position !== 'static') {
    top += parent.getBoundingClientRect().top + window.scrollY
  }
  return top
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

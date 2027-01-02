/** How a key travels to the next one. */
export type Curve =
  /** Flows through keys without stopping, and never overshoots a key's value. */
  | 'smooth'
  /** Constant speed. */
  | 'linear'
  /** Eases to a stop at both ends of the segment. */
  | 'settle'
  /** Holds, then jumps at the next key. */
  | 'cut'
  /** Your own easing: takes the progress to the next key, 0 to 1, and returns how far along to be. */
  | ((t: number) => number)

export interface TrackKey {
  y: number
  value: readonly number[]
  curve?: Curve
  /** Scroll distance, centred on `y`, over which the value stays put. */
  hold?: number
}

/** Writes the value at scroll offset `y` into `out`. With `snap`, uses the nearest key. */
export type Sampler = (y: number, out: number[], snap?: boolean) => void

/**
 * Compiles keys into a sampler. 'smooth' is a monotone cubic (Fritsch-Carlson),
 * so a camera can't swing past the position it was given.
 */
export function compileTrack(input: readonly TrackKey[]): Sampler | null {
  const points: TrackKey[] = []
  for (const key of [...input].sort((a, b) => a.y - b.y)) {
    // Two anchors can clamp to the same offset; the later key wins.
    if (points.length && points[points.length - 1]!.y === key.y) points.pop()
    points.push(key)
  }
  if (!points.length) return null
  const keys = expandHolds(points)

  const tangents = keys.map((key, i) => key.value.map((_, c) => tangent(keys, i, c)))
  const copy = (key: TrackKey, out: number[]) => {
    for (let c = 0; c < key.value.length; c++) out[c] = key.value[c]!
  }

  return (y, out, snap = false) => {
    let i = 0
    while (i < keys.length - 1 && y >= keys[i + 1]!.y) i++
    const a = keys[i]!
    const b = keys[i + 1]
    if (!b || y <= a.y) return copy(a, out)

    const span = b.y - a.y
    const t = (y - a.y) / span
    if (snap) return copy(t < 0.5 ? a : b, out)
    const curve = a.curve ?? 'smooth'
    if (curve === 'cut') return copy(a, out)

    const t2 = t * t
    const t3 = t2 * t
    const eased = typeof curve === 'function' ? curve(t) : curve === 'linear' ? t : 3 * t2 - 2 * t3
    for (let c = 0; c < a.value.length; c++) {
      const from = a.value[c]!
      const to = b.value[c]!
      out[c] = from + (to - from) * eased
      if (curve === 'smooth') {
        out[c]! += span * ((t3 - 2 * t2 + t) * tangents[i]![c]! + (t3 - t2) * tangents[i + 1]![c]!)
      }
    }
  }
}

/** Turns each held key into two equal keys, which every curve keeps flat between. */
function expandHolds(points: TrackKey[]): TrackKey[] {
  return points.flatMap((key, i) => {
    if (!key.hold || key.hold < 0) return [key]
    // Leave at least a fifth of each gap for the move itself.
    const before = i > 0 ? (key.y - points[i - 1]!.y) * 0.4 : Infinity
    const after = i < points.length - 1 ? (points[i + 1]!.y - key.y) * 0.4 : Infinity
    return [
      { ...key, y: key.y - Math.min(key.hold / 2, before) },
      { ...key, y: key.y + Math.min(key.hold / 2, after) },
    ]
  })
}

function tangent(keys: TrackKey[], i: number, c: number): number {
  const prev = keys[i - 1]
  const key = keys[i]!
  const next = keys[i + 1]
  if (!prev || !next) return 0
  const h0 = key.y - prev.y
  const h1 = next.y - key.y
  const s0 = (key.value[c]! - prev.value[c]!) / h0
  const s1 = (next.value[c]! - key.value[c]!) / h1
  if (s0 * s1 <= 0) return 0
  const w0 = 2 * h1 + h0
  const w1 = h1 + 2 * h0
  return (w0 + w1) / (w0 / s0 + w1 / s1)
}

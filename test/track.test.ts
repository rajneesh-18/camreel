import { expect, test } from 'vitest'
import { compileTrack, type Curve } from '../src/track.js'

const at = (keys: [number, number, Curve?][], y: number, snap = false) => {
  const out: number[] = []
  compileTrack(keys.map(([y, v, curve]) => ({ y, value: [v], curve })))!(y, out, snap)
  return out[0]!
}

test('no keys compiles to null', () => expect(compileTrack([])).toBeNull())

test('hits every key and clamps outside the range', () => {
  const keys: [number, number][] = [[0, 1], [100, 5], [250, -2]]
  for (const [y, v] of keys) expect(at(keys, y)).toBeCloseTo(v)
  expect(at(keys, -50)).toBe(1)
  expect(at(keys, 999)).toBe(-2)
})

test('smooth never overshoots uneven keys', () => {
  const keys: [number, number][] = [[0, 0], [10, 0], [20, 10], [200, 10.5], [210, 0]]
  for (let y = 0; y <= 210; y += 0.5) {
    expect(at(keys, y)).toBeGreaterThanOrEqual(-1e-9)
    expect(at(keys, y)).toBeLessThanOrEqual(10.5 + 1e-9)
  }
})

test('smooth keeps its velocity through a key; settle stops', () => {
  const speed = (curve: Curve) => {
    const keys: [number, number, Curve][] = [[0, 0, curve], [100, 10, curve], [200, 20, curve]]
    return [at(keys, 100) - at(keys, 99.9), at(keys, 100.1) - at(keys, 100)]
  }
  const [before, after] = speed('smooth')
  expect(before).toBeGreaterThan(0.005)
  expect(after).toBeCloseTo(before!, 4)
  expect(speed('settle')[0]).toBeLessThan(0.0001)
})

test('linear, cut and snap', () => {
  expect(at([[0, 0, 'linear'], [100, 10]], 25)).toBeCloseTo(2.5)
  expect(at([[0, 0, 'cut'], [100, 10]], 99)).toBe(0)
  expect(at([[0, 0], [100, 10]], 49, true)).toBe(0)
  expect(at([[0, 0], [100, 10]], 51, true)).toBe(10)
})

test('sorts keys, and the later of two keys at one offset wins', () => {
  expect(at([[100, 10, 'linear'], [0, 0, 'linear']], 50)).toBeCloseTo(5)
  expect(at([[0, 1], [0, 2]], 0)).toBe(2)
})

test('hold keeps the value still around its key, and never swallows the move', () => {
  const held = (hold: number) => {
    const sample = compileTrack([{ y: 0, value: [0] }, { y: 1000, value: [5], hold }, { y: 2000, value: [9] }])!
    return (y: number) => { const out: number[] = []; sample(y, out); return out[0]! }
  }
  const value = held(400)
  expect([800, 900, 1000, 1200].map(value)).toEqual([5, 5, 5, 5])
  expect(value(799)).toBeLessThan(5)
  expect(value(1201)).toBeGreaterThan(5)
  const huge = held(99999)
  expect(huge(0)).toBe(0)
  expect(huge(500)).toBeGreaterThan(0)
  expect(huge(500)).toBeLessThan(5)
  expect(huge(2000)).toBe(9)
})

test('random tracks hit their keys, stay in range and never jump', () => {
  // Small seeded generator, so a failure can be reproduced.
  let seed = 7
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  for (let run = 0; run < 2000; run++) {
    let y = 0
    const keys = Array.from({ length: 2 + Math.floor(random() * 6) }, () => ({
      y: (y += 5 + random() * 1000),
      value: [random() * 20 - 10],
      curve: (['smooth', 'linear', 'settle'] as const)[Math.floor(random() * 3)]!,
      hold: random() < 0.5 ? random() * 800 : 0,
    }))
    const sample = compileTrack(keys)!
    const out = [0]
    const read = (y: number) => { sample(y, out); return out[0]! }
    for (const [i, key] of keys.entries()) {
      expect(read(key.y)).toBeCloseTo(key.value[0]!, 6)
      const next = keys[i + 1]
      if (!next) break
      const low = Math.min(key.value[0]!, next.value[0]!) - 1e-9
      const high = Math.max(key.value[0]!, next.value[0]!) + 1e-9
      const step = (next.y - key.y) / 200
      let last = read(key.y)
      for (let s = 1; s <= 200; s++) {
        const value = read(key.y + step * s)
        if (!(value >= low && value <= high)) throw new Error(`run ${run}: ${value} outside ${low}..${high}`)
        // A fifth of the gap is always left for the move, so 200 steps are at least 40 within it.
        if (Math.abs(value - last) > (high - low) * 0.13 + 1e-6) throw new Error(`run ${run}: jumped by ${value - last}`)
        last = value
      }
    }
  }
})

test('a function is used as the easing, and may overshoot', () => {
  const back = (t: number) => t * t * (2.7 * t - 1.7)
  const keys: [number, number, Curve?][] = [[0, 10, back], [100, 20, 'linear'], [200, 30]]
  expect(at(keys, 50)).toBeCloseTo(10 + 10 * back(0.5))
  expect(at(keys, 30)).toBeLessThan(10)
  expect(at(keys, 100)).toBe(20)
  expect(at(keys, 150)).toBeCloseTo(25)
  expect(at(keys, 30, true)).toBe(10) // reduced motion still cuts
})

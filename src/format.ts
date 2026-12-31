import type { Shot } from './reel.js'
import type { Anchor } from './scroll.js'

export function anchorLabel(at: Anchor): string {
  if (typeof at === 'number') return `${Math.round(at * 100)}%`
  if (typeof at === 'string') return at
  const target = typeof at.target === 'string' ? at.target : 'ref'
  return at.align && at.align !== 'center' ? `${target} (${at.align})` : target
}

/** Source code for `shot` with a new camera position and look-at point. */
export function shotSource(
  shot: Shot,
  position: readonly number[],
  lookAt: readonly number[],
): string {
  const lines = [
    `at: ${anchorSource(shot.at)}`,
    `position: ${vector(position)}`,
    `lookAt: ${vector(lookAt)}`,
  ]
  if (shot.fov !== undefined) lines.push(`fov: ${shot.fov}`)
  if (shot.zoom !== undefined) lines.push(`zoom: ${shot.zoom}`)
  if (shot.curve) lines.push(`curve: ${quote(shot.curve)}`)
  return `{\n${lines.map((line) => `  ${line},\n`).join('')}}`
}

function anchorSource(at: Anchor): string {
  if (typeof at === 'number') return String(at)
  if (typeof at === 'string') return quote(at)
  const parts = [`target: ${typeof at.target === 'string' ? quote(at.target) : 'ref /* your ref */'}`]
  if (at.align) parts.push(`align: ${quote(at.align)}`)
  if (at.offset) parts.push(`offset: ${at.offset}`)
  return `{ ${parts.join(', ')} }`
}

function quote(text: string): string {
  return `'${text.replace(/[\\']/g, '\\$&')}'`
}

function vector(values: readonly number[]): string {
  // Adding 0 turns -0 into 0.
  return `[${values.map((value) => Number(value.toFixed(2)) + 0).join(', ')}]`
}

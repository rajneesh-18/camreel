import type { Shot } from './types.js'
import type { Anchor } from './scroll.js'

export function anchorLabel(at: Anchor): string {
  if (typeof at === 'number') return `${Math.round(at * 100)}%`
  if (typeof at === 'string') return at
  const target = typeof at.target === 'string' ? at.target : 'current' in at.target ? 'ref' : 'element'
  return at.align && at.align !== 'center' ? `${target} (${at.align})` : target
}

/**
 * Source code for `shot` with a new camera position and look-at point. On a
 * portrait canvas they go into the shot's portrait overrides.
 */
export function shotSource(
  shot: Shot,
  position: readonly number[],
  lookAt: readonly number[],
  portrait = false,
): string {
  const moved = { position, lookAt }
  const base = settings(portrait ? shot : { ...shot, ...moved } as Shot)
  const overrides = portrait ? { ...shot.portrait, ...moved } as Shot : shot.portrait
  const lines = [`at: ${anchorSource(shot.at)}`, ...base]
  if (overrides) lines.push(`portrait: { ${settings(overrides).join(', ')} }`)
  return `{\n${lines.map((line) => `  ${line},\n`).join('')}}`
}

function settings(shot: Omit<Shot, 'at'>): string[] {
  const lines: string[] = []
  if (shot.position) lines.push(`position: ${vector(shot.position)}`)
  if (shot.lookAt) lines.push(`lookAt: ${vector(shot.lookAt)}`)
  if (shot.fov !== undefined) lines.push(`fov: ${shot.fov}`)
  if (shot.shift) lines.push(`shift: ${vector(shot.shift)}`)
  if (shot.zoom !== undefined) lines.push(`zoom: ${shot.zoom}`)
  if (shot.hold !== undefined) lines.push(`hold: ${shot.hold}`)
  if (shot.curve) lines.push(`curve: ${quote(shot.curve)}`)
  return lines
}

function anchorSource(at: Anchor): string {
  if (typeof at === 'number') return String(at)
  if (typeof at === 'string') return quote(at)
  const parts = [`target: ${typeof at.target === 'string' ? quote(at.target) : 'current' in at.target ? 'ref /* your ref */' : 'element /* your element */'}`]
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

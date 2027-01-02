import type { Shot, Vec3 } from './types.js'
import type { Anchor } from './scroll.js'

export function anchorLabel(at: Anchor): string {
  if (typeof at === 'number') return `${Math.round(at * 100)}%`
  if (typeof at === 'string') return at
  const target = typeof at.target === 'string' ? at.target : 'current' in at.target ? 'ref' : 'element'
  return at.align && at.align !== 'center' ? `${target} (${at.align})` : target
}

/**
 * `shot` with new settings, rounded so the source stays readable. On a portrait
 * canvas they go into the shot's portrait overrides.
 */
export function editShot(
  shot: Shot,
  change: { position: Vec3; lookAt: Vec3; fov?: number; shift?: readonly [number, number] },
  portrait: boolean,
): Shot {
  const moved = {
    position: round(change.position),
    lookAt: round(change.lookAt),
    ...(change.fov !== undefined && { fov: change.fov }),
    ...(change.shift && { shift: round(change.shift) }),
  }
  return portrait ? { ...shot, portrait: { ...shot.portrait, ...moved } } : { ...shot, ...moved }
}

/** Source code for a shot. */
export function shotSource(shot: Shot): string {
  const lines = [`at: ${anchorSource(shot.at)}`, ...settings(shot)]
  if (shot.portrait) lines.push(`portrait: { ${settings(shot.portrait).join(', ')} }`)
  return `{\n${lines.map((line) => `  ${line},\n`).join('')}}`
}

/** Source code for a whole list of shots. */
export function shotsSource(shots: readonly Shot[]): string {
  return `[\n${shots.map((shot) => `${shotSource(shot).replace(/^/gm, '  ')},\n`).join('')}]`
}

function settings(shot: Omit<Shot, 'at'>): string[] {
  const lines: string[] = []
  if (shot.position) lines.push(`position: ${vector(shot.position)}`)
  if (shot.lookAt) lines.push(`lookAt: ${vector(shot.lookAt)}`)
  if (shot.fov !== undefined) lines.push(`fov: ${shot.fov}`)
  if (shot.shift) lines.push(`shift: ${vector(shot.shift)}`)
  if (shot.zoom !== undefined) lines.push(`zoom: ${shot.zoom}`)
  if (shot.roll !== undefined) lines.push(`roll: ${shot.roll}`)
  if (shot.hold !== undefined) lines.push(`hold: ${shot.hold}`)
  if (shot.curve) lines.push(`curve: ${typeof shot.curve === 'function' ? shot.curve.name || shot.curve : quote(shot.curve)}`)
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
  return `[${round(values).join(', ')}]`
}

function round<T extends readonly number[]>(values: T): T {
  // Adding 0 turns -0 into 0.
  return values.map((value) => Number(value.toFixed(2)) + 0) as readonly number[] as T
}

import type { Shot, Vec3 } from './types.js'

export type OrbitShot = Shot & { orbit?: Vec3 }

/**
 * Rewrites positions as [radius, polar, azimuth] around each shot's look-at
 * point. Azimuths are unwrapped in list order so every move takes the short way.
 */
export function toOrbit(shots: readonly Shot[]): OrbitShot[] {
  let lookAt: Vec3 = [0, 0, 0]
  let azimuth = 0
  return shots.map(({ position, ...shot }) => {
    if (shot.lookAt) lookAt = shot.lookAt
    if (!position) return shot
    const x = position[0] - lookAt[0]
    const y = position[1] - lookAt[1]
    const z = position[2] - lookAt[2]
    const radius = Math.hypot(x, y, z)
    const polar = radius ? Math.acos(y / radius) : 0
    // Straight above or below, every azimuth is the same place: keep the last.
    if (Math.hypot(x, z) > 1e-6) {
      const turn = Math.PI * 2
      const angle = Math.atan2(x, z)
      azimuth = angle + Math.round((azimuth - angle) / turn) * turn
    }
    return { ...shot, lookAt, orbit: [radius, polar, azimuth] }
  })
}

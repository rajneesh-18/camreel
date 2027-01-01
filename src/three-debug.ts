import { createPanel } from './panel.js'
import { internalsOf, type Reel, type Remove } from './plain.js'

/**
 * Development panel: lists the camera's shots, and lets you drag the camera
 * and copy the result as a shot. Call it after `reel.camera`. Returns a function
 * that removes it.
 */
export function debugReel(reel: Reel): Remove {
  const { scroll, camera, onUpdate, onDispose } = internalsOf(reel)
  if (!camera) throw new Error('[camreel] Call reel.camera before debugReel.')
  const panel = createPanel(scroll, camera, reel.invalidate)
  onUpdate.add(panel.update)
  const remove = () => {
    if (!onUpdate.delete(panel.update)) return
    onDispose.delete(remove)
    panel.dispose()
  }
  onDispose.add(remove)
  reel.invalidate()
  return remove
}

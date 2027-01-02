import { Vector3, type OrthographicCamera, type PerspectiveCamera } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { anchorLabel, editShot, shotSource, shotsSource } from './format.js'
import type { ScrollState } from './scroll.js'
import type { Shot } from './types.js'

export interface Panel {
  update(): void
  dispose(): void
}

const css = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .drag { position: fixed; inset: 0; z-index: 2147483646; cursor: grab; touch-action: none; }
  .drag:active { cursor: grabbing; }
  .panel { position: fixed; right: 12px; bottom: 12px; z-index: 2147483647; width: 280px; max-width: calc(100vw - 24px);
    max-height: calc(100vh - 24px); overflow: auto; padding: 12px; border: 1px solid #454b48; border-radius: 6px;
    background: #191d1b; color: #eef0ea; font: 13px/1.4 system-ui, sans-serif; }
  .title { display: flex; justify-content: space-between; margin-bottom: 8px; color: #a9b0ab; font-variant-numeric: tabular-nums; }
  .panel.left { right: auto; left: 12px; }
  .panel.folded { width: auto; }
  .panel.folded .title { margin: 0; gap: 12px; }
  .title button { padding: 0 4px; border: 0; background: none; color: #a9b0ab; }
  .title button:hover { color: #eef0ea; }
  ol { margin: 0 0 10px; padding: 0; list-style: none; }
  button { font: inherit; color: inherit; cursor: pointer; border-radius: 4px; }
  button:focus-visible { outline: 2px solid #f0a040; outline-offset: 1px; }
  li button { display: flex; justify-content: space-between; gap: 8px; width: 100%; padding: 5px 8px; border: 0; background: none; text-align: left; }
  li button:hover { background: #262c29; }
  li button[aria-current=true] { background: #f0a040; color: #191d1b; }
  li button:disabled { color: #ff9d8a; cursor: default; }
  .actions { display: flex; flex-wrap: wrap; gap: 6px; }
  .actions button { flex: 1 auto; padding: 6px; white-space: nowrap; border: 1px solid #59615d; background: #262c29; }
  .actions button:hover { background: #353c38; }
  .lens { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
  .lens span { width: 5ch; }
  .lens input { flex: 1; min-width: 0; accent-color: #f0a040; }
  .lens output { width: 4ch; text-align: right; font-variant-numeric: tabular-nums; }
  pre { margin: 10px 0 0; padding: 8px; border-radius: 4px; background: #0e100f; font: 12px/1.5 ui-monospace, monospace;
    white-space: pre-wrap; overflow-wrap: anywhere; user-select: all; }
  [hidden] { display: none !important; }
`

export function createPanel(
  scroll: ScrollState,
  camera: PerspectiveCamera | OrthographicCamera,
  invalidate: () => void,
): Panel {
  const host = document.createElement('div')
  host.dataset.camreelDebug = ''
  const root = host.attachShadow({ mode: 'open' })
  // Static markup only. Anything from the page is set through textContent.
  root.innerHTML = `<style>${css}</style>
    <div class="drag" hidden></div>
    <section class="panel" aria-label="camreel debug">
      <div class="title"><span>camreel <span class="progress"></span></span><span><button class="side" type="button">Switch side</button><button class="fold" type="button" aria-expanded="true">Hide</button></span></div>
      <div class="body">
      <ol></ol>
      <div class="actions idle">
        <button class="move" type="button">Move camera</button>
        <button class="copy" type="button">Copy shot</button>
        <button class="copy-all" type="button">Copy all</button>
        <button class="reset" type="button" hidden>Reset</button>
      </div>
      <div class="free" hidden>
        <label class="lens"><span>Lens</span> <input type="range" min="10" max="100" step="1" /><output></output></label>
        <label class="lens"><span>Right</span> <input class="right" type="range" min="-0.5" max="0.5" step="0.01" /><output></output></label>
        <label class="lens"><span>Up</span> <input class="up" type="range" min="-0.5" max="0.5" step="0.01" /><output></output></label>
        <div class="actions"><button class="keep" type="button">Keep</button><button class="cancel" type="button">Cancel</button></div>
      </div>
      <pre hidden></pre>
      </div>
    </section>`
  document.body.append(host)

  const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const drag = find('.drag')
  const list = find('ol')
  const progress = find('.progress')
  const move = find<HTMLButtonElement>('.move')
  const copy = find<HTMLButtonElement>('.copy')
  const keep = find<HTMLButtonElement>('.keep')
  const copyAll = find<HTMLButtonElement>('.copy-all')
  const reset = find<HTMLButtonElement>('.reset')
  const idle = find('.idle')
  const free = find('.free')
  const lens = find<HTMLInputElement>('.lens input')
  const lensValue = find<HTMLOutputElement>('.lens output')
  const perspective = 'fov' in camera ? camera : null
  find('.lens').hidden = !perspective
  const right = find<HTMLInputElement>('.right')
  const up = find<HTMLInputElement>('.up')
  const source = find('pre')

  let shots: readonly Shot[] | null = null
  let version = -1
  let rows: { shot: Shot; y: number | null; button: HTMLButtonElement; hidden: boolean }[] = []
  let active: (typeof rows)[number] | null = null
  let controls: OrbitControls | null = null
  let saved: { zoom: number; fov: number; shift: [number, number] | null; quaternion: typeof camera.quaternion } | null = null
  // Places in the list that were changed here and aren't in the code yet.
  let edited = new Set<number>()
  let editedShots: readonly Shot[] | null = null
  // The list as the code has it.
  let original: readonly Shot[] = []
  const timers = new Set<ReturnType<typeof setTimeout>>()

  function buildRows() {
    shots = scroll.shots
    if (shots !== editedShots) {
      edited = new Set()
      original = shots
    }
    reset.hidden = !edited.size
    version = scroll.version
    rows = shots.map((shot, i) => {
      const y = scroll.resolve(shot.at)
      const button = document.createElement('button')
      button.type = 'button'
      const name = document.createElement('span')
      name.textContent = anchorLabel(shot.at)
      const place = document.createElement('span')
      place.textContent = y === null ? 'not found' : `${edited.has(i) ? 'edited, ' : ''}${Math.round(y)}px`
      button.append(name, place)
      button.disabled = y === null
      button.onclick = () => {
        setFree(false)
        if (y !== null) scroll.scrollToOffset(y)
      }
      return { shot, y, button, hidden: false }
    })
    // Sections near the top or bottom of the page can be reached at the same
    // scroll offset. Only the later shot is ever seen.
    rows.forEach((row, i) => {
      const winner = rows.findLast((other, j) => j > i && row.y !== null && other.y === row.y)
      if (winner) {
        row.button.lastElementChild!.textContent = `hidden by ${anchorLabel(winner.shot.at)}`
        row.hidden = true
      }
    })
    list.replaceChildren(...rows.map(({ button }) => {
      const item = document.createElement('li')
      item.append(button)
      return item
    }))
  }

  function target(): Vector3 {
    if (controls) return controls.target
    if (scroll.lookAt) return new Vector3().fromArray(scroll.lookAt)
    // The shots set no look-at point, so pick one ahead, about as far as the origin.
    const distance = camera.position.length() || 5
    return camera.getWorldDirection(new Vector3()).multiplyScalar(distance).add(camera.position)
  }

  function currentShift(): [number, number] | null {
    const { view } = camera
    return view?.enabled ? [-view.offsetX / view.fullWidth, view.offsetY / view.fullHeight] : null
  }

  function showShift() {
    for (const [i, input] of [right, up].entries()) {
      const value = (currentShift()?.[i] ?? 0) + 0 // no -0
      input.value = String(value)
      ;(input.nextElementSibling as HTMLOutputElement).value = `${Math.round(value * 100)}%`
    }
  }

  /** The nearest shot, with the camera's position if it's being moved. */
  function currentShot(): Shot {
    const { shot } = active!
    if (!controls) return shot
    const fov = perspective && perspective.fov !== saved!.fov ? Math.round(perspective.fov) : undefined
    const shift = currentShift()
    return editShot(shot, {
      position: camera.position.toArray(),
      lookAt: target().toArray(),
      fov,
      shift: shift && String(shift) !== String(saved!.shift) ? shift : undefined,
    }, scroll.portrait)
  }

  function setFree(on: boolean) {
    if (on === !!controls) return
    if (on) {
      saved = { zoom: camera.zoom, fov: perspective?.fov ?? 0, shift: currentShift(), quaternion: camera.quaternion.clone() }
      const start = target()
      scroll.freeCamera = true
      drag.hidden = false
      controls = new OrbitControls(camera, drag)
      controls.target.copy(start)
      controls.addEventListener('change', invalidate)
      controls.update()
      lens.value = lensValue.value = String(Math.round(saved.fov))
      showShift()
    } else {
      controls!.dispose()
      controls = null
      drag.hidden = true
      scroll.freeCamera = false
      // Shots rewrite whatever they set; restore the rest.
      camera.quaternion.copy(saved!.quaternion)
      camera.zoom = saved!.zoom
      if (perspective) perspective.fov = saved!.fov
      if (!saved!.shift) camera.clearViewOffset()
      camera.updateProjectionMatrix()
    }
    // Hiding the focused button would drop focus to the page.
    const focused = root.activeElement !== null
    idle.hidden = on
    free.hidden = source.hidden = !on
    if (focused) (on ? keep : move).focus()
    invalidate()
  }

  function keepShot() {
    if (!active || !scroll.editShots) return
    const index = rows.indexOf(active)
    const shot = currentShot()
    setFree(false)
    edited.add(index)
    // If no shot sets a lens or a shift, the first one that does would change them all.
    const isNew = (name: 'fov' | 'shift') =>
      (shot[name] ?? shot.portrait?.[name]) !== undefined &&
      scroll.shots.every((old) => old[name] === undefined && old.portrait?.[name] === undefined)
    const others: Partial<Shot> = {
      ...(isNew('fov') && { fov: saved!.fov }),
      ...(isNew('shift') && { shift: [0, 0] }),
    }
    editedShots = scroll.shots.map((old, i) => (i === index ? shot : { ...old, ...others }))
    scroll.editShots(editedShots)
    // Show the shot as it will be seen, not from wherever the page was.
    scroll.scrollToOffset(rows[index]!.y!)
  }

  async function copyText(button: HTMLButtonElement, text: string) {
    const name = button.textContent
    let label = 'Copied'
    try {
      await navigator.clipboard.writeText(text)
      source.hidden = true
    } catch {
      // Clipboard access needs HTTPS or localhost.
      label = 'Copy below'
      source.textContent = text
      source.hidden = false
    }
    button.textContent = label
    button.disabled = true
    const timer = setTimeout(() => {
      timers.delete(timer)
      button.textContent = name
      button.disabled = false
    }, 1500)
    timers.add(timer)
  }

  move.onclick = () => setFree(true)
  reset.onclick = () => {
    scroll.editShots?.(original)
    move.focus() // the button is about to hide
  }
  keep.onclick = keepShot
  find('.side').onclick = () => find('.panel').classList.toggle('left')
  const fold = find<HTMLButtonElement>('.fold')
  fold.onclick = () => {
    const folded = find('.panel').classList.toggle('folded')
    find('.body').hidden = folded
    fold.textContent = folded ? 'Show' : 'Hide'
    fold.setAttribute('aria-expanded', String(!folded))
  }
  find('.cancel').onclick = () => setFree(false)
  copy.onclick = () => { if (active) void copyText(copy, shotSource(currentShot())) }
  copyAll.onclick = () => void copyText(copyAll, shotsSource(scroll.shots))
  lens.oninput = () => {
    lensValue.value = lens.value
    perspective!.fov = Number(lens.value)
    perspective!.updateProjectionMatrix()
    invalidate()
  }
  right.oninput = up.oninput = () => {
    // Only proportions matter, apart from the aspect ratio, which this also sets.
    const width = perspective?.aspect ?? 1
    camera.setViewOffset(width, 1, -Number(right.value) * width, Number(up.value), width, 1)
    showShift()
    invalidate()
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') setFree(false)
  }
  window.addEventListener('keydown', onKey)

  return {
    update() {
      if (shots !== scroll.shots || version !== scroll.version) buildRows()
      active = null
      for (const row of rows) {
        if (row.y === null || row.hidden) continue
        if (!active || Math.abs(row.y - scroll.y) < Math.abs(active.y! - scroll.y)) active = row
      }
      for (const row of rows) row.button.setAttribute('aria-current', String(row === active))
      progress.textContent = `${Math.round(scroll.progress * 100)}%`
      move.disabled = !active
      if (controls && active) source.textContent = shotSource(currentShot())
    },
    dispose() {
      setFree(false)
      for (const timer of timers) clearTimeout(timer)
      window.removeEventListener('keydown', onKey)
      host.remove()
    },
  }
}

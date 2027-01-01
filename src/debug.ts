'use client'
import { useFrame, useThree } from '@react-three/fiber'
import { useLayoutEffect, useRef } from 'react'
import { Vector3, type OrthographicCamera, type PerspectiveCamera } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { anchorLabel, shotSource } from './format.js'
import { useScrollState, type Shot } from './reel.js'
import type { ScrollState } from './scroll.js'

/**
 * Development panel: lists the camera's shots, and lets you drag the camera
 * and copy the result as a shot. Place it inside `<Reel>`.
 */
export function ReelDebug(): null {
  const scroll = useScrollState()
  const camera = useThree((state) => state.camera) as PerspectiveCamera | OrthographicCamera
  const invalidate = useThree((state) => state.invalidate)
  const panel = useRef<Panel>(null)

  useLayoutEffect(() => {
    const created = createPanel(scroll, camera, invalidate)
    panel.current = created
    invalidate()
    return () => {
      created.dispose()
      panel.current = null
    }
  }, [scroll, camera, invalidate])

  useFrame(() => panel.current?.update())
  return null
}

interface Panel {
  update(): void
  dispose(): void
}

const css = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .drag { position: fixed; inset: 0; z-index: 2147483646; cursor: grab; touch-action: none; }
  .drag:active { cursor: grabbing; }
  .panel { position: fixed; right: 12px; bottom: 12px; z-index: 2147483647; width: 264px; max-width: calc(100vw - 24px);
    max-height: calc(100vh - 24px); overflow: auto; padding: 12px; border: 1px solid #454b48; border-radius: 6px;
    background: #191d1b; color: #eef0ea; font: 13px/1.4 system-ui, sans-serif; }
  .title { display: flex; justify-content: space-between; margin-bottom: 8px; color: #a9b0ab; font-variant-numeric: tabular-nums; }
  ol { margin: 0 0 10px; padding: 0; list-style: none; }
  button { font: inherit; color: inherit; cursor: pointer; border-radius: 4px; }
  button:focus-visible { outline: 2px solid #f0a040; outline-offset: 1px; }
  li button { display: flex; justify-content: space-between; gap: 8px; width: 100%; padding: 5px 8px; border: 0; background: none; text-align: left; }
  li button:hover { background: #262c29; }
  li button[aria-current=true] { background: #f0a040; color: #191d1b; }
  li button:disabled { color: #ff9d8a; cursor: default; }
  .actions { display: flex; gap: 6px; }
  .actions button { flex: 1; padding: 6px 8px; border: 1px solid #59615d; background: #262c29; }
  .actions button:hover { background: #353c38; }
  pre { margin: 10px 0 0; padding: 8px; border-radius: 4px; background: #0e100f; font: 12px/1.5 ui-monospace, monospace;
    white-space: pre-wrap; overflow-wrap: anywhere; user-select: all; }
  [hidden] { display: none !important; }
`

function createPanel(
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
      <div class="title"><span>camreel</span><span class="progress"></span></div>
      <ol></ol>
      <div class="actions"><button class="move" type="button" aria-pressed="false">Move camera</button><button class="copy" type="button">Copy shot</button></div>
      <pre hidden></pre>
    </section>`
  document.body.append(host)

  const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const drag = find('.drag')
  const list = find('ol')
  const progress = find('.progress')
  const move = find<HTMLButtonElement>('.move')
  const copy = find<HTMLButtonElement>('.copy')
  const source = find('pre')

  let shots: readonly Shot[] | null = null
  let version = -1
  let rows: { shot: Shot; y: number | null; button: HTMLButtonElement; hidden: boolean }[] = []
  let active: (typeof rows)[number] | null = null
  let controls: OrbitControls | null = null
  let saved: { zoom: number; quaternion: typeof camera.quaternion } | null = null
  let copyTimer: ReturnType<typeof setTimeout> | undefined

  function buildRows() {
    shots = scroll.shots
    version = scroll.version
    rows = shots.map((shot) => {
      const y = scroll.resolve(shot.at)
      const button = document.createElement('button')
      button.type = 'button'
      const name = document.createElement('span')
      name.textContent = anchorLabel(shot.at)
      const place = document.createElement('span')
      place.textContent = y === null ? 'not found' : `${Math.round(y)}px`
      button.append(name, place)
      button.disabled = y === null
      button.onclick = () => {
        setFree(false)
        if (y !== null) scroll.scrollTo(y)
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

  function currentSource(): string {
    return active ? shotSource(active.shot, camera.position.toArray(), target().toArray(), scroll.portrait) : ''
  }

  function setFree(free: boolean) {
    if (free === !!controls) return
    if (free) {
      saved = { zoom: camera.zoom, quaternion: camera.quaternion.clone() }
      const start = target()
      scroll.freeCamera = true
      drag.hidden = false
      controls = new OrbitControls(camera, drag)
      controls.target.copy(start)
      controls.addEventListener('change', invalidate)
      controls.update()
    } else {
      controls!.dispose()
      controls = null
      drag.hidden = true
      scroll.freeCamera = false
      // Shots rewrite whatever they set; restore the rest.
      camera.quaternion.copy(saved!.quaternion)
      camera.zoom = saved!.zoom
      camera.updateProjectionMatrix()
    }
    move.textContent = free ? 'Back to scroll' : 'Move camera'
    move.setAttribute('aria-pressed', String(free))
    source.hidden = !free
    invalidate()
  }

  move.onclick = () => setFree(!controls)
  copy.onclick = async () => {
    const text = currentSource()
    source.textContent = text
    let label = 'Copied'
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // Clipboard access needs HTTPS or localhost.
      label = 'Copy it below'
      source.hidden = false
    }
    copy.textContent = label
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => { copy.textContent = 'Copy shot' }, 1500)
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
      copy.disabled = !active
      if (controls) source.textContent = currentSource()
    },
    dispose() {
      setFree(false)
      clearTimeout(copyTimer)
      window.removeEventListener('keydown', onKey)
      host.remove()
    },
  }
}

# camreel

Scroll-driven camera moves for [Three.js](https://threejs.org) and [React Three Fiber](https://r3f.docs.pmnd.rs), keyed to the real HTML sections of your page.

[![A lighthouse from dawn to night, then a radio seen from every side, both moved by scrolling](https://raw.githubusercontent.com/rajneesh-18/camreel/main/docs/preview.webp)](https://rajneesh-18.github.io/camreel/lighthouse/)

- **Shots belong to sections.** `at: '#features'` means "be here when `#features` is centred on screen". Edit the copy or resize the window and the shots move with it.
- **Native scrolling.** No scroll container and no fake page height. Your text stays ordinary HTML.
- **Made for phones too.** Give any shot different settings for tall screens, in the same list.
- **No overshoot.** The camera flows through each shot without swinging past the positions you gave it.
- **Idle when still.** Nothing renders unless something moves.
- **Respects reduced motion.** Those visitors get cuts between shots instead of moves.

Demos: [lens](https://rajneesh-18.github.io/camreel/) · [product page](https://rajneesh-18.github.io/camreel/radio/) · [story](https://rajneesh-18.github.io/camreel/lighthouse/) · [without React](https://rajneesh-18.github.io/camreel/plain/)

## Install

With React Three Fiber:

```sh
npm install camreel three @react-three/fiber
```

With Three.js alone, see [Without React](#without-react):

```sh
npm install camreel three
```

Or start from a working page: [open the starter in StackBlitz](https://stackblitz.com/github/rajneesh-18/camreel/tree/main/examples/starter).

The React version requires React 19 and React Three Fiber 9. The package is ESM only.

## Use

Fix the canvas behind the page, then list your shots.

```tsx
import { Canvas } from '@react-three/fiber'
import { Reel, ReelCamera, ReelGroup } from 'camreel'

const shots = [
  { at: '#hero', position: [0, 1, 8], lookAt: [0, 0, 0], fov: 40 },
  { at: '#features', position: [6, 2, 4], lookAt: [0, 0, 0] },
  { at: '#pricing', position: [0, 6, 1], lookAt: [0, 0, 0], fov: 30 },
] as const

const poses = [
  { at: '#hero', rotation: [0, 0, 0] },
  { at: '#pricing', rotation: [0, Math.PI * 2, 0] },
] as const

export function Page() {
  return (
    <>
      <div style={{ position: 'fixed', inset: 0, zIndex: -1 }}>
        <Canvas frameloop="demand">
          <ambientLight />
          <Reel>
            <ReelCamera shots={shots} />
            <ReelGroup poses={poses}>
              <mesh>
                <boxGeometry />
                <meshStandardMaterial />
              </mesh>
            </ReelGroup>
          </Reel>
        </Canvas>
      </div>
      <main>
        <section id="hero" style={{ minHeight: '100vh' }}>…</section>
        <section id="features" style={{ minHeight: '100vh' }}>…</section>
        <section id="pricing" style={{ minHeight: '100vh' }}>…</section>
      </main>
    </>
  )
}
```

Define `shots` and `poses` outside the component, or with `useMemo`, so they aren't recomputed on every render.

## API

### `<Reel>`

Tracks page scroll for everything inside it. Goes inside `<Canvas>`.

| Prop | Default | |
| --- | --- | --- |
| `smooth` | `0.15` | Seconds the scene takes to catch up with the page. Use `0` with a smooth-scroll library such as Lenis. |
| `container` | the page | A ref to the scrolling element, when the page itself doesn't scroll. It must be mounted before `<Reel>`. |
| `reducedMotion` | `'cut'` | `'cut'` jumps between keys for visitors who prefer reduced motion. `'ignore'` animates anyway. |

### `<ReelCamera shots path enabled onShot>`

Moves the canvas's default camera. Each shot takes `at`, plus any of:

| Property | |
| --- | --- |
| `position`, `lookAt` | where the camera is and what it points at |
| `fov`, `zoom` | lens settings |
| `shift` | slides the picture across the screen to make room for text, as a fraction of its width and height: `[0.2, 0]` is right by a fifth, `[0, 0.2]` is up by a fifth |
| `roll` | tilts the picture, in degrees clockwise; needs a `lookAt` |
| `hold` | screens of scrolling to stay at this shot: `0.5` keeps still for half a screen |
| `curve` | how to travel to the next shot |
| `portrait` | replaces any of the above when the canvas is taller than it is wide |

A property left out of a shot is interpolated between the shots that do set it.

```tsx
{
  at: '#features', position: [6, 2, 4], lookAt: [0, 0, 0], shift: [0.2, 0], hold: 0.5,
  portrait: { position: [9, 3, 6], shift: [0, 0.2] },
}
```

`path="orbit"` swings the camera around the look-at point instead of taking the straight line, so going from the front of a model to the back doesn't pass through it. List the shots in page order. A shot that sets `position` but not `lookAt` uses the previous shot's.

`enabled={false}` lets go of the camera, for example while visitors look around by themselves. Back to `true`, it returns to the shots:

```tsx
<ReelCamera shots={shots} enabled={!exploring} />
{exploring && <OrbitControls enableZoom={false} />}
```

`onShot={(index, shot) => …}` is called with the nearest shot at the start, and whenever that changes. Use it to highlight a menu item or play a sound.

### `<ReelGroup poses>`

A `<group>` that moves, and takes everything a `<group>` does, including `ref`. Each pose takes `at`, any of `position`, `rotation` and `scale`, and the same `hold`, `curve` and `portrait` as a shot. Rotation is in radians and interpolated per axis, so full turns work.

### `useReelValue(keys, apply)`

Animates anything else: lights, materials, shader uniforms, page styles. Each key takes `at`, a `value` (a number or an array of numbers), and the same `hold`, `curve` and `portrait` as a shot. `apply` runs on every rendered frame.

```tsx
const glow = [{ at: '#day', value: 0 }, { at: '#night', value: 5 }]
const sky = [
  { at: '#day', value: new Color('#8fcbe8').toArray() },
  { at: '#night', value: new Color('#0f1a33').toArray() },
]

function Lamp() {
  const light = useRef<PointLight>(null)
  const scene = useThree((state) => state.scene)
  useReelValue(glow, (value) => { light.current!.intensity = value })
  useReelValue(sky, (value) => { (scene.background as Color).fromArray(value) })
  return <pointLight ref={light} />
}
```

To scrub an animation exported from Blender, pause its clips and set their time:

```tsx
const { scene, animations } = useGLTF('/model.glb')
const { mixer, actions } = useMemo(() => {
  const mixer = new AnimationMixer(scene)
  const actions = animations.map((clip) => mixer.clipAction(clip).play())
  for (const action of actions) action.paused = true
  return { mixer, actions }
}, [scene, animations])

useReelValue([{ at: '#closed', value: 0 }, { at: '#open', value: animations[0].duration }], (time) => {
  for (const action of actions) action.time = time
  mixer.update(0)
})
```

### `at`

| Value | Reached when |
| --- | --- |
| `'#features'` | the first element matching the CSS selector is centred in the viewport |
| `0.5` | the page is scrolled halfway |
| `{ target, align, offset }` | `target` (a selector, an element or a ref) meets the viewport at `align` (`'start'`, `'center'` or `'end'`), plus `offset` pixels |

### `curve`

How a key travels to the next one.

| Value | |
| --- | --- |
| `'smooth'` | flows through keys without stopping (default) |
| `'linear'` | constant speed |
| `'settle'` | eases to a stop at both ends |
| `'cut'` | holds, then jumps |
| a function | your own easing, for example `(t) => t * t` to start slowly. `t` runs from 0 to 1 |

### `useReel()`

Live scroll state: `progress` (0 to 1), `y`, `max` and `reduced`. Read it inside `useFrame`; it never causes a re-render.

It also has `measure()`. Sections are measured again whenever the page changes size, so you only need this if sections are moved or replaced and the page stays the same height, for example after a route change.

`scrollTo(at)` scrolls the page to where a shot with that `at` is reached, for example when a part of the model is clicked:

```tsx
const { scrollTo } = useReel()
<mesh onClick={() => scrollTo('#features')} />
```

### `useSectionProgress(target)`

Returns a function giving an element's progress through the viewport, from 0 as it enters to 1 as it leaves.

```tsx
const progress = useSectionProgress('#features')
useFrame(() => { material.current.opacity = progress() })
```

Camera and group moves are applied before your own `useFrame` callbacks, so you can layer motion on top.

## Without React

`camreel/three` has the same shots, poses and values for a plain Three.js scene.

```js
import { createReel } from 'camreel/three'

const reel = createReel({
  canvas: renderer.domElement,
  render: () => renderer.render(scene, camera),
})

reel.camera(camera, [
  { at: '#hero', position: [0, 1, 8], lookAt: [0, 0, 0] },
  { at: '#features', position: [6, 2, 4], lookAt: [0, 0, 0] },
], { path: 'orbit' })

reel.object(model, [
  { at: '#hero', rotation: [0, 0, 0] },
  { at: '#features', rotation: [0, Math.PI, 0] },
])

reel.value([{ at: '#hero', value: 0 }, { at: '#features', value: 5 }], (value) => {
  light.intensity = value
})
```

| | |
| --- | --- |
| `createReel(options)` | `canvas` is required. `smooth` and `reducedMotion` work as on `<Reel>`, and `container` is an element. |
| `reel.camera`, `reel.object`, `reel.value` | Each returns a function that stops it. `reel.camera` takes `{ path, onShot }` as its last argument. |
| `reel.invalidate()` | Draws again, for example after a model loads or you resize the renderer. |
| `reel.update(delta)` | Leave out `render` and call this from your own loop instead, before you render. `delta` is in seconds. |
| `reel.progress`, `reel.sectionProgress(target)`, `reel.measure()`, `reel.scrollTo(at)` | The same as in React. |
| `reel.dispose()` | Removes every listener and stops the loop. |

Resizing the renderer and setting `camera.aspect` stay up to you. For the debug panel, call `debugReel(reel)` from `camreel/three/debug` after `reel.camera`.

No build step? Copy [this single HTML file](https://github.com/rajneesh-18/camreel/blob/main/examples/no-build/index.html).

## Finding camera positions

Add the debug panel while you build. Scroll to a shot, drag the camera where you want it, and keep the result.

```tsx
import { ReelDebug } from 'camreel/debug'

<Reel>
  <ReelCamera shots={shots} />
  {import.meta.env.DEV && <ReelDebug />}
</Reel>
```

1. Click a shot in the panel to scroll to it.
2. Press **Move camera**. Drag to orbit, right-drag to pan, scroll to zoom, use **Lens** to change the field of view, and **Right** and **Up** to make room for text (the shot's `shift`).
3. Press **Keep**. The page uses the new shot straight away, so you can scroll and see how it flows. In a tall window, this changes the shot's `portrait` settings.
4. Press **Copy shot** or **Copy all** and paste the result into your code. Kept shots are lost when the page reloads, or when you press **Reset**.

`import.meta.env.DEV` is Vite's flag; use `process.env.NODE_ENV !== 'production'` elsewhere. [Try it in the demo](https://rajneesh-18.github.io/camreel/?debug).

## Tips

- On phones, give the fixed canvas wrapper `height: 100lvh` instead of `inset: 0`, so it doesn't resize when the address bar hides.
- Nothing moving? Check that the sections exist and the page is taller than the screen. camreel warns in the console when it can't find a section.

## Limits

- Don't anchor to `position: sticky` or `fixed` elements. Anchor to their parent instead.
- Moves the camera, so `OrbitControls` only works while `<ReelCamera>` has `enabled={false}`.

## License

MIT

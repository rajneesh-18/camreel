import {
  BoxGeometry, CircleGeometry, Color, CylinderGeometry, DirectionalLight, Group, HemisphereLight, Mesh,
  MeshStandardMaterial, PerspectiveCamera, RingGeometry, Scene, WebGLRenderer,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { createReel } from 'camreel/three'

const canvas = document.querySelector('#stage')
const renderer = new WebGLRenderer({ canvas, antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
const scene = new Scene()
scene.background = new Color('#f0bd36')
const camera = new PerspectiveCamera(36)

function resize() {
  const { clientWidth: width, clientHeight: height } = canvas
  renderer.setSize(width, height, false)
  camera.aspect = width / height
  camera.updateProjectionMatrix()
}
addEventListener('resize', resize)
resize()

// --- The record player ---

const sun = new DirectionalLight('#ffffff', 3)
sun.position.set(-4, 7, 3)
const fill = new DirectionalLight('#ffe9c0', 1.4)
fill.position.set(5, 4, -4)
scene.add(new HemisphereLight('#ffffff', '#a8802a', 2), sun, fill)

const part = (parent, geometry, color, [x, y, z] = [0, 0, 0], roughness = 0.5, metalness = 0) => {
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color, roughness, metalness }))
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}

part(scene, new RoundedBoxGeometry(5, 0.55, 3.9, 6, 0.1), '#8a4b2a', [0, 0, 0], 0.6)
part(scene, new RoundedBoxGeometry(4.8, 0.06, 3.7, 3, 0.02), '#ded3ba', [0, 0.28, 0], 0.6)
for (const x of [-2, 2]) for (const z of [-1.5, 1.5]) part(scene, new CylinderGeometry(0.2, 0.17, 0.2, 32), '#232020', [x, -0.36, z])

const record = new Group()
record.position.set(-0.55, 0.36, 0)
scene.add(record)
part(record, new CylinderGeometry(1.68, 1.68, 0.1, 96), '#cfcac0', [0, -0.03, 0], 0.3, 0.5)
part(record, new CylinderGeometry(1.62, 1.62, 0.03, 96), '#1b1919', [0, 0.04, 0], 0.35)
for (let i = 0; i < 9; i++) {
  const groove = part(record, new RingGeometry(0.66 + i * 0.105, 0.69 + i * 0.105, 96), i % 3 ? '#2b2828' : '#3a3636', [0, 0.0565, 0], 0.4)
  groove.rotation.x = -Math.PI / 2
}
const label = part(record, new CircleGeometry(0.55, 64), '#d6402b', [0, 0.058, 0], 0.7)
label.rotation.x = -Math.PI / 2
// Marks off the centre, so you can see it turn.
part(record, new BoxGeometry(0.5, 0.004, 0.07), '#f6efe0', [0, 0.06, -0.27])
part(record, new BoxGeometry(0.3, 0.004, 0.04), '#f6efe0', [0, 0.06, -0.39])
part(record, new CylinderGeometry(0.03, 0.03, 0.12, 16), '#cfcac0', [0, 0.1, 0], 0.3, 0.6)

const pivot = new Group()
pivot.position.set(1.85, 0.31, -1.25)
scene.add(pivot)
part(pivot, new CylinderGeometry(0.3, 0.33, 0.16, 48), '#232020', [0, 0.08, 0])
const arm = new Group()
arm.position.y = 0.3
pivot.add(arm)
part(arm, new CylinderGeometry(0.13, 0.13, 0.26, 32), '#cfcac0', [0, -0.03, 0], 0.3, 0.6)
const tube = part(arm, new CylinderGeometry(0.032, 0.032, 2.3, 16), '#dcd8d0', [0, 0.05, 0.95], 0.25, 0.6)
tube.rotation.x = Math.PI / 2
const weight = part(arm, new CylinderGeometry(0.13, 0.13, 0.26, 32), '#232020', [0, 0.05, -0.32])
weight.rotation.x = Math.PI / 2
part(arm, new RoundedBoxGeometry(0.17, 0.09, 0.36, 3, 0.02), '#232020', [0, 0.01, 2.14])
part(arm, new BoxGeometry(0.02, 0.12, 0.02), '#d6402b', [0, -0.07, 2.26])

for (const [z, color] of [[1.15, '#d6402b'], [1.5, '#232020']]) part(scene, new CylinderGeometry(0.12, 0.12, 0.1, 32), color, [2.1, 0.34, z])

// --- The scroll ---

const reel = createReel({ canvas, render: () => renderer.render(scene, camera) })

const phone = (x, y, z) => ({ position: [x, y, z], shift: [0, 0.18] })
reel.camera(camera, [
  { at: '#lift', position: [5, 5, 8.6], lookAt: [0, 0, 0], shift: [0.17, 0], portrait: phone(7.9, 8.1, 13.9) },
  { at: '#needle', position: [3.3, 2.5, 6], lookAt: [0.9, 0.3, 0.3], shift: [-0.25, 0], hold: 0.3, portrait: phone(4.4, 3.3, 7.9) },
  { at: '#spin', position: [-0.9, 9, 1.2], lookAt: [-0.3, 0, 0], shift: [0.19, 0], hold: 0.3, portrait: phone(-0.6, 17, 1.6) },
  { at: '#out', position: [-5.4, 3.2, 7.2], lookAt: [0, 0, 0], shift: [-0.17, 0], portrait: phone(-8.8, 5.5, 12.2) },
], { path: 'orbit' })

reel.object(record, [
  { at: '#lift', rotation: [0, 0, 0] },
  { at: '#needle', rotation: [0, -Math.PI, 0], curve: 'linear' },
  { at: '#out', rotation: [0, -Math.PI * 9, 0] },
])
// Up, over, down, then slowly in towards the label.
reel.object(arm, [
  { at: '#lift', rotation: [-0.1, 0, 0], curve: 'settle' },
  { at: { target: '#needle', offset: -250 }, rotation: [-0.1, -0.44, 0], curve: 'settle' },
  { at: '#needle', rotation: [0.035, -0.44, 0], curve: 'linear' },
  { at: '#out', rotation: [0.035, -0.8, 0] },
])

if (new URLSearchParams(location.search).has('debug')) {
  import('camreel/three/debug').then(({ debugReel }) => debugReel(reel))
}

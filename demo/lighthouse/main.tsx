import { Canvas, useThree } from '@react-three/fiber'
import { lazy, StrictMode, Suspense, useMemo, useRef, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AdditiveBlending, BufferAttribute, Color, CylinderGeometry, DoubleSide, Shape, Vector2,
  type DirectionalLight, type HemisphereLight, type Mesh, type MeshBasicMaterial,
  type MeshStandardMaterial, type PointsMaterial,
} from 'three'
import { Reel, ReelCamera, ReelGroup, useReelValue, type Pose, type Shot, type Vec3 } from 'camreel'

const debug = new URLSearchParams(location.search).has('debug')
const ReelDebug = lazy(() => import('camreel/debug').then((m) => ({ default: m.ReelDebug })))

const hours = ['#dawn', '#noon', '#dusk', '#night'] as const
/** One value for each part of the day. */
const day = <T,>(...values: [T, T, T, T]) => hours.map((at, i) => ({ at, value: values[i]!, hold: 0.3 }))
const colours = (...values: [string, string, string, string]) =>
  hours.map((at, i) => ({ at, value: new Color(values[i]).toArray() as number[], hold: 0.3 }))

const above = [0, 0.14] as const
const shots: Shot[] = [
  {
    at: '#dawn', position: [7, 2.6, 12], lookAt: [0, 1.9, 0], fov: 36, shift: [0.2, 0], hold: 0.3,
    portrait: { position: [10.8, 3.8, 18.6], shift: above },
  },
  {
    at: '#noon', position: [-4, 6.5, 11], lookAt: [0, 1.5, 0], shift: [0.2, 0], hold: 0.3,
    portrait: { position: [-6.4, 10, 17.2], shift: above },
  },
  {
    at: '#dusk', position: [-10, 1.4, 5], lookAt: [0, 2, 0], shift: [0.2, 0], hold: 0.3,
    portrait: { position: [-16.6, 1.8, 8], shift: above },
  },
  {
    at: '#night', position: [-8, 1.2, -9], lookAt: [0, 2.5, 0], shift: [0.2, 0], hold: 0.3,
    portrait: { position: [-13.2, 1.6, -14.4], shift: above },
  },
]

const sky = colours('#f1c9b4', '#9fd3e6', '#e98f63', '#101b36')
const sea = colours('#7f9fa8', '#2f8ea6', '#70586b', '#14284a')
const sunColour = colours('#ffc9a0', '#ffffff', '#ff8a4a', '#8fa8e0')
const sunPower = day(2.2, 3.2, 2.6, 0.5)
const skyPower = day(1.7, 2, 1.3, 0.45)
const sunPlace = day<readonly number[]>([12, 3, 2], [3, 12, 6], [-11, 2.5, -4], [-6, 8, -10])
const lamp = day(0, 0, 0.6, 1)
const stars = day(0, 0, 0.1, 1)
const beamTurn = day(-1.2, -1.2, -0.6, -2.86)
// On a phone the text sits over the sea, which is dark by dusk.
const ink = day<readonly number[]>([28, 38, 56], [18, 44, 60], [44, 16, 24], [233, 238, 250])
  .map((key) => (key.at === '#dusk' ? { ...key, portrait: { value: [255, 236, 222] } } : key))

const sail = new Shape([new Vector2(0, -0.45), new Vector2(0.55, -0.4), new Vector2(0, 0.55)])
const boat: Pose[] = [
  { at: '#dawn', position: [3.4, 0.02, 2.2], rotation: [0, 0.5, 0.03] },
  { at: '#noon', position: [0.6, 0.02, 3.9], rotation: [0, -0.3, -0.03] },
  { at: '#dusk', position: [-2.35, 0.02, 3.3], rotation: [0, -1.1, 0.03] },
  { at: '#night', position: [-3.75, 0.02, -1.2], rotation: [0, -2, 0] },
]

function Sky() {
  const scene = useThree((state) => state.scene)
  const sun = useRef<DirectionalLight>(null)
  const ambient = useRef<HemisphereLight>(null)
  const points = useRef<PointsMaterial>(null)
  useReelValue(sky, (value) => {
    ;(scene.background as Color).fromArray(value)
    scene.fog!.color.fromArray(value)
  })
  useReelValue(sunColour, (value) => { sun.current!.color.fromArray(value) })
  useReelValue(sunPower, (value) => { sun.current!.intensity = value })
  useReelValue(sunPlace, (value) => { sun.current!.position.fromArray(value) })
  useReelValue(skyPower, (value) => { ambient.current!.intensity = value })
  useReelValue(stars, (value) => { points.current!.opacity = value })
  // Values can drive the page as well as the scene.
  useReelValue(ink, (value) => {
    document.documentElement.style.setProperty('--ink', `rgb(${value.map(Math.round).join(' ')})`)
  })
  const places = useMemo(() => {
    const out = new Float32Array(500 * 3)
    for (let i = 0; i < 500; i++) {
      // Golden-angle spiral over the upper half of a sphere: even, without randomness.
      const y = 0.06 + 0.94 * (i / 500)
      const angle = i * 2.39996 + Math.sin(i * 12.9) * 0.6
      const r = Math.sqrt(1 - y * y)
      out.set([Math.cos(angle) * r * 60, y * 60, Math.sin(angle) * r * 60], i * 3)
    }
    return out
  }, [])
  return (
    <>
      <color attach="background" args={['#f1c9b4']} />
      <fog attach="fog" args={['#f1c9b4', 18, 52]} />
      <hemisphereLight ref={ambient} args={['#ffffff', '#6f7f80']} />
      <directionalLight ref={sun} />
      <points>
        <bufferGeometry><bufferAttribute attach="attributes-position" args={[places, 3]} /></bufferGeometry>
        <pointsMaterial ref={points} color="#ffffff" size={2.2} sizeAttenuation={false} transparent opacity={0} depthWrite={false} fog={false} />
      </points>
    </>
  )
}

function Sea() {
  const material = useRef<MeshStandardMaterial>(null)
  useReelValue(sea, (value) => { material.current!.color.fromArray(value) })
  return (
    <mesh rotation-x={-Math.PI / 2}>
      <circleGeometry args={[60, 64]} />
      <meshStandardMaterial ref={material} roughness={0.55} metalness={0.1} />
    </mesh>
  )
}

const towerProfile = (from: number, to: number) => {
  const radius = (t: number) => 0.62 - 0.24 * t
  return [new Vector2(radius(from), from * 3.4), new Vector2(radius(to), to * 3.4)]
}

function Lighthouse() {
  const glass = useRef<MeshStandardMaterial>(null)
  const beam = useRef<Mesh>(null)
  const bands = useMemo(() => [0, 1, 2, 3, 4].map((i) => towerProfile(i / 5, (i + 1) / 5)), [])
  const beamShape = useMemo(() => {
    // Added light fades to nothing where the vertex colour is black.
    const geometry = new CylinderGeometry(0.16, 1.1, 9, 40, 16, true)
    const { position } = geometry.attributes
    const shade = new Float32Array(position!.count * 3)
    for (let i = 0; i < position!.count; i++) shade.fill(((position!.getY(i) + 4.5) / 9) ** 1.6, i * 3, i * 3 + 3)
    geometry.setAttribute('color', new BufferAttribute(shade, 3))
    return geometry
  }, [])
  useReelValue(lamp, (value) => {
    glass.current!.emissiveIntensity = value * 3
    ;(beam.current!.material as MeshBasicMaterial).opacity = value * 0.45
    beam.current!.visible = value > 0.01
  })
  return (
    <group position={[0.3, 0.75, 0]}>
      {bands.map((profile, i) => (
        <mesh key={i}>
          <latheGeometry args={[profile, 40]} />
          <meshStandardMaterial color={i % 2 ? '#c8402f' : '#f6f2e9'} roughness={0.75} />
        </mesh>
      ))}
      <mesh position-y={3.44}><cylinderGeometry args={[0.56, 0.5, 0.1, 40]} /><meshStandardMaterial color="#2c3340" roughness={0.6} /></mesh>
      <mesh position-y={3.74}>
        <cylinderGeometry args={[0.28, 0.28, 0.5, 24]} />
        <meshStandardMaterial ref={glass} color="#fff3cf" emissive="#ffd27a" emissiveIntensity={0} roughness={0.2} />
      </mesh>
      {Array.from({ length: 8 }, (_, i) => (
        <mesh key={i} position={[Math.cos(i * Math.PI / 4) * 0.31, 3.74, Math.sin(i * Math.PI / 4) * 0.31]}>
          <boxGeometry args={[0.03, 0.52, 0.03]} /><meshStandardMaterial color="#2c3340" />
        </mesh>
      ))}
      <mesh position-y={4.16}><coneGeometry args={[0.42, 0.36, 32]} /><meshStandardMaterial color="#c8402f" roughness={0.7} /></mesh>
      <BeamTurn>
        <mesh ref={beam} geometry={beamShape} position-x={4.5} rotation-z={Math.PI / 2}>
          <meshBasicMaterial vertexColors color="#ffdf9a" transparent opacity={0} side={DoubleSide} depthWrite={false} blending={AdditiveBlending} fog={false} />
        </mesh>
      </BeamTurn>
    </group>
  )
}

const beamPoses: Pose[] = beamTurn.map(({ at, value, hold }) => ({ at, hold, rotation: [0, value, 0] }))
function BeamTurn({ children }: { children: ReactNode }) {
  return <group position-y={3.74}><ReelGroup poses={beamPoses}>{children}</ReelGroup></group>
}

const rocks: [Vec3, Vec3, string][] = [
  [[0, -0.1, 0], [2.6, 0.95, 2], '#77756f'],
  [[-1.5, -0.1, 0.8], [1.2, 0.62, 1], '#827f77'],
  [[1.9, -0.15, 0.7], [1.1, 0.55, 0.9], '#6c6b67'],
  [[0.9, -0.1, -1.5], [1.3, 0.5, 0.9], '#7d7b74'],
  [[-2.5, -0.1, -0.5], [0.6, 0.32, 0.5], '#6c6b67'],
  [[0, 0.16, 0], [2.3, 0.75, 1.75], '#6f8a55'],
]

function Island() {
  const windows = useRef<MeshStandardMaterial>(null)
  useReelValue(lamp, (value) => { windows.current!.emissiveIntensity = value * 2 })
  return (
    <>
      {rocks.map(([position, scale, color], i) => (
        <mesh key={i} position={position} scale={scale} rotation-y={i}>
          <icosahedronGeometry args={[1, 2]} />
          <meshStandardMaterial color={color} roughness={0.95} flatShading />
        </mesh>
      ))}
      <group position={[-1.05, 0.72, 0.35]} rotation-y={0.35}>
        <mesh position-y={0.27}><boxGeometry args={[0.95, 0.6, 0.7]} /><meshStandardMaterial color="#f6f2e9" roughness={0.85} /></mesh>
        <mesh position-y={0.72} rotation-y={Math.PI / 4} scale={[1, 1, 0.8]}><coneGeometry args={[0.78, 0.38, 4]} /><meshStandardMaterial color="#4a5364" roughness={0.8} flatShading /></mesh>
        <mesh position-y={0.3}>
          {/* One box through the house gives a window on all four sides. */}
          <boxGeometry args={[0.97, 0.2, 0.18]} />
          <meshStandardMaterial ref={windows} color="#56657c" emissive="#ffc566" emissiveIntensity={0} />
        </mesh>
        <mesh position-y={0.3}><boxGeometry args={[0.2, 0.2, 0.72]} /><meshStandardMaterial color="#56657c" /></mesh>
      </group>
      {([[-0.4, 0.8, -0.95, 0.8], [1.25, 0.66, 0.65, 0.7], [-1.75, 0.55, -0.15, 0.6], [0.35, 0.72, 1.15, 0.5]] as const).map(([x, y, z, size], i) => (
        <group key={i} position={[x, y, z]} scale={size}>
          <mesh position-y={0.55}><coneGeometry args={[0.36, 1, 7]} /><meshStandardMaterial color="#3f6b4c" roughness={0.9} flatShading /></mesh>
          <mesh position-y={0.95}><coneGeometry args={[0.26, 0.75, 7]} /><meshStandardMaterial color="#4b7a57" roughness={0.9} flatShading /></mesh>
        </group>
      ))}
    </>
  )
}

function Boat() {
  return (
    <ReelGroup poses={boat}>
      <mesh position-y={0.1} scale={[1, 0.34, 0.36]}><sphereGeometry args={[0.6, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} /><meshStandardMaterial color="#c8402f" roughness={0.6} side={DoubleSide} /></mesh>
      <mesh position-y={0.1} rotation-x={-Math.PI / 2} scale={[1, 0.36, 1]}><circleGeometry args={[0.6, 24]} /><meshStandardMaterial color="#b98d5d" roughness={0.9} /></mesh>
      <mesh position-y={0.72}><cylinderGeometry args={[0.02, 0.02, 1.25, 8]} /><meshStandardMaterial color="#7a5a3a" /></mesh>
      <mesh position={[0.03, 0.78, 0]}>
        <shapeGeometry args={[sail]} />
        <meshStandardMaterial color="#fbf8f0" roughness={0.9} side={DoubleSide} />
      </mesh>
    </ReelGroup>
  )
}

function App() {
  return (
    <>
      <div className="stage" aria-hidden="true">
        <Canvas frameloop="demand" dpr={[1, 2]}>
          <Reel smooth={0.25}>
            <ReelCamera path="orbit" shots={shots} />
            <Sky />
            <Sea />
            <Island />
            <Lighthouse />
            <Boat />
            {debug && <Suspense fallback={null}><ReelDebug /></Suspense>}
          </Reel>
        </Canvas>
      </div>
      <main>
        <section id="dawn"><div>
          <h1>A day at the lighthouse</h1>
          <p>Before the gulls are up, one boat leaves the harbour. Scroll to follow it.</p>
        </div></section>
        <section id="noon"><div>
          <h2>Noon</h2>
          <p>High sun and flat water. The lamp is off and there is nothing to do but paint the railings.</p>
        </div></section>
        <section id="dusk"><div>
          <h2>Dusk</h2>
          <p>The light goes orange, then red. Someone climbs the stairs and strikes a match.</p>
        </div></section>
        <section id="night"><div>
          <h2>Night</h2>
          <p>The beam swings out over the rocks, and the boat comes home.</p>
          <p>Sky, sea, sun, lamp and even this text colour follow the scroll through one hook. <a href="https://github.com/rajneesh-18/camreel/blob/main/demo/lighthouse/main.tsx">Read the source</a> or <a href="../">see the lens demo</a>.</p>
        </div></section>
      </main>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

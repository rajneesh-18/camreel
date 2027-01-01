import { Canvas } from '@react-three/fiber'
import { lazy, StrictMode, Suspense, useLayoutEffect, useMemo, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { Object3D, type InstancedMesh } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { Reel, ReelCamera, ReelGroup, type Pose, type Shot, type Vec3 } from 'camreel'

const debug = new URLSearchParams(location.search).has('debug')
const ReelDebug = lazy(() => import('camreel/debug').then((m) => ({ default: m.ReelDebug })))

// The camera orbits the radio. `shift` makes room for the text: sideways on a
// wide screen, upwards on a phone.
const above = [0, 0.2] as const
const shots: Shot[] = [
  {
    at: '#radio', position: [2.6, 1.5, 7.5], lookAt: [0, 0.1, 0], fov: 38, shift: [0.2, 0],
    portrait: { position: [3.8, 2.2, 11.8], shift: above },
  },
  {
    at: '#tune', position: [0.6, 0.3, 3.9], lookAt: [0.95, 0.15, 0.4], shift: [-0.2, 0], hold: 0.4,
    portrait: { position: [0.6, 0.3, 5.4], shift: above },
  },
  {
    at: '#reach', position: [-6, -1.2, 7.4], lookAt: [0, 1.1, 0], shift: [0.2, 0], hold: 0.3,
    portrait: { position: [-9, -1.8, 12], shift: above },
  },
  {
    at: '#power', position: [-2.8, 1.5, -6.2], lookAt: [0, 0, -0.3], shift: [-0.2, 0], hold: 0.3,
    portrait: { position: [-4.1, 2.3, -10.6], shift: above },
  },
  {
    at: '#end', position: [3.5, 2.4, 7.6], lookAt: [0, 0.1, 0], shift: [0.2, 0],
    portrait: { position: [4.9, 3.3, 11.8], shift: above },
  },
]

const needle: Pose[] = [
  { at: '#radio', rotation: [0, 0, 1.9] },
  { at: { target: '#tune', align: 'start' }, rotation: [0, 0, 1.9], curve: 'settle' },
  { at: { target: '#tune', align: 'end' }, rotation: [0, 0, -1.4] },
]
const antenna: Pose[] = [
  { at: '#tune', scale: [1, 0.12, 1] },
  { at: '#reach', scale: [1, 1, 1], hold: 0.3 },
  { at: '#power', scale: [1, 0.12, 1] },
]
const door: Pose[] = [
  { at: '#reach', position: [0, 0, 0], rotation: [0, 0, 0] },
  { at: '#power', position: [0, -0.35, -1.1], rotation: [-0.5, 0, 0], hold: 0.3 },
  { at: '#end', position: [0, 0, 0], rotation: [0, 0, 0] },
]

function Box({ size, radius = 0.08, color, roughness = 0.5, metalness = 0, ...props }: {
  size: Vec3; radius?: number; color: string; roughness?: number; metalness?: number; position?: Vec3
}) {
  const [x, y, z] = size
  const geometry = useMemo(() => new RoundedBoxGeometry(x, y, z, 6, radius), [x, y, z, radius])
  return (
    <mesh geometry={geometry} {...props}>
      <meshStandardMaterial color={color} roughness={roughness} metalness={metalness} />
    </mesh>
  )
}

function Grille() {
  const mesh = useRef<InstancedMesh>(null)
  const holes = useMemo(() => {
    const points: [number, number][] = []
    for (let ring = 0; ring < 9; ring++) {
      const count = ring === 0 ? 1 : ring * 6
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2
        points.push([Math.cos(angle) * ring * 0.095, Math.sin(angle) * ring * 0.095])
      }
    }
    return points
  }, [])
  useLayoutEffect(() => {
    const place = new Object3D()
    holes.forEach(([x, y], i) => {
      place.position.set(x, y, 0)
      place.updateMatrix()
      mesh.current!.setMatrixAt(i, place.matrix)
    })
    mesh.current!.instanceMatrix.needsUpdate = true
  }, [holes])
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, holes.length]} position={[-0.85, 0, 0.502]}>
      <circleGeometry args={[0.03, 16]} />
      <meshStandardMaterial color="#3a0d07" roughness={1} />
    </instancedMesh>
  )
}

function Dial() {
  return (
    <group position={[0.95, 0.15, 0.5]}>
      <mesh rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.66, 0.68, 0.06, 64]} />
        <meshStandardMaterial color="#f4f3ea" roughness={0.6} />
      </mesh>
      {Array.from({ length: 41 }, (_, i) => {
        const angle = 2.1 - (i / 40) * 4.2
        const long = i % 5 === 0
        return (
          <group key={i} rotation-z={angle}>
            <mesh position={[0, long ? 0.53 : 0.56, 0.032]}>
              <planeGeometry args={[long ? 0.018 : 0.01, long ? 0.13 : 0.07]} />
              <meshBasicMaterial color="#14231f" />
            </mesh>
          </group>
        )
      })}
      <ReelGroup poses={needle}>
        <mesh position={[0, 0.25, 0.05]}>
          <boxGeometry args={[0.025, 0.56, 0.012]} />
          <meshStandardMaterial color="#d8432e" roughness={0.4} />
        </mesh>
        <mesh rotation-x={Math.PI / 2} position-z={0.09}>
          <cylinderGeometry args={[0.17, 0.19, 0.16, 48]} />
          <meshStandardMaterial color="#1f2b28" roughness={0.45} />
        </mesh>
      </ReelGroup>
    </group>
  )
}

function Radio() {
  return (
    <>
      <Box size={[3.7, 2.1, 1]} radius={0.24} color="#d8432e" roughness={0.42} />
      <Grille />
      <Dial />
      {[0.55, 0.95, 1.35].map((x) => (
        <Box key={x} size={[0.28, 0.1, 0.05]} radius={0.02} color="#f4f3ea" position={[x, -0.76, 0.5]} />
      ))}
      {[-1.3, 1.3].map((x) => (
        <Box key={x} size={[0.16, 0.62, 0.3]} radius={0.06} color="#1f2b28" position={[x, 1.25, 0]} />
      ))}
      <Box size={[2.76, 0.16, 0.3]} radius={0.07} color="#1f2b28" position={[0, 1.5, 0]} />
      <group position={[-1.6, 0.95, -0.34]} rotation-z={0.35}>
        <ReelGroup poses={antenna}>
          {[[0.035, 0, 1], [0.026, 0.9, 1], [0.018, 1.8, 1]].map(([radius, y, length]) => (
            <mesh key={y} position-y={y! + length! / 2}>
              <cylinderGeometry args={[radius, radius, length, 20]} />
              <meshStandardMaterial color="#dfe5e3" metalness={0.55} roughness={0.25} />
            </mesh>
          ))}
        </ReelGroup>
      </group>
      <Box size={[1.9, 1.05, 0.04]} radius={0.015} color="#1f2b28" position={[0, -0.25, -0.5]} />
      {[-0.55, 0, 0.55].map((x) => (
        <group key={x} position={[x, -0.25, -0.52]}>
          <mesh><capsuleGeometry args={[0.19, 0.48, 8, 32]} /><meshStandardMaterial color="#e0a63a" roughness={0.35} metalness={0.2} /></mesh>
          <mesh position-y={0.44}><cylinderGeometry args={[0.07, 0.07, 0.08, 24]} /><meshStandardMaterial color="#dfe5e3" metalness={0.5} roughness={0.3} /></mesh>
        </group>
      ))}
      <ReelGroup poses={door}>
        <Box size={[2, 1.15, 0.24]} radius={0.06} color="#c23a27" position={[0, -0.25, -0.64]} />
      </ReelGroup>
    </>
  )
}

function App() {
  return (
    <>
      <div className="stage" aria-hidden="true">
        <Canvas frameloop="demand" dpr={[1, 2]}>
          <color attach="background" args={['#cfdcd8']} />
          <hemisphereLight args={['#ffffff', '#9fb3ac', 2.4]} />
          <directionalLight position={[4, 6, 7]} intensity={2.6} />
          <directionalLight position={[-5, 4, -7]} intensity={2.4} />
          <Reel>
            <ReelCamera path="orbit" shots={shots} />
            <Radio />
            {debug && <Suspense fallback={null}><ReelDebug /></Suspense>}
          </Reel>
        </Canvas>
      </div>
      <main>
        <section id="radio"><div>
          <h1>A radio, all the way round</h1>
          <p>This is a demo product page built with camreel. The radio isn't real, but the scrolling is.</p>
        </div></section>
        <section id="tune" className="right"><div>
          <h2>One dial</h2>
          <p>Keep scrolling and the needle sweeps the band. The camera holds still while it does.</p>
        </div></section>
        <section id="reach"><div>
          <h2>Long reach</h2>
          <p>The antenna pulls out as this section arrives, and folds away as it leaves.</p>
        </div></section>
        <section id="power" className="right"><div>
          <h2>Three cells</h2>
          <p>The camera travels around the radio to get here, never through it. The battery door comes off when it arrives.</p>
        </div></section>
        <section id="end"><div>
          <h2>Build your own</h2>
          <p>Five shots and three moving parts make this whole page.</p>
          <p><a href="https://github.com/rajneesh-18/camreel/blob/main/demo/radio/main.tsx">Read the source</a> or <a href="../">see the lens demo</a>.</p>
        </div></section>
      </main>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

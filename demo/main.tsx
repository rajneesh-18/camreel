import { Canvas } from '@react-three/fiber'
import { lazy, StrictMode, Suspense, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import { DoubleSide, Vector2 } from 'three'
import { Reel, ReelCamera, ReelGroup, type Pose, type Shot, type Vec3 } from 'camreel'

// Open the demo with ?debug to try the panel.
const debug = new URLSearchParams(location.search).has('debug')
const ReelDebug = lazy(() => import('camreel/debug').then((m) => ({ default: m.ReelDebug })))

const shots: Shot[] = [
  {
    at: '#intro', position: [-2.2, 1.4, 9], lookAt: [-1.7, 0, 0], fov: 40,
    portrait: { position: [-3, 2, 14.5], lookAt: [0, -2.4, 0] },
  },
  {
    at: '#apart', position: [10, 3.7, 10.5], lookAt: [1.7, 0, -1.3], fov: 45, hold: 0.25,
    portrait: { position: [9, 5, 19], lookAt: [-0.3, -3.6, 0] },
  },
  {
    at: '#iris', position: [-1.6, 0.6, 5.8], lookAt: [-1.2, 0, 0], fov: 38, hold: 0.25,
    portrait: { position: [-2, 1, 11], lookAt: [0, -1.9, 0] },
  },
  {
    at: '#together', position: [-6.5, 1.8, 6], lookAt: [-1.3, 0, -1.4], fov: 40,
    portrait: { position: [-8.5, 2.5, 12], lookAt: [0, -2.4, 0] },
  },
]

/** Slides a part along the lens axis when the lens is apart. */
function apart(z: number, iris: Vec3 = [0, 0, z]): Pose[] {
  return [
    { at: '#intro', position: [0, 0, 0], rotation: [0, 0, 0] },
    { at: '#apart', position: [0, 0, z], rotation: [0, 0, z / 3] },
    { at: '#iris', position: iris, rotation: [0, 0, z / 2] },
    { at: '#together', position: [0, 0, 0], rotation: [0, 0, 0] },
  ]
}

const parts = {
  hood: apart(3.6, [0, 0, 17]),
  front: apart(2.4, [0, 0, 15]),
  focus: apart(1.1, [0, 0, 13]),
  iris: apart(0, [0, 0, 0]),
  rear: apart(-1.5),
  mount: apart(-3),
}

function Ring({ inner, outer, depth, color, metalness = 0.6, roughness = 0.38 }: {
  inner: number; outer: number; depth: number; color: string; metalness?: number; roughness?: number
}) {
  const profile = useMemo(() => {
    const h = depth / 2
    const b = 0.03
    return [
      [inner, -h], [outer - b, -h], [outer, -h + b], [outer, h - b], [outer - b, h], [inner, h], [inner, -h],
    ].map(([x, y]) => new Vector2(x, y))
  }, [inner, outer, depth])
  return (
    <mesh rotation-x={Math.PI / 2}>
      <latheGeometry args={[profile, 96]} />
      <meshStandardMaterial color={color} metalness={metalness} roughness={roughness} side={DoubleSide} flatShading />
    </mesh>
  )
}

function Grip({ radius, depth, count }: { radius: number; depth: number; count: number }) {
  return Array.from({ length: count }, (_, i) => (
    <group key={i} rotation-z={(i / count) * Math.PI * 2}>
      <mesh position-x={radius}>
        <boxGeometry args={[0.07, 0.07, depth]} />
        <meshStandardMaterial color="#1b1f1d" roughness={0.8} />
      </mesh>
    </group>
  ))
}

function Glass({ radius, color }: { radius: number; color: string }) {
  return (
    <mesh scale={[1, 1, 0.22]}>
      <sphereGeometry args={[radius, 64, 32]} />
      <meshPhysicalMaterial color={color} transparent opacity={0.34} roughness={0.04} clearcoat={1} depthWrite={false} />
    </mesh>
  )
}

function Iris({ blades = 9 }) {
  return Array.from({ length: blades }, (_, i) => (
    <group key={i} rotation-z={(i / blades) * Math.PI * 2}>
      <mesh position={[0.92, 0.2, i * 0.006]} rotation={[0.05, 0.05, 0.35]}>
        <boxGeometry args={[0.78, 1.15, 0.01]} />
        <meshStandardMaterial color={i % 2 ? '#8b928d' : '#737a75'} metalness={0.75} roughness={0.35} />
      </mesh>
    </group>
  ))
}

function Lens() {
  return (
    <>
      <ReelGroup poses={parts.hood}><group position-z={1.35}><Ring inner={1.62} outer={1.72} depth={0.7} color="#2b312e" /></group></ReelGroup>
      <ReelGroup poses={parts.front}>
        <group position-z={0.9}>
          <Ring inner={1.38} outer={1.6} depth={0.4} color="#39403c" />
          <Glass radius={1.38} color="#9fc6d8" />
        </group>
      </ReelGroup>
      <ReelGroup poses={parts.focus}>
        <group position-z={0.4}>
          <Ring inner={1.45} outer={1.66} depth={0.75} color="#262b29" />
          <Grip radius={1.68} depth={0.55} count={60} />
        </group>
      </ReelGroup>
      <ReelGroup poses={parts.iris}><Ring inner={1.32} outer={1.5} depth={0.22} color="#f0a040" metalness={0.35} /><Iris /></ReelGroup>
      <ReelGroup poses={parts.rear}>
        <group position-z={-0.5}>
          <Ring inner={1.15} outer={1.6} depth={0.6} color="#343a37" />
          <Glass radius={1.1} color="#d8b98f" />
        </group>
      </ReelGroup>
      <ReelGroup poses={parts.mount}><group position-z={-0.95}><Ring inner={1.05} outer={1.4} depth={0.25} color="#c9cec9" metalness={0.7} roughness={0.3} /></group></ReelGroup>
    </>
  )
}

function App() {
  return (
    <>
      <div className="stage" aria-hidden="true">
        <Canvas frameloop="demand" dpr={[1, 2]}>
          <color attach="background" args={['#101513']} />
          <hemisphereLight args={['#dfe9e4', '#2a2f2c', 2.2]} />
          <directionalLight position={[4, 6, 8]} intensity={4} />
          <directionalLight position={[-7, 2, -3]} intensity={5} color="#ffc27a" />
          <Reel>
            <ReelCamera shots={shots} />
            <Lens />
            {debug && <Suspense fallback={null}><ReelDebug /></Suspense>}
          </Reel>
        </Canvas>
      </div>
      <main>
        <section id="intro"><div>
          <h1>Scroll moves the camera</h1>
          <p>camreel ties React Three Fiber camera shots to the sections of an ordinary web page.</p>
          <code>npm install camreel</code>
          <p className="links"><a href="./radio/">Product page demo</a> <a href="./lighthouse/">Story demo</a> <a href="./plain/">Without React</a> <a href="?debug">Debug panel</a> <a href="https://github.com/rajneesh-18/camreel">GitHub</a></p>
        </div></section>
        <section id="apart" className="right"><div>
          <h2>Shots belong to sections</h2>
          <p>Point a shot at an element. When that element is centred on screen, the camera is there. Change the copy or resize the window and the shots move with it.</p>
          <pre><code>{`{ at: '#apart',\n  position: [10, 3.7, 10.5],\n  lookAt: [1.7, 0, -1.3] }`}</code></pre>
        </div></section>
        <section id="iris"><div>
          <h2>It never overshoots</h2>
          <p>Moves flow through each shot without stopping, and the camera stays within the positions you gave it.</p>
        </div></section>
        <section id="together"><div>
          <h2>The page stays a page</h2>
          <p>Scrolling is native, the text is real HTML, and nothing renders while the page is still. Visitors who prefer reduced motion get cuts instead of moves.</p>
        </div></section>
      </main>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

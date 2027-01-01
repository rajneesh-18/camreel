import { Canvas } from '@react-three/fiber'
import { useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { Color, type MeshStandardMaterial } from 'three'
import { Reel, ReelCamera, ReelGroup, useReelValue, type Pose, type Shot } from 'camreel'
import { ReelDebug } from 'camreel/debug'

// Where the camera is at each section. Use the panel in the corner to find new positions.
const phone = { shift: [0, 0.2] } as const
const shots: Shot[] = [
  { at: '#start', position: [0, 1, 8], lookAt: [0, 0, 0], fov: 40, shift: [0.2, 0], portrait: phone },
  { at: '#turn', position: [6, 3, 4], lookAt: [0, 0, 0], shift: [0.2, 0], hold: 0.3, portrait: phone },
  { at: '#finish', position: [-2, 5, -6], lookAt: [0, 0, 0], shift: [0.2, 0], portrait: phone },
]

// How the model moves.
const poses: Pose[] = [
  { at: '#start', rotation: [0, 0, 0] },
  { at: '#finish', rotation: [Math.PI, Math.PI, 0] },
]

// Any other value: here, a colour.
const colour = [
  { at: '#start', value: new Color('#e4572e').toArray() },
  { at: '#finish', value: new Color('#2e6fe4').toArray() },
]

function Model() {
  const material = useRef<MeshStandardMaterial>(null)
  useReelValue(colour, (value) => { material.current!.color.fromArray(value) })
  return (
    <ReelGroup poses={poses}>
      <mesh>
        <torusKnotGeometry args={[1, 0.34, 160, 32]} />
        <meshStandardMaterial ref={material} roughness={0.35} />
      </mesh>
    </ReelGroup>
  )
}

function App() {
  return (
    <>
      <div className="stage" aria-hidden="true">
        <Canvas frameloop="demand">
          <hemisphereLight args={['#ffffff', '#8890a8', 2]} />
          <directionalLight position={[4, 6, 5]} intensity={3} />
          <Reel>
            <ReelCamera path="orbit" shots={shots} />
            <Model />
            {import.meta.env.DEV && <ReelDebug />}
          </Reel>
        </Canvas>
      </div>
      <main>
        <section id="start"><h2>Scroll down</h2><p>This text is ordinary HTML.</p></section>
        <section id="turn"><h2>The camera follows</h2><p>It holds here for a moment while you read.</p></section>
        <section id="finish"><h2>Make it yours</h2><p>Edit the shots in src/main.tsx.</p></section>
      </main>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)

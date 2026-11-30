import { Canvas } from '@react-three/fiber'
import { Suspense, useEffect, useState } from 'react'
import * as THREE from 'three'
import { About } from './About'
import { Buildings, Labels } from './buildings'
import { CameraDirector, useCamera, VIEWS } from './camera'
import { Controls } from './Controls'
import type { SceneData } from './data'
import { loadScene } from './data'
import { GaugeCard } from './GaugeCard'
import { FOG_COLOR, Scene } from './Scene'

export default function App() {
  const [data, setData] = useState<SceneData | null>(null)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [about, setAbout] = useState(false)
  const flying = useCamera((s) => s.flying)
  const setFlying = useCamera((s) => s.setFlying)
  const flyTo = useCamera((s) => s.flyTo)

  useEffect(() => {
    loadScene(setProgress).then(setData).catch((e) => setError(String(e)))
  }, [])

  return (
    <div className={`app ${flying ? 'is-flying' : ''}`}>
      <div className="sky" />
      {data && (
        <Canvas
          className="canvas"
          dpr={window.innerWidth < 700 ? [1, 1.75] : [1, 2]}
          gl={{ antialias: true, alpha: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' }}
          camera={{ fov: 38, near: 5, far: 90000, position: [3000, 4000, 9000] }}
          onCreated={({ scene, gl }) => {
            scene.fog = new THREE.FogExp2(FOG_COLOR, 0.000052)
            gl.toneMappingExposure = 1.05
          }}
        >
          <hemisphereLight args={['#a9c2e2', '#1b2228', 1.35]} />
          <directionalLight position={[-6000, 5200, 7000]} intensity={2.1} color="#ffe6c8" />
          <Suspense fallback={null}>
            <Scene data={data}>
              <Buildings data={data} />
              <Labels data={data} />
            </Scene>
          </Suspense>
          <CameraDirector data={data} />
        </Canvas>
      )}

      <div className="left-col">
        <header className="title glass">
          <div className="eyebrow">Prototype · Screening-level</div>
          <h1>Coquitlam River</h1>
          <p>How the river spreads as its flow rises — from Coquitlam Dam to the Fraser.</p>
          <div className="title-actions">
            <button className="btn primary" onClick={() => (flying ? setFlying(false) : setFlying(true))} disabled={!data}>
              {flying ? '■ Stop' : '▶ Fly the river'}
            </button>
            <button className="btn" onClick={() => flyTo(VIEWS.home)} disabled={!data} title="Reset view">
              ⌂
            </button>
            <button className="btn" onClick={() => setAbout(true)}>
              About &amp; methods
            </button>
          </div>
        </header>
        {data && <GaugeCard manifest={data.manifest} />}
      </div>

      {data ? (
        <Controls manifest={data.manifest} />
      ) : (
        <div className="loading">
          {error ? (
            <span>Couldn’t load data: {error}</span>
          ) : (
            <>
              <div className="loading-bar">
                <div style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
              <span>Loading terrain and flood layers…</span>
            </>
          )}
        </div>
      )}

      {about && data && <About manifest={data.manifest} onClose={() => setAbout(false)} />}

      <footer className="disclaimer">
        Educational visualization — not an official flood hazard map. For official flood information see the City of
        Coquitlam, City of Port Coquitlam, BC River Forecast Centre and BC Hydro.
      </footer>
    </div>
  )
}

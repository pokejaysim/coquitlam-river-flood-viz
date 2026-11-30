import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { Landmark, SceneData } from './data'
import { useStore } from './store'

/** Low, neutral extrusions of OSM footprints: context only, never per-property information. */
function buildBuildings(d: SceneData): THREE.BufferGeometry {
  const { base, height, counts, xz } = d.buildings
  const nVerts = xz.length / 2
  const pos = new Float32Array(nVerts * 2 * 3)
  const idx: number[] = []
  let v = 0 // vertex offset in xz
  for (let b = 0; b < counts.length; b++) {
    const n = counts[b]
    const y0 = base[b] - 0.5
    const y1 = base[b] + height[b]
    const ring: THREE.Vector2[] = []
    for (let k = 0; k < n; k++) {
      const x = xz[(v + k) * 2] / 2
      const z = xz[(v + k) * 2 + 1] / 2
      ring.push(new THREE.Vector2(x, z))
      pos.set([x, y0, z], (v + k) * 6)
      pos.set([x, y1, z], (v + k) * 6 + 3)
    }
    const bot = (k: number) => (v + k) * 2
    const top = (k: number) => (v + k) * 2 + 1
    // shoelace sign so walls face outward
    let area = 0
    for (let k = 0; k < n; k++) area += ring[k].x * ring[(k + 1) % n].y - ring[(k + 1) % n].x * ring[k].y
    const cw = area > 0
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n
      if (cw) idx.push(bot(k), top(k), bot(k2), bot(k2), top(k), top(k2))
      else idx.push(bot(k), bot(k2), top(k), bot(k2), top(k2), top(k))
    }
    const tris = THREE.ShapeUtils.triangulateShape(ring, [])
    for (const [a, b2, c] of tris) {
      if (cw) idx.push(top(a), top(c), top(b2))
      else idx.push(top(a), top(b2), top(c))
    }
    v += n
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1))
  g.computeBoundingSphere()
  return g
}

export function Buildings({ data }: { data: SceneData }) {
  const show = useStore((s) => s.layers.buildings)
  const geo = useMemo(() => buildBuildings(data), [data])
  const mat = useMemo(
    () => new THREE.MeshLambertMaterial({ color: '#7d8996', flatShading: true, side: THREE.DoubleSide }),
    [],
  )
  return <mesh geometry={geo} material={mat} visible={show} renderOrder={0} />
}

const ICON: Record<Landmark['kind'], string> = {
  dam: '◆',
  gauge: '◉',
  road: '═',
  park: '❋',
  confluence: '◎',
  place: '•',
}

const FADE_NEAR = 10500
const FADE_FAR = 16000

export function Labels({ data }: { data: SceneData }) {
  const show = useStore((s) => s.layers.labels)
  const refs = useRef<(HTMLDivElement | null)[]>([])
  const groupRef = useRef<THREE.Group>(null)
  const tmp = useMemo(() => new THREE.Vector3(), [])
  // fade labels with distance so far-away ones don't pile up on the horizon
  useFrame(({ camera }) => {
    if (!groupRef.current) return
    data.manifest.landmarks.forEach((m, i) => {
      const el = refs.current[i]
      if (!el) return
      tmp.set(m.x, m.y, m.z).applyMatrix4(groupRef.current!.matrixWorld)
      const d = camera.position.distanceTo(tmp)
      const o = 1 - THREE.MathUtils.smoothstep(d, FADE_NEAR, FADE_FAR)
      el.style.opacity = o.toFixed(2)
      el.style.visibility = o < 0.02 ? 'hidden' : 'visible'
    })
  })
  if (!show) return null
  return (
    <group ref={groupRef}>
      {data.manifest.landmarks.map((m, i) => (
        <Html key={m.name} position={[m.x, m.y + 18, m.z]} center zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
          <div className={`label label-${m.kind}`} ref={(el) => { refs.current[i] = el }}>
            <span className="label-icon">{ICON[m.kind]}</span>
            {m.name}
          </div>
        </Html>
      ))}
    </group>
  )
}

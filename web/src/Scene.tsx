import { OrbitControls } from '@react-three/drei'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { SceneData } from './data'
import { textureUrl } from './data'
import { layerFor } from './flow'
import { buildSkirt, buildTerrain, buildWater } from './geometry'
import { createBehindMaterial, Dikes } from './overlays'
import { useStore } from './store'
import { createWaterMaterial } from './waterMaterial'

export const FOG_COLOR = '#0e1621'
const isMobile = typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) < 700

export function Scene({ data }: { data: SceneData }) {
  const group = useRef<THREE.Group>(null)
  const m = data.manifest
  const stride = isMobile ? 4 : 2

  const terrainGeo = useMemo(() => buildTerrain(data, stride), [data, stride])
  const skirtGeo = useMemo(() => buildSkirt(data, stride, m.terrain.zmin - 60), [data, stride, m])
  const waterGeo = useMemo(() => buildWater(data, stride / 2), [data, stride])

  const [ground, rem] = useLoader(THREE.TextureLoader, [textureUrl(m.textures.ground), textureUrl(m.textures.rem)])
  useMemo(() => {
    for (const t of [ground, rem]) {
      t.colorSpace = THREE.SRGBColorSpace
      t.flipY = false
      t.anisotropy = 8
      t.needsUpdate = true
    }
  }, [ground, rem])

  const [waterMat, behindMat] = useMemo(() => {
    const { rows, cols } = m.depth.crop
    const tex = new THREE.DataArrayTexture(data.depth, cols, rows, m.depth.steps.length)
    tex.format = THREE.RedFormat
    tex.type = THREE.UnsignedByteType
    tex.minFilter = tex.magFilter = THREE.NearestFilter
    tex.unpackAlignment = 1
    tex.needsUpdate = true
    return [createWaterMaterial(tex, m.depth.steps.length, m.depth.min, m.depth.scale), createBehindMaterial(tex, data)]
  }, [data, m])

  const terrainMat = useMemo(
    () => new THREE.MeshStandardMaterial({ map: ground, roughness: 0.96, metalness: 0 }),
    [ground],
  )
  const remView = useStore((s) => s.remView)
  useEffect(() => {
    terrainMat.map = remView ? rem : ground
    terrainMat.needsUpdate = true
  }, [remView, terrainMat, ground, rem])

  const skirtMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: `attribute float aShade; varying float vS;
          #include <common>
          #include <logdepthbuf_pars_vertex>
          void main(){ vS = aShade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
          #include <logdepthbuf_vertex>
          }`,
        fragmentShader: `varying float vS;
          #include <common>
          #include <logdepthbuf_pars_fragment>
          void main(){
          #include <logdepthbuf_fragment>
          gl_FragColor = vec4(mix(vec3(0.02,0.03,0.05), vec3(0.11,0.14,0.17), vS), 1.0); }`,
      }),
    [],
  )

  // ease the rendered flow toward the slider; ease vertical exaggeration
  useFrame((state, dt) => {
    const s = useStore.getState()
    const k = 1 - Math.exp(-dt * 2.0)
    let q = s.displayQ + (s.targetQ - s.displayQ) * k
    if (Math.abs(s.targetQ - q) < 0.05) q = s.targetQ
    if (q !== s.displayQ) s.setDisplayQ(q)
    document.body.dataset.settled = q === s.targetQ ? '1' : '0' // used by scripts/shot.mjs
    const layer = layerFor(q)
    waterMat.uniforms.uLayer.value = layer
    waterMat.uniforms.uTime.value = state.clock.elapsedTime
    behindMat.uniforms.uLayer.value = layer
    behindMat.uniforms.uTime.value = state.clock.elapsedTime
    if (group.current) {
      const sy = group.current.scale.y
      group.current.scale.y = sy + (s.exaggeration - sy) * (1 - Math.exp(-dt * 3))
    }
  })

  return (
    <group ref={group} scale={[1, 2, 1]}>
      <mesh geometry={terrainGeo} material={terrainMat} />
      <mesh geometry={skirtGeo} material={skirtMat} />
      <mesh geometry={waterGeo} material={behindMat} renderOrder={1} frustumCulled={false} />
      <mesh geometry={waterGeo} material={waterMat} renderOrder={2} frustumCulled={false} />
      <Dikes data={data} />
    </group>
  )
}

/** Initial camera: looking north up the lower river from above the Fraser. */
export function CameraRig({ data }: { data: SceneData }) {
  const { camera } = useThree()
  const target = useMemo(() => {
    const cl = data.manifest.centreline
    const g = cl.reduce((a, b) => (Math.abs(b[3] - 14500) < Math.abs(a[3] - 14500) ? b : a))
    return new THREE.Vector3(g[0], 0, g[2])
  }, [data])
  useEffect(() => {
    camera.position.set(target.x + 3600, 4600, target.z + 7600)
    camera.lookAt(target)
  }, [camera, target])
  return (
    <OrbitControls
      makeDefault
      target={target}
      enableDamping
      dampingFactor={0.08}
      maxPolarAngle={1.36}
      minDistance={250}
      maxDistance={28000}
      screenSpacePanning={false}
    />
  )
}

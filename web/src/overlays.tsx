import { Line } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { Line2 } from 'three-stdlib'
import type { Dike, SceneData } from './data'
import { layerFor } from './flow'
import { useStore } from './store'

// ---------------------------------------------------------------- dikes coloured by freeboard
const C_SAFE = new THREE.Color('#5fe3a1')
const C_WARN = new THREE.Color('#ffc14d')
const C_OVER = new THREE.Color('#ff4d5e')
const C_OTHER = new THREE.Color('#9aa7b4')

export function freeboardColor(fb: number | null, out: THREE.Color): THREE.Color {
  if (fb === null || Number.isNaN(fb)) return out.copy(C_OTHER)
  if (fb <= 0) return out.copy(C_OVER)
  if (fb < 0.6) return out.copy(C_WARN).lerp(C_OVER, 1 - fb / 0.6)
  if (fb < 1.5) return out.copy(C_SAFE).lerp(C_WARN, 1 - (fb - 0.6) / 0.9)
  return out.copy(C_SAFE)
}

function DikePart({ dike, a, b }: { dike: Dike; a: number; b: number }) {
  const ref = useRef<Line2>(null)
  const last = useRef(-1)
  const points = useMemo(
    () => dike.pts.slice(a, b).map(([x, y, z]) => new THREE.Vector3(x, y + 0.8, z)),
    [dike, a, b],
  )
  const init = useMemo(() => points.map(() => [0.6, 0.65, 0.7] as [number, number, number]), [points])
  const tmp = useMemo(() => new THREE.Color(), [])
  useFrame(() => {
    const layer = layerFor(useStore.getState().displayQ)
    if (Math.abs(layer - last.current) < 0.01 || !ref.current) return
    last.current = layer
    const l0 = Math.floor(layer)
    const l1 = Math.min(l0 + 1, (dike.freeboard?.length ?? 1) - 1)
    const t = layer - l0
    const cols: number[] = []
    for (let i = a; i < b; i++) {
      let fb: number | null = null
      if (dike.freeboard) {
        const f0 = dike.freeboard[l0][i]
        const f1 = dike.freeboard[l1][i]
        fb = f0 === null || f1 === null ? null : f0 + (f1 - f0) * t
      }
      freeboardColor(fb, tmp)
      cols.push(tmp.r, tmp.g, tmp.b)
    }
    ref.current.geometry.setColors(cols)
  })
  if (points.length < 2) return null
  return (
    <Line
      ref={ref}
      points={points}
      vertexColors={init}
      lineWidth={dike.coquitlam ? 3.2 : 2}
      transparent
      opacity={dike.coquitlam ? 1 : 0.55}
      depthTest
      renderOrder={4}
    />
  )
}

export function Dikes({ data }: { data: SceneData }) {
  const show = useStore((s) => s.layers.dikes)
  if (!show) return null
  return (
    <group>
      {data.dikes.map((d, i) => d.parts.map(([a, b], j) => <DikePart key={`${i}-${j}`} dike={d} a={a} b={b} />))}
    </group>
  )
}

// ---------------------------------------------------------------- potential ponding behind overtopped dikes
const behindVertex = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uDepth;
uniform sampler2D uBehind;
uniform float uLayer;
uniform float uMaxLayer;
uniform float uDepthMin;
uniform float uDepthScale;
attribute vec2 aCell;
varying float vShow;
varying vec3 vWorld;
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
void main() {
  ivec2 cell = ivec2(aCell);
  float first = texelFetch(uBehind, cell, 0).r * 255.0;
  float l0 = floor(uLayer);
  float l1 = min(l0 + 1.0, uMaxLayer);
  float d0 = texelFetch(uDepth, ivec3(cell, int(l0)), 0).r * 255.0 * uDepthScale + uDepthMin;
  float d1 = texelFetch(uDepth, ivec3(cell, int(l1)), 0).r * 255.0 * uDepthScale + uDepthMin;
  float riverDepth = mix(d0, d1, uLayer - l0);
  float on = first > 254.0 ? 0.0 : clamp(uLayer - first + 1.0, 0.0, 1.0);
  vShow = on * (1.0 - smoothstep(-0.2, 0.05, riverDepth));
  vec3 p = position;
  p.y += 0.6;
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}
`
const behindFragment = /* glsl */ `
uniform float uTime;
varying float vShow;
varying vec3 vWorld;
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  if (vShow < 0.02) discard;
  float stripe = step(0.5, fract((vWorld.x + vWorld.z) / 38.0 + uTime * 0.04));
  vec3 col = mix(vec3(1.0, 0.62, 0.18), vec3(1.0, 0.78, 0.35), stripe);
  float alpha = (0.32 + 0.18 * stripe) * vShow;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

export function createBehindMaterial(depthTex: THREE.DataArrayTexture, data: SceneData) {
  const { rows, cols } = data.manifest.depth.crop
  const tex = new THREE.DataTexture(data.behindFirst, cols, rows, THREE.RedFormat, THREE.UnsignedByteType)
  tex.unpackAlignment = 1
  tex.minFilter = tex.magFilter = THREE.NearestFilter
  tex.needsUpdate = true
  return new THREE.ShaderMaterial({
    vertexShader: behindVertex,
    fragmentShader: behindFragment,
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uDepth: { value: depthTex },
      uBehind: { value: tex },
      uLayer: { value: 0 },
      uMaxLayer: { value: data.manifest.depth.steps.length - 1 },
      uDepthMin: { value: data.manifest.depth.min },
      uDepthScale: { value: data.manifest.depth.scale },
      uTime: { value: 0 },
    },
  })
}

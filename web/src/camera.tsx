import { OrbitControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { create } from 'zustand'
import type { SceneData } from './data'
import { useStore } from './store'

/** A camera view: look at a point on the river (by chainage from the dam) from a distance/azimuth/elevation. */
export interface View {
  station: number // m downstream of the dam
  dist: number // m from target
  az: number // degrees, 0 = camera south of target looking north, 90 = camera east looking west
  el: number // degrees above horizon
}

export const VIEWS = {
  home: { station: 14200, dist: 9800, az: 25, el: 32 },
  gauge: { station: 11800, dist: 3200, az: 35, el: 38 },
  lower: { station: 15400, dist: 3600, az: 20, el: 40 },
  colony: { station: 15800, dist: 5200, az: 10, el: 42 },
  wide: { station: 15000, dist: 7600, az: 40, el: 40 },
} satisfies Record<string, View>

interface CamState {
  pending: View | null
  flying: boolean
  flyTo: (v: View) => void
  setFlying: (f: boolean) => void
}

export const useCamera = create<CamState>((set) => ({
  pending: null,
  flying: false,
  flyTo: (v) => set({ pending: v, flying: false }),
  setFlying: (flying) => set({ flying, pending: null }),
}))

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

export function CameraDirector({ data }: { data: SceneData }) {
  const { camera } = useThree()
  const controls = useRef<OrbitControlsImpl>(null)
  const cl = data.manifest.centreline

  // river points (scene coords, unexaggerated elevation)
  const river = useMemo(() => cl.map(([x, y, z, s]) => ({ p: new THREE.Vector3(x, y, z), s })), [cl])
  const pointAt = (station: number, ex: number) => {
    let i = river.findIndex((r) => r.s >= station)
    if (i < 0) i = river.length - 1
    const p = river[i].p.clone()
    p.y *= ex
    return p
  }
  const viewToPose = (v: View, ex: number) => {
    const target = pointAt(v.station, ex)
    const az = THREE.MathUtils.degToRad(v.az)
    const el = THREE.MathUtils.degToRad(v.el)
    const pos = target
      .clone()
      .add(new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(v.dist))
    return { pos, target }
  }

  // tween state
  const tween = useRef<{ p0: THREE.Vector3; t0: THREE.Vector3; p1: THREE.Vector3; t1: THREE.Vector3; k: number; dur: number } | null>(null)
  const fly = useRef<{ curve: THREE.CatmullRomCurve3; look: THREE.CatmullRomCurve3; k: number; dur: number } | null>(null)

  // initial pose
  useEffect(() => {
    const { pos, target } = viewToPose(VIEWS.home, useStore.getState().exaggeration)
    camera.position.copy(pos)
    controls.current?.target.copy(target)
    controls.current?.update()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // react to fly requests
  useEffect(
    () =>
      useCamera.subscribe((s, prev) => {
        const ctl = controls.current
        if (!ctl) return
        const ex = useStore.getState().exaggeration
        if (s.pending && s.pending !== prev.pending) {
          fly.current = null
          const { pos, target } = viewToPose(s.pending, ex)
          tween.current = { p0: camera.position.clone(), t0: ctl.target.clone(), p1: pos, t1: target, k: 0, dur: 2.4 }
        }
        if (s.flying && !prev.flying) {
          tween.current = null
          // camera path: above and slightly west of the river, looking ~700 m downstream
          const pts: THREE.Vector3[] = []
          const looks: THREE.Vector3[] = []
          const start = 600
          const end = river[river.length - 1].s - 200
          for (let st = start; st <= end; st += 350) {
            const p = pointAt(st, ex)
            const ahead = pointAt(Math.min(st + 900, end + 200), ex)
            const dir = ahead.clone().sub(p).setY(0).normalize()
            const side = new THREE.Vector3(-dir.z, 0, dir.x)
            pts.push(p.clone().addScaledVector(dir, -900).addScaledVector(side, 220).add(new THREE.Vector3(0, 420 + 110 * ex, 0)))
            looks.push(ahead)
          }
          const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal')
          const look = new THREE.CatmullRomCurve3(looks, false, 'centripetal')
          // first glide from the current pose to the path start
          tween.current = {
            p0: camera.position.clone(),
            t0: ctl.target.clone(),
            p1: curve.getPoint(0),
            t1: look.getPoint(0),
            k: 0,
            dur: 2.2,
          }
          fly.current = { curve, look, k: 0, dur: Math.max(30, (end - start) / 380) }
        }
        if (!s.flying && prev.flying) fly.current = null
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [camera, river],
  )

  useFrame((_, dt) => {
    const ctl = controls.current
    if (!ctl) return
    if (tween.current) {
      const tw = tween.current
      tw.k = Math.min(1, tw.k + dt / tw.dur)
      const e = ease(tw.k)
      camera.position.lerpVectors(tw.p0, tw.p1, e)
      ctl.target.lerpVectors(tw.t0, tw.t1, e)
      if (tw.k >= 1) tween.current = null
      ctl.update()
      return
    }
    if (fly.current) {
      const f = fly.current
      f.k = Math.min(1, f.k + dt / f.dur)
      // gentle ease at both ends, constant speed in between
      const u = f.k < 0.06 ? (f.k / 0.06) ** 2 * 0.03 : f.k > 0.94 ? 1 - ((1 - f.k) / 0.06) ** 2 * 0.03 : 0.03 + ((f.k - 0.06) / 0.88) * 0.94
      // index-parameterised (not arc-length) so camera and look-at stay at the same river station
      camera.position.copy(f.curve.getPoint(u))
      ctl.target.copy(f.look.getPoint(u))
      ctl.update()
      if (f.k >= 1) {
        fly.current = null
        useCamera.getState().setFlying(false)
      }
    }
  })

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      maxPolarAngle={1.38}
      minDistance={200}
      maxDistance={30000}
      screenSpacePanning={false}
      onStart={() => {
        // any user interaction cancels an automatic camera move
        tween.current = null
        if (useCamera.getState().flying) useCamera.getState().setFlying(false)
      }}
    />
  )
}

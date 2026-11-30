import * as THREE from 'three'
import type { SceneData } from './data'

/** Scene coordinates for 5 m grid cell (row, col): metres from grid centre, +x east, +z south. */
export function cellToScene(m: SceneData['manifest'], row: number, col: number): [number, number] {
  const { width: W, height: H, res } = m.grid
  return [(col + 0.5) * res - (W * res) / 2, (row + 0.5) * res - (H * res) / 2]
}

/** Terrain surface from the 5 m heightmap, sampling every `s` cells. */
export function buildTerrain(d: SceneData, s: number): THREE.BufferGeometry {
  const { width: W, height: H } = d.manifest.grid
  const cols = Math.floor((W - 1) / s) + 1
  const rows = Math.floor((H - 1) / s) + 1
  const pos = new Float32Array(cols * rows * 3)
  const uv = new Float32Array(cols * rows * 2)
  let k = 0
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++, k++) {
      const [x, z] = cellToScene(d.manifest, r * s, c * s)
      pos[k * 3] = x
      pos[k * 3 + 1] = d.heights[r * s * W + c * s]
      pos[k * 3 + 2] = z
      uv[k * 2] = (c * s + 0.5) / W
      uv[k * 2 + 1] = (r * s + 0.5) / H
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setIndex(new THREE.BufferAttribute(gridIndex(cols, rows), 1))
  g.computeVertexNormals()
  g.computeBoundingSphere()
  return g
}

function gridIndex(cols: number, rows: number): Uint32Array {
  const idx = new Uint32Array((cols - 1) * (rows - 1) * 6)
  let k = 0
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c
      const b = a + 1
      const dd = a + cols
      const e = dd + 1
      idx[k++] = a; idx[k++] = dd; idx[k++] = b
      idx[k++] = b; idx[k++] = dd; idx[k++] = e
    }
  }
  return idx
}

/** Vertical walls around the terrain edge so the model reads as a cut-out block. */
export function buildSkirt(d: SceneData, s: number, base: number): THREE.BufferGeometry {
  const { width: W, height: H } = d.manifest.grid
  const cols = Math.floor((W - 1) / s) + 1
  const rows = Math.floor((H - 1) / s) + 1
  const edge: [number, number][] = []
  for (let c = 0; c < cols; c++) edge.push([0, c * s])
  for (let r = 1; r < rows; r++) edge.push([r * s, (cols - 1) * s])
  for (let c = cols - 2; c >= 0; c--) edge.push([(rows - 1) * s, c * s])
  for (let r = rows - 2; r >= 0; r--) edge.push([r * s, 0])
  const pos = new Float32Array(edge.length * 2 * 3)
  const shade = new Float32Array(edge.length * 2)
  edge.forEach(([r, c], i) => {
    const [x, z] = cellToScene(d.manifest, r, c)
    const y = d.heights[r * W + c]
    pos.set([x, y, z, x, base, z], i * 6)
    shade[i * 2] = 1
    shade[i * 2 + 1] = 0
  })
  const idx: number[] = []
  for (let i = 0; i < edge.length - 1; i++) {
    const a = i * 2, b = a + 1, c = a + 2, e = a + 3
    idx.push(a, c, b, b, c, e)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('aShade', new THREE.BufferAttribute(shade, 1))
  g.setIndex(idx)
  return g
}

/**
 * Water surface over the cropped flood corridor. Vertices sit exactly on terrain vertices
 * (same 5 m grid sampling), so the shoreline is where the interpolated signed depth crosses 0.
 * `ws` = water stride in 10 m depth texels (1 on desktop, 2 on mobile).
 */
export function buildWater(d: SceneData, ws: number): THREE.BufferGeometry {
  const m = d.manifest
  const { width: W } = m.grid
  const { row0, col0, rows, cols } = m.depth.crop
  const st = m.depth.stride
  const js: number[] = []
  const is: number[] = []
  for (let j = (ws - (row0 % ws)) % ws; j < rows; j += ws) js.push(j)
  for (let i = (ws - (col0 % ws)) % ws; i < cols; i += ws) is.push(i)
  const nr = js.length
  const nc = is.length
  const pos = new Float32Array(nr * nc * 3)
  const cell = new Float32Array(nr * nc * 2)
  let k = 0
  for (const j of js) {
    for (const i of is) {
      const r5 = (row0 + j) * st
      const c5 = (col0 + i) * st
      const [x, z] = cellToScene(m, r5, c5)
      pos[k * 3] = x
      pos[k * 3 + 1] = d.heights[r5 * W + c5]
      pos[k * 3 + 2] = z
      cell[k * 2] = i
      cell[k * 2 + 1] = j
      k++
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('aCell', new THREE.BufferAttribute(cell, 2))
  g.setIndex(new THREE.BufferAttribute(gridIndex(nc, nr), 1))
  g.computeBoundingSphere()
  // depth can lift the surface a few metres; widen bounds so it never gets frustum-culled
  g.boundingSphere!.radius += 50
  return g
}

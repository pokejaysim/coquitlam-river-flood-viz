// Loads the pipeline outputs from public/data and decodes them into typed arrays.

export interface Stat {
  q: number
  flooded_km2: number
  buildings: number
  gauge_stage_m: number
  max_depth_m: number
}

export interface Threshold {
  q: number
  label: string
  source: string
}

export interface Manifest {
  crs: string
  vertical_datum: string
  grid: { width: number; height: number; res: number; origin_utm: [number, number]; centre_utm: [number, number] }
  terrain: { file: string; zmin: number; zmax: number }
  textures: { ground: string; rem: string }
  depth: {
    files: string[]
    channels_per_file: number
    steps: number[]
    stride: number
    crop: { row0: number; col0: number; rows: number; cols: number }
    min: number
    scale: number
  }
  stats: Stat[]
  thresholds: Threshold[]
  gauge: { id: string; lonlat: [number, number]; station_m: number }
  centreline: [number, number, number, number][]
  assumptions: Record<string, number>
}

export interface SceneData {
  manifest: Manifest
  heights: Float32Array // 5 m grid, row-major, north row first
  depth: Uint8Array // layers x rows x cols (cropped 10 m grid)
}

const BASE = `${import.meta.env.BASE_URL}data/`

async function pixels(url: string): Promise<{ data: Uint8ClampedArray; w: number; h: number }> {
  const blob = await (await fetch(url)).blob()
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const canvas = new OffscreenCanvas(bmp.width, bmp.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bmp, 0, 0)
  const img = ctx.getImageData(0, 0, bmp.width, bmp.height)
  return { data: img.data, w: bmp.width, h: bmp.height }
}

export async function loadScene(onProgress?: (f: number) => void): Promise<SceneData> {
  const manifest: Manifest = await (await fetch(`${BASE}manifest.json`)).json()
  const total = 1 + manifest.depth.files.length
  let done = 0
  const tick = () => onProgress?.(++done / total)

  const heightP = pixels(BASE + manifest.terrain.file).then(({ data, w, h }) => {
    const { zmin, zmax } = manifest.terrain
    const k = (zmax - zmin) / 65535
    const out = new Float32Array(w * h)
    for (let i = 0; i < w * h; i++) out[i] = (data[i * 4] * 256 + data[i * 4 + 1]) * k + zmin
    tick()
    return out
  })

  const { rows, cols } = manifest.depth.crop
  const layers = manifest.depth.steps.length
  const depth = new Uint8Array(layers * rows * cols)
  const depthP = Promise.all(
    manifest.depth.files.map((f, fi) =>
      pixels(BASE + f).then(({ data }) => {
        for (let c = 0; c < 3; c++) {
          const layer = fi * 3 + c
          if (layer >= layers) break
          const off = layer * rows * cols
          for (let i = 0; i < rows * cols; i++) depth[off + i] = data[i * 4 + c]
        }
        tick()
      }),
    ),
  )
  const [heights] = await Promise.all([heightP, depthP])
  return { manifest, heights, depth }
}

export const textureUrl = (name: string) => BASE + name

/** Interpolated stats for an arbitrary flow. */
export function statsAt(m: Manifest, q: number): Stat {
  const s = m.stats
  if (q <= s[0].q) return s[0]
  if (q >= s[s.length - 1].q) return s[s.length - 1]
  const i = s.findIndex((x) => x.q > q) - 1
  const t = (q - s[i].q) / (s[i + 1].q - s[i].q)
  const lerp = (a: number, b: number) => a + (b - a) * t
  return {
    q,
    flooded_km2: lerp(s[i].flooded_km2, s[i + 1].flooded_km2),
    buildings: Math.round(lerp(s[i].buildings, s[i + 1].buildings)),
    gauge_stage_m: lerp(s[i].gauge_stage_m, s[i + 1].gauge_stage_m),
    max_depth_m: lerp(s[i].max_depth_m, s[i + 1].max_depth_m),
  }
}

import { useEffect, useState } from 'react'

// Water Survey of Canada real-time data for 08MH002 via ECCC GeoMet (OGC API, OGL-Canada).
// If the browser can't reach it (CORS, outage, rate limit), set VITE_GAUGE_PROXY to a proxy that forwards
// the same query string, e.g. the Cloudflare Worker in /proxy.
const DIRECT = 'https://api.weather.gc.ca/collections/hydrometric-realtime/items'
const BASE = (import.meta.env.VITE_GAUGE_PROXY as string | undefined) || DIRECT
const QUERY = '?STATION_NUMBER=08MH002&f=json&limit=300&sortby=-DATETIME&properties=DATETIME,DISCHARGE,LEVEL'
const REFRESH_MS = 5 * 60 * 1000
const RETRY_MS = 60 * 1000 // after a failure (e.g. GeoMet rate limit, which also strips CORS headers)

export interface GaugeReading {
  q: number // m³/s, provisional
  time: Date
  trend: 'rising' | 'falling' | 'steady'
  dq1h: number | null
  series: { t: number; q: number }[] // last ~24 h, oldest first
}

export type GaugeState =
  | { status: 'loading' }
  | { status: 'ok'; reading: GaugeReading; fetched: Date }
  | { status: 'error'; message: string; last?: GaugeReading }

interface Feature {
  properties: { DATETIME: string; DISCHARGE: number | null; LEVEL: number | null }
}

function parse(features: Feature[]): GaugeReading | null {
  const pts = features
    .map((f) => ({ t: Date.parse(f.properties.DATETIME), q: f.properties.DISCHARGE }))
    .filter((p): p is { t: number; q: number } => p.q !== null && Number.isFinite(p.t))
    .sort((a, b) => a.t - b.t)
  if (!pts.length) return null
  const last = pts[pts.length - 1]
  const hourAgo = [...pts].reverse().find((p) => p.t <= last.t - 55 * 60 * 1000)
  const dq1h = hourAgo ? last.q - hourAgo.q : null
  const rel = dq1h !== null ? dq1h / Math.max(last.q, 1) : 0
  return {
    q: last.q,
    time: new Date(last.t),
    dq1h,
    trend: rel > 0.02 ? 'rising' : rel < -0.02 ? 'falling' : 'steady',
    series: pts.filter((p) => p.t >= last.t - 24 * 3600 * 1000),
  }
}

export function useGauge(): GaugeState {
  const [state, setState] = useState<GaugeState>({ status: 'loading' })
  useEffect(() => {
    let alive = true
    let last: GaugeReading | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = async () => {
      let ok = false
      try {
        const r = await fetch(BASE + QUERY, { cache: 'no-store' })
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        const reading = parse((await r.json()).features ?? [])
        if (!reading) throw new Error('no recent discharge values')
        last = reading
        ok = true
        if (alive) setState({ status: 'ok', reading, fetched: new Date() })
      } catch (e) {
        const msg = e instanceof TypeError ? 'network or rate limit' : e instanceof Error ? e.message : String(e)
        if (alive) setState({ status: 'error', message: msg, last })
      }
      if (alive) timer = setTimeout(load, ok ? REFRESH_MS : RETRY_MS)
    }
    load()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [])
  return state
}

import type { Manifest } from './data'
import { useGauge } from './gauge'
import { Q_MAX, useStore } from './store'

const CAPACITY = 400
const pct = (q: number) => `${Math.min(100, (q / Q_MAX) * 100)}%`

function ago(d: Date) {
  const m = Math.round((Date.now() - d.getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`
}

function Sparkline({ series }: { series: { t: number; q: number }[] }) {
  if (series.length < 2) return null
  const t0 = series[0].t
  const t1 = series[series.length - 1].t
  const qMax = Math.max(...series.map((p) => p.q), 1)
  const qMin = Math.min(...series.map((p) => p.q))
  const span = Math.max(qMax - qMin, qMax * 0.15)
  const d = series
    .map((p, i) => `${i ? 'L' : 'M'}${(((p.t - t0) / (t1 - t0 || 1)) * 100).toFixed(2)},${(28 - ((p.q - qMin) / span) * 24).toFixed(2)}`)
    .join(' ')
  return (
    <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden>
      <path d={d} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function GaugeCard({ manifest }: { manifest: Manifest }) {
  const g = useGauge()
  const setTargetQ = useStore((s) => s.setTargetQ)
  const reading = g.status === 'ok' ? g.reading : g.status === 'error' ? g.last : undefined
  const arrow = reading ? { rising: '↑', falling: '↓', steady: '→' }[reading.trend] : ''

  return (
    <section className="gauge glass" aria-label="Live gauge">
      <div className="gauge-head">
        <span className={`live-dot ${g.status === 'ok' ? 'on' : ''}`} />
        <span className="eyebrow">How close are we?</span>
      </div>
      {reading ? (
        <>
          <div className="gauge-value">
            <span className="gauge-q">{reading.q.toFixed(0)}</span>
            <span className="gauge-unit">m³/s</span>
            <span className={`trend trend-${reading.trend}`} title={reading.dq1h !== null ? `${reading.dq1h >= 0 ? '+' : ''}${reading.dq1h.toFixed(1)} m³/s in the last hour` : ''}>
              {arrow} {reading.trend}
            </span>
          </div>
          <div className="gauge-sub">
            08MH002 · Coquitlam R. at Port Coquitlam · {ago(reading.time)}
            <span className="gauge-time">
              {' '}({reading.time.toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })})
            </span>
          </div>
          <Sparkline series={reading.series} />
          <div className="gauge-bar">
            <div className="gauge-fill" style={{ width: pct(reading.q) }} />
            {manifest.thresholds.map((t) => (
              <i key={t.q} style={{ left: pct(t.q) }} title={`${t.q} m³/s — ${t.label}`} />
            ))}
            <b style={{ left: pct(reading.q) }} />
          </div>
          <div className="gauge-cap">
            <span>
              <strong>{Math.round((reading.q / CAPACITY) * 100)}%</strong> of est. present-day dike capacity (~{CAPACITY} m³/s)
            </span>
            <button className="link" onClick={() => setTargetQ(Math.round(reading.q))}>
              Show this flow
            </button>
          </div>
          {g.status === 'error' && <div className="gauge-note">Couldn’t refresh ({g.message}); showing last reading.</div>}
        </>
      ) : g.status !== 'error' ? (
        <div className="gauge-sub">Fetching live flow from Water Survey of Canada…</div>
      ) : (
        <div className="gauge-sub">
          Live data unavailable right now ({g.message}).{' '}
          <a href="https://wateroffice.ec.gc.ca/report/real_time_e.html?stn=08MH002" target="_blank" rel="noreferrer">
            Open 08MH002 on Water Office ↗
          </a>
        </div>
      )}
      <div className="gauge-foot">Provisional real-time data · refreshes every 5 min</div>
    </section>
  )
}

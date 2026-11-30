import type { Manifest } from './data'
import { statsAt } from './data'
import { Q_MAX, Q_MIN, useStore } from './store'

const pct = (q: number) => ((q - Q_MIN) / (Q_MAX - Q_MIN)) * 100
const LABELLED = new Set([140, 228, 400, 573])

export function Controls({ manifest }: { manifest: Manifest }) {
  const targetQ = useStore((s) => s.targetQ)
  const displayQ = useStore((s) => s.displayQ)
  const setTargetQ = useStore((s) => s.setTargetQ)
  const ex = useStore((s) => s.exaggeration)
  const setEx = useStore((s) => s.setExaggeration)
  const remView = useStore((s) => s.remView)
  const setRemView = useStore((s) => s.setRemView)
  const st = statsAt(manifest, displayQ)
  const nearest = manifest.thresholds.reduce((a, b) => (Math.abs(b.q - targetQ) < Math.abs(a.q - targetQ) ? b : a))
  const onThreshold = Math.abs(nearest.q - targetQ) <= 3

  return (
    <aside className="panel glass">
      <div className="flow-readout">
        <span className="flow-value">{Math.round(displayQ)}</span>
        <span className="flow-unit">m³/s</span>
      </div>
      <div className="flow-caption">{onThreshold ? nearest.label : 'Flow at gauge 08MH002 (Port Coquitlam)'}</div>

      <div className="slider">
        <input
          type="range"
          min={Q_MIN}
          max={Q_MAX}
          step={1}
          value={targetQ}
          onChange={(e) => setTargetQ(Number(e.target.value))}
          aria-label="River flow in cubic metres per second"
          style={{ ['--fill' as string]: `${pct(targetQ)}%` }}
        />
        <div className="ticks">
          {manifest.thresholds.map((t) => (
            <button
              key={t.q}
              className={`tick ${LABELLED.has(t.q) ? 'labelled' : ''}`}
              style={{ left: `${pct(t.q)}%` }}
              title={`${t.q} m³/s — ${t.label}`}
              onClick={() => setTargetQ(t.q)}
            >
              <i />
              {LABELLED.has(t.q) && <span>{t.q}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="stats">
        <div>
          <div className="stat-value">{st.flooded_km2.toFixed(2)}</div>
          <div className="stat-label">km² wet outside the channel</div>
        </div>
        <div>
          <div className="stat-value">{st.buildings > 0 ? `~${st.buildings}` : '0'}</div>
          <div className="stat-label">buildings in wet area (corridor total)</div>
        </div>
      </div>

      <div className="row">
        <span className="row-label">Vertical exaggeration</span>
        <div className="segmented">
          {([1, 2, 4] as const).map((v) => (
            <button key={v} className={ex === v ? 'on' : ''} onClick={() => setEx(v)}>
              {v}×
            </button>
          ))}
        </div>
      </div>
      <div className="row">
        <span className="row-label">Relative elevation view</span>
        <button className={`switch ${remView ? 'on' : ''}`} onClick={() => setRemView(!remView)} aria-pressed={remView}>
          <i />
        </button>
      </div>
    </aside>
  )
}

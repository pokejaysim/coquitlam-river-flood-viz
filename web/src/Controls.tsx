import { useState } from 'react'
import { useCamera } from './camera'
import type { Manifest } from './data'
import { statsAt } from './data'
import { PRESETS } from './presets'
import type { LayerKey } from './store'
import { Q_MAX, Q_MIN, useStore } from './store'

const pct = (q: number) => ((q - Q_MIN) / (Q_MAX - Q_MIN)) * 100
const LABELLED = new Set([140, 228, 400, 573])
const LAYERS: { key: LayerKey; label: string }[] = [
  { key: 'dikes', label: 'Dikes' },
  { key: 'buildings', label: 'Buildings' },
  { key: 'labels', label: 'Labels' },
]

export function Controls({ manifest }: { manifest: Manifest }) {
  const targetQ = useStore((s) => s.targetQ)
  const displayQ = useStore((s) => s.displayQ)
  const setTargetQ = useStore((s) => s.setTargetQ)
  const ex = useStore((s) => s.exaggeration)
  const setEx = useStore((s) => s.setExaggeration)
  const remView = useStore((s) => s.remView)
  const setRemView = useStore((s) => s.setRemView)
  const layers = useStore((s) => s.layers)
  const toggleLayer = useStore((s) => s.toggleLayer)
  const flyTo = useCamera((s) => s.flyTo)
  const [expanded, setExpanded] = useState(() => window.innerWidth > 700)

  const st = statsAt(manifest, displayQ)
  const preset = PRESETS.find((p) => Math.abs(p.q - targetQ) <= 1)

  return (
    <aside className={`panel glass ${expanded ? 'expanded' : 'collapsed'}`}>
      <button className="sheet-handle" onClick={() => setExpanded(!expanded)} aria-label={expanded ? 'Collapse controls' : 'Expand controls'} />
      <div className="flow-readout">
        <span className="flow-value">{Math.round(displayQ)}</span>
        <span className="flow-unit">m³/s</span>
      </div>
      <div className="flow-caption">{preset ? preset.title : 'Flow at gauge 08MH002 (Port Coquitlam)'}</div>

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

      <div className="chips" role="group" aria-label="Event presets">
        {PRESETS.map((p) => (
          <button
            key={p.q}
            className={`chip ${preset?.q === p.q ? 'on' : ''}`}
            onClick={() => {
              setTargetQ(p.q)
              flyTo(p.view)
            }}
            title={p.title}
          >
            <span className="chip-q">{p.q}</span>
            {p.chip}
          </button>
        ))}
      </div>
      {preset && <p className="preset-detail">{preset.detail}</p>}

      <div className="sheet-body">
        <div className="stats">
          <div>
            <div className="stat-value">{st.flooded_km2.toFixed(2)}</div>
            <div className="stat-label">km² wet outside the channel</div>
          </div>
          <div>
            <div className="stat-value">{st.buildings > 0 ? `~${st.buildings}` : '0'}</div>
            <div className="stat-label">buildings in the wet area (corridor total)</div>
          </div>
        </div>
        <div className={`behind ${st.behind_dike_km2 > 0.01 ? 'on' : ''}`}>
          <i className="swatch hatch" />
          <span>
            {st.behind_dike_km2 > 0.01 ? (
              <>
                Dike overtopped: up to <b>{st.behind_dike_km2.toFixed(1)} km²</b> could pond behind dikes
                {st.behind_dike_buildings > 0 && <> (~{st.behind_dike_buildings} buildings)</>}. The real extent depends on
                how long and how much water overtops.
              </>
            ) : (
              <>No modelled dike overtopping at this flow.</>
            )}
          </span>
        </div>
        <div className="legend">
          <span><i style={{ background: '#5fe3a1' }} />Freeboard &gt; 1.5 m</span>
          <span><i style={{ background: '#ffc14d' }} />&lt; 0.6 m</span>
          <span><i style={{ background: '#ff4d5e' }} />Overtopped</span>
        </div>

        <div className="row">
          <span className="row-label">Layers</span>
          <div className="toggles">
            {LAYERS.map((l) => (
              <button key={l.key} className={`pill ${layers[l.key] ? 'on' : ''}`} onClick={() => toggleLayer(l.key)} aria-pressed={layers[l.key]}>
                {l.label}
              </button>
            ))}
            <button className={`pill ${remView ? 'on' : ''}`} onClick={() => setRemView(!remView)} aria-pressed={remView} title="Relative Elevation Model: height above the river">
              REM
            </button>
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
      </div>
    </aside>
  )
}

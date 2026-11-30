import { useEffect, useState } from 'react'
import type { Manifest } from './data'

type Tab = 'about' | 'methods' | 'data' | 'limits'
const TABS: { key: Tab; label: string }[] = [
  { key: 'about', label: 'About' },
  { key: 'methods', label: 'Methods' },
  { key: 'data', label: 'Data sources' },
  { key: 'limits', label: 'Limitations' },
]

const A = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children} ↗
  </a>
)

export function About({ manifest, onClose }: { manifest: Manifest; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('about')
  const c = manifest.calibration
  const a = manifest.assumptions
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal glass" role="dialog" aria-modal="true" aria-label="About this visualization" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.key} className={tab === t.key ? 'on' : ''} onClick={() => setTab(t.key)}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="modal-body">
          {tab === 'about' && (
            <>
              <h2>A conversation starter, not a hazard map</h2>
              <p>
                This prototype shows how the Coquitlam River could spread across its floodplain as flow at the Port
                Coquitlam gauge (Water Survey of Canada station 08MH002) rises from 50 to 600 m³/s. It runs on open
                LiDAR terrain, gauge records and dike data, with a deliberately simple screening-level hydraulic model.
              </p>
              <p className="callout">
                <strong>Educational visualization — not an official flood hazard map.</strong> It must not be used for
                emergency decisions, property assessment or planning. For official flood information see:
              </p>
              <ul className="links">
                <li><A href="https://www.coquitlam.ca/flooding">City of Coquitlam: flood preparedness</A></li>
                <li><A href="https://www.portcoquitlam.ca/flood">City of Port Coquitlam: floods</A></li>
                <li><A href="https://bcrfc.env.gov.bc.ca/warnings/index.htm">BC River Forecast Centre: warnings &amp; advisories</A></li>
                <li>
                  <A href="https://www.bchydro.com/content/dam/BCHydro/customer-portal/documents/corporate/safety/March-2018-Coquitlam-Dam-Emergency-Prep-Map.pdf">
                    BC Hydro: Coquitlam Dam emergency inundation map
                  </A>{' '}
                  (also on{' '}
                  <A href="https://coquitlam.ca/DocumentCenter/View/445/Coquitlam-Dam-Emergency-Inundation-Zone-and-Road-Network-Map-PDF">
                    coquitlam.ca
                  </A>
                  ). Dam-breach scenarios are deliberately <em>not</em> modelled here.
                </li>
              </ul>
              <p>
                Coquitlam River flow is regulated by BC Hydro’s Coquitlam Dam. The biggest floods come from fall and
                winter atmospheric rivers falling on the watershed <em>below</em> the dam. On Dec 16, 2025 the gauge
                reached 152 m³/s while the dam released only about 52 m³/s. The lower river dikes were designed for
                573 m³/s plus 0.6 m freeboard; sediment build-up has reduced their estimated capacity to under ~400 m³/s
                (City of Port Coquitlam, 2022).
              </p>
              <p>
                The City of Coquitlam is pursuing a professional flood <em>forecasting</em> model. This prototype is
                meant as a public-communication layer that could sit alongside that work, not replace it.
              </p>
            </>
          )}
          {tab === 'methods' && (
            <>
              <h2>How it’s built</h2>
              <ol className="steps">
                <li>
                  <b>Terrain.</b> NRCan HRDEM 1 m bare-earth LiDAR, resampled to 5 m (UTM 10N, heights in{' '}
                  {manifest.vertical_datum}). A 5 m <em>maximum</em> raster keeps dike and embankment crests.
                </li>
                <li>
                  <b>Channel.</b> LiDAR can’t see under water, so a channel is cut {a.channel_burn_depth_m} m below the
                  LiDAR water surface along the OpenStreetMap centreline (about {Math.round(a.channel_half_width_m * 2)} m
                  wide, or the mapped river polygon).
                </li>
                <li>
                  <b>HAND.</b> Every cell gets a Height Above Nearest Drainage: how far it sits above the river bed point it
                  drains to (D8 flow directions).
                </li>
                <li>
                  <b>Rating curves.</b> For each {a.reach_length_m} m reach, HAND gives the wetted area and perimeter at
                  every stage. Manning’s equation turns that into discharge (n = {a.manning_n_channel.toFixed(3)} in
                  channel, {a.manning_n_overbank.toFixed(3)} overbank).
                </li>
                <li>
                  <b>Calibration.</b> Channel depth and roughness were tuned so the modelled stage rise matches the
                  observed rating at 08MH002 ({c.n_daily.toLocaleString()} daily means since 2019,{' '}
                  {c.n_realtime.toLocaleString()} real-time readings, {c.n_peaks} annual peaks). Error in stage rise:{' '}
                  {c.rmse_baseline_m.toFixed(2)} m → <b>{c.rmse_calibrated_m.toFixed(2)} m</b>.
                </li>
                <li>
                  <b>Flooding.</b> For each flow (50–600 m³/s, every 25), land is wet only if it is below the local river
                  level <em>and</em> connected to the channel. It is not a “bathtub”. BC Flood Protection Works dikes
                  block flow. Their crest heights come from LiDAR.
                </li>
                <li>
                  <b>Dikes.</b> Dike colour shows freeboard: crest height minus the modelled river level. Where a crest is
                  overtopped, the amber hatch shows land that <em>could</em> pond behind it: an upper bound, because
                  overtopping volume and duration aren’t modelled.
                </li>
                <li>
                  <b>Viewer.</b> The browser blends the two nearest precomputed flows, so the slider is continuous.
                </li>
              </ol>
              <h3>Calibration at 08MH002 (stage rise above 50 m³/s)</h3>
              <table className="table">
                <thead>
                  <tr><th>Flow</th><th>Observed</th><th>Model</th></tr>
                </thead>
                <tbody>
                  {c.table.map((r) => (
                    <tr key={r.q}>
                      <td>{r.q} m³/s</td>
                      <td>{r.obs_dh.toFixed(2)} m</td>
                      <td>{r.model_dh.toFixed(2)} m</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <h3>Thresholds</h3>
              <ul className="links">
                {manifest.thresholds.map((t) => (
                  <li key={t.q}>
                    <b>{t.q} m³/s</b>: {t.label} <span className="muted">({t.source})</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {tab === 'data' && (
            <>
              <h2>Open data used</h2>
              <ul className="links">
                <li>
                  <A href="https://datacube.services.geo.ca/stac/api/collections/hrdem-mosaic-1m">NRCan HRDEM Mosaic, 1 m DTM</A> ·{' '}
                  <A href="https://open.canada.ca/en/open-government-licence-canada">Open Government Licence – Canada</A>
                </li>
                <li>
                  <A href="https://wateroffice.ec.gc.ca/report/real_time_e.html?stn=08MH002">Water Survey of Canada 08MH002</A>, via{' '}
                  <A href="https://api.weather.gc.ca/">ECCC GeoMet API</A> · Open Government Licence – Canada. Real-time
                  data are provisional.
                </li>
                <li>
                  <A href="https://catalogue.data.gov.bc.ca/datasets?q=flood%20protection%20works">BC Flood Protection Works – Structural Works</A> ·{' '}
                  <A href="https://www2.gov.bc.ca/gov/content/data/policy-standards/open-data/open-government-licence-bc">Open Government Licence – British Columbia</A>
                </li>
                <li>
                  River centreline, river polygons, building footprints and roads ©{' '}
                  <A href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</A> (ODbL)
                </li>
              </ul>
              <p className="muted">
                Event figures (BC Hydro alert threshold, Dec 2025 warning, dike design and capacity estimates) are cited
                from BC Hydro, the BC River Forecast Centre and the City of Port Coquitlam. Consultant reports are cited
                by number only and not redistributed.
              </p>
            </>
          )}
          {tab === 'limits' && (
            <>
              <h2>What this model doesn’t do</h2>
              <ul className="bullets">
                <li>No surveyed bathymetry: the channel shape below the water surface is estimated.</li>
                <li>No sediment transport: the bed is as the LiDAR recorded it, so dike capacity loss from aggradation is only partly represented.</li>
                <li>Steady flow only: no hydrograph timing, storage or flood-wave routing.</li>
                <li>The Fraser River is held at a fixed “normal” level ({a.fraser_normal_wse_m} m). Freshet, tides and storm surge are not modelled.</li>
                <li>No culverts, flood boxes, pump stations or storm sewers; no local rainfall ponding.</li>
                <li>Dike crests come from 1 m LiDAR, not engineering surveys. Breaches are not modelled, and overtopping is shown as a potential upper bound.</li>
                <li>Building counts are neighbourhood-scale totals of OSM footprints in the wet area. They are not damage estimates and say nothing about any single property.</li>
                <li>No dam-breach scenario. See BC Hydro’s official inundation map instead.</li>
              </ul>
              <p className="muted">Assumptions and the full calibration report are in the project repository (pipeline/ASSUMPTIONS.md, pipeline/reports/).</p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

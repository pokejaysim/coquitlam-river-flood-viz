# Coquitlam River — 3D Flood Visualization (prototype)

> **Educational visualization — not an official flood hazard map.** For official flood information see the City of Coquitlam, City of Port Coquitlam, BC River Forecast Centre and BC Hydro.

An interactive 3D view of the Coquitlam River corridor, from Coquitlam Dam to the Fraser River. It shows how the river spreads as flow at gauge 08MH002 rises from 50 to 600 m³/s. Everything is built from open data: NRCan HRDEM LiDAR, Water Survey of Canada gauge records, and OpenStreetMap.

**Status:** prototype complete (milestones 1–5). Static site; deploys to GitHub Pages via `.github/workflows/deploy.yml`.

## Layout
```
pipeline/   Python data prep (uv). Writes static assets into web/public/data
web/        Vite + React + TypeScript + react-three-fiber viewer
```

## Run the pipeline
```bash
cd pipeline
uv sync
uv run python fetch.py      # HRDEM terrain (≈1 min), OSM layers, gauge records → data/raw
uv run python hydro.py      # channel burn, HAND, rating curves, calibration, flood steps → data/work
uv run python report.py     # calibration + sanity-check report → reports/calibration.md
uv run python preview.py    # matplotlib previews → preview/
uv run python export.py     # web assets → web/public/data
```

## Run the web app
```bash
cd web
npm install
npm run dev        # local dev server
npm run build      # static site in web/dist (relative base, works under any Pages sub-path)
```

### Deploy
Pushing to `main` runs `.github/workflows/deploy.yml`, which builds `web/` and publishes `web/dist` to GitHub Pages. Pages has to be enabled with **Source: GitHub Actions**, and on a free GitHub plan the repository must be public.

### Features
- 3D LiDAR terrain (1×/2×/4× vertical exaggeration) with hillshade, plus a Relative Elevation Model view
- Flow slider (50–600 m³/s) with threshold ticks. Water eases between precomputed steps and visibly rises
- Event presets: 140 alert, 152 Dec 2025, ~200 Nov 2021, 228 Oct 2024 record, ~400 est. dike capacity, 573 design flow. Each sets the flow and flies the camera
- Live "How close are we?" card for 08MH002: current flow, trend, 24 h sparkline, % of est. dike capacity
- Dikes coloured by freeboard, plus amber hatching for potential ponding behind overtopped dikes
- Neighbourhood-scale stats only (wet area, building count in the corridor). No address search or property-level readouts
- "Fly the river" from Coquitlam Dam to the Fraser, free orbit controls and a home view
- About / Methods / Data sources / Limitations panel with official links (City of Coquitlam, City of Port Coquitlam, BC River Forecast Centre, BC Hydro Coquitlam Dam inundation map)

### Performance
Measured with `node scripts/fps.mjs` on an M-series Mac in Chrome: 60 fps at 1440×900 and in a 390×844 phone viewport, ready in about 5 s from localhost. Phones get a 20 m terrain mesh (10 m on desktop) and a capped pixel ratio. The heaviest download is the 5 m heightmap (5.3 MB); the full data payload is about 9 MB.

Deep links: `?q=228` opens at a flow and `?ex=4` sets the vertical exaggeration.

### Live gauge
The "How close are we?" card fetches provisional real-time data for **08MH002** straight from ECCC GeoMet (`api.weather.gc.ca`), which allows cross-origin requests. It refreshes every 5 minutes. If GeoMet is blocked or rate-limited, deploy the tiny proxy in [`proxy/cloudflare-worker.js`](proxy/cloudflare-worker.js) and build with `VITE_GAUGE_PROXY=<worker url>`. If the request fails, the card falls back to a link to Water Office.

### Screenshots without a visible browser
`node scripts/shot.mjs "http://localhost:5173/?q=400" out.png [w] [h]` uses the installed Chrome (playwright-core) and waits until the water has settled. `scripts/fly.mjs` captures frames of the fly-through.

## Sanity checks (current run)
| Flow | River-side wet outside channel | Buildings | Potential ponding behind overtopped dikes | Expected |
|---|---|---|---|---|
| 150 m³/s | 0.27 km² | 0 | none | Only low riparian ground near the river ✔ |
| 225 m³/s | 0.79 km² | 0 | none | Stays within dikes / riparian parks ✔ |
| 400 m³/s | 1.30 km² | 1 | 3.1 km² (~97 bldgs): Colony Farm dikes overtopped | Near the estimated present-day capacity |
| 600 m³/s | 3.71 km² | 50 | 1.9 km² (~213 bldgs): PoCo dike #252 also overtopped | Above the 573 m³/s design flow |

**Gauge calibration** (stage rise above 50 m³/s at 08MH002, observed vs modelled): RMSE 0.26 m → **0.11 m**. Calibrated channel is 1.0 m below the LiDAR water surface, with Manning's n 0.030 (channel) and 0.060 (overbank). The model rises slightly faster than the gauge above 150 m³/s, so it errs toward more water. Full table: [`pipeline/reports/calibration.md`](pipeline/reports/calibration.md).

**Dikes:** at 400 m³/s, the lowest Port Coquitlam #252 segment has about 0.14 m of LiDAR freeboard, well under the 0.6 m standard. That is consistent with the City's "<400 m³/s" capacity estimate.

## Data sources & licences
- NRCan **HRDEM Mosaic 1 m DTM**: Open Government Licence – Canada
- Water Survey of Canada **08MH002** via ECCC GeoMet API: Open Government Licence – Canada
- BC **Flood Protection Works – Structural Works** (BC Data Catalogue): Open Government Licence – British Columbia
- **OpenStreetMap** contributors: ODbL

## Limitations
See `pipeline/ASSUMPTIONS.md`. In short: no bathymetry, steady flow, fixed normal Fraser level, no culverts/pumps/storm sewers, and dike overtopping is treated as unlimited volume. It is a communication tool that complements professional flood forecasting work, not a replacement for it.

# Coquitlam River — 3D Flood Visualization (prototype)

> **Educational visualization — not an official flood hazard map.** For official flood information see the City of Coquitlam, City of Port Coquitlam, BC River Forecast Centre and BC Hydro.

An interactive 3D view of the Coquitlam River corridor, from Coquitlam Dam to the Fraser River. It shows how the river spreads as flow at gauge 08MH002 rises from 50 to 600 m³/s. Everything is built from open data: NRCan HRDEM LiDAR, Water Survey of Canada gauge records, and OpenStreetMap.

**Status:** milestone 3 of 5. Pipeline, gauge calibration and dikes are done; the 3D viewer shows rising water, dike freeboard and potential ponding behind overtopped dikes.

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
npm run dev
```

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

# Coquitlam River — 3D Flood Visualization (prototype)

> **Educational visualization — not an official flood hazard map.** For official flood information see the City of Coquitlam, City of Port Coquitlam, BC River Forecast Centre and BC Hydro.

An interactive 3D view of the Coquitlam River corridor, from Coquitlam Dam to the Fraser River. It shows how the river spreads as flow at gauge 08MH002 rises from 50 to 600 m³/s. Everything is built from open data: NRCan HRDEM LiDAR, Water Survey of Canada gauge records, and OpenStreetMap.

**Status:** milestone 2 of 5. The pipeline (terrain, HAND, rating curves, flood steps) works, and a basic 3D viewer shows rising water.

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
| Flow | Wet outside channel | Buildings in wet area | Expected |
|---|---|---|---|
| 150 m³/s | 0.08 km² | 0 | Only low riparian ground near the river ✔ |
| 225 m³/s | 0.28 km² | 0 | Stays within dikes / riparian parks ✔ |
| 300 m³/s | 1.79 km² | 4 | Colony Farm floodplain fills |
| 575 m³/s | 3.38 km² | 45 | |

Gauge calibration (stage rise above 50 m³/s at 08MH002, observed vs. modelled): RMSE 0.26 m uncalibrated → 0.01 m after a single Manning's-n multiplier (×0.55). See `pipeline/ASSUMPTIONS.md`.

## Data sources & licences
- NRCan **HRDEM Mosaic 1 m DTM**: Open Government Licence – Canada
- Water Survey of Canada **08MH002** via ECCC GeoMet API: Open Government Licence – Canada
- **OpenStreetMap** contributors: ODbL

## Limitations
See `pipeline/ASSUMPTIONS.md`. In short: no bathymetry, steady flow, fixed normal Fraser level, no culverts/pumps/storm sewers, and dike overtopping is treated as unlimited volume. It is a communication tool that complements professional flood forecasting work, not a replacement for it.

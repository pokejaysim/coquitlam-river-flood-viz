# Assumptions & data notes

Screening-level educational model. Every number below is a simplification. None of this is an engineering flood hazard assessment.

## Terrain
| Item | Value | Notes |
|---|---|---|
| Source | NRCan HRDEM Mosaic 1 m DTM (STAC `hrdem-mosaic-1m`, item `2_3-mosaic-1m`) | Cloud-optimized GeoTIFF, read by window |
| Horizontal CRS | Source NAD83(CSRS) / Canada Atlas Lambert → **EPSG:32610 (UTM 10N)** | NAD83(CSRS) vs WGS84 difference (~1 m) ignored |
| Vertical datum | **CGVD2013** (HRDEM) | Older City/KWL data are often CGVD28; the two differ by tens of cm in the Lower Mainland, so don't compare them directly |
| Analysis resolution | 5 m (mean of 1 m cells); a 5 m **max** raster is kept to preserve dike/embankment crests | |
| No-data | ~1.1 % of cells, mostly Coquitlam Lake / water; filled with nearest valid value | |
| Study area | lon −122.845 … −122.740, lat 49.214 … 49.360 | Dam (49.353 N) → Fraser confluence (49.225 N) |

## Channel
| Item | Value | Notes |
|---|---|---|
| Centreline | OSM `waterway=river` "Coquitlam River", ways 72794631 → 72831478 (18.2 km) | |
| LiDAR water surface | rolling min of DTM within 25 m of the centreline, forced to never rise downstream, 21-cell smoothing | LiDAR doesn't see under water |
| Burned bed depth | **1.0 m** below that surface (calibrated; searched 1.0–3.0 m) | There's no bathymetry. Sediment aggradation since the LiDAR flight isn't represented |
| Channel width | ±12 m of centreline ∪ OSM river polygon (within 60 m) | |

## Hydraulics
| Item | Value | Notes |
|---|---|---|
| Drainage | D8 on burned, depression-filled DEM (pysheds); main stem cells are the drainage targets | |
| HAND | height above the burned bed of the main-stem cell each cell drains to | |
| Reaches | 500 m along the centreline (37 reaches) | |
| Rating curves | HAND synthetic rating curve per reach; divided channel (channel vs overbank). Manning's n starts at 0.04 channel / 0.08 overbank; calibrated to **0.030 / 0.060** | Geometry only counts cells hydraulically connected to the channel at each stage, riverward of dikes |
| Slope | linear fit of the bed profile per reach, minimum **0.0005** | |
| Calibration | Grid search over channel depth (1.0–3.0 m) and one n multiplier (0.75–1.5, kept physically plausible), fitted so modelled stage *rise* above 50 m³/s matches the observed 08MH002 rating (2019+ daily means, 30-day real-time, annual instantaneous peaks). The gauge uses an assumed datum, so only stage changes are compared. RMSE 0.26 → 0.11 m; model rises slightly faster than observed above 150 m³/s (conservative) | `reports/calibration.md` |
| Stage profile | reach stage interpolated along the centreline, then forced to never rise downstream | |
| Fraser River | fixed "normal" water level **1.0 m CGVD2013** for the last 2 km | Freshet / tide / storm surge are not modelled (planned: Fraser-level slider) |
| Inundation (river side) | cell is wet if ground < local water surface **and** it connects (4-neighbour flood fill) to the channel. BC Flood Protection Works dike lines always block. Other sharp crests (5 m max − mean > 1 m, e.g. road embankments) block unless the water is above the crest | Not a bathtub. Culverts, flood boxes, pumps and storm sewers aren't represented |
| Dikes | BC Data Catalogue *Flood Protection Works – Structural Works* (18 segments in the area). The layer has no crest elevations, so the crest is the **max of the 5 m max-DTM within ±10 m** of the line | GIS lines may be offset from the surveyed crest. LiDAR crest ≠ surveyed design crest |
| Freeboard | dike crest − modelled river level at the nearest centreline point (within 400 m), per flow step | Shown as the dike colour in the viewer |
| Behind overtopped dikes | dike-line cells next to river-side water with crest < river level are spill points. Each spill group fills connected land below its level (flat pond). Shown separately (amber hatch) as **potential** ponding, and kept cumulative once it appears | Upper bound: overtopping volume, duration, breach and drainage aren't modelled |
| Steady state | every flow step is a steady flow; no hydrograph timing, no storage routing | |

## Thresholds shown in the app
| Flow (m³/s) | Meaning | Source |
|---|---|---|
| 140 | BC Hydro downstream flood alert threshold | BC Hydro Coquitlam Water Use Plan |
| 152 | Dec 16, 2025 flood warning (dam releasing only ~52 m³/s) | WSC 08MH002 / BC River Forecast Centre |
| ~200 | Nov 2021 atmospheric river | WSC 08MH002 |
| 228 | Oct 19, 2024 record peak at 08MH002. WSC annual-peak table lists **227 m³/s (estimated)** | WSC 08MH002 |
| ~400 | Estimated present-day dike capacity (sediment build-up) | City of Port Coquitlam, 2022 report |
| 573 | Original lower Coquitlam River dike design flow (+0.6 m freeboard) | Dike design basis cited by Port Coquitlam |

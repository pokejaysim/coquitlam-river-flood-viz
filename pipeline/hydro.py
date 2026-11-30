"""Step 2: channel burn, HAND, synthetic rating curves, gauge calibration, dikes, flood depth per flow step.

Outputs to data/work/: hydro.npz (grids), depth_steps.npz, src.json, stats.json, calibration.json, dikes.json
"""
import json
import time

import numpy as np
import rasterio
import shapely
from rasterio.features import rasterize
from scipy import ndimage as ndi
from scipy.optimize import curve_fit

import config as C
import osm

t0 = time.time()


def log(*a):
    print(f"[{time.time() - t0:6.1f}s]", *a, flush=True)


# ============================================================================= terrain
with rasterio.open(C.RAW / "dtm_mean_5m.tif") as s:
    Z = s.read(1).astype(np.float64)
    T = s.transform
    PROF = s.profile
with rasterio.open(C.RAW / "dtm_max_5m.tif") as s:
    Zmax = s.read(1).astype(np.float64)
H, W = Z.shape
N = H * W
CELL = C.RES * C.RES
nanm = np.isnan(Z)
if nanm.any():
    ii = ndi.distance_transform_edt(nanm, return_distances=False, return_indices=True)
    Z = Z[tuple(ii)]
Zmax = np.where(np.isnan(Zmax), Z, np.maximum(Zmax, Z))
log(f"terrain {W}x{H}, z {Z.min():.1f}..{Z.max():.1f} m, filled {nanm.mean():.2%} nodata")

# ============================================================================= centreline
line = osm.main_stem()
stations = np.arange(0.0, line.length, 1.0)
pts = shapely.line_interpolate_point(line, stations)
px, py = shapely.get_x(pts), shapely.get_y(pts)
cc, rr = ~T * (px, py)
rr, cc = np.floor(rr).astype(int), np.floor(cc).astype(int)
ok = (rr >= 0) & (rr < H) & (cc >= 0) & (cc < W)
flat = rr[ok] * W + cc[ok]
uniq, first = np.unique(flat, return_index=True)
order = np.argsort(first)
cl_flat = uniq[order]                      # centreline cells, upstream -> downstream
cl_station = stations[ok][first[order]]   # chainage from the dam (m)
NCL = len(cl_flat)
clid = np.full(N, -1, np.int64)
clid[cl_flat] = np.arange(NCL)
clmask = (clid >= 0).reshape(H, W)
log(f"centreline {line.length / 1000:.2f} km, {NCL} cells")

dist_cl, nearest = ndi.distance_transform_edt(~clmask, sampling=C.RES, return_indices=True)
nearest_flat = (nearest[0] * W + nearest[1]).ravel()

# ============================================================================= channel mask
coq_poly, other_poly = osm.river_polygons()
chan = dist_cl <= C.CHANNEL_HALF_WIDTH
if coq_poly is not None:
    pm = rasterize([(coq_poly, 1)], out_shape=(H, W), transform=T, dtype="uint8").astype(bool)
    chan |= pm & (dist_cl <= 60)
other_water = np.zeros((H, W), bool)
if other_poly is not None:
    other_water = rasterize([(other_poly, 1)], out_shape=(H, W), transform=T, dtype="uint8").astype(bool)
    other_water &= ~chan & (dist_cl > 40)
chan_f = chan.ravel()
mean_width = chan.sum() * CELL / line.length
log(f"channel cells {chan.sum()} (mean width {mean_width:.0f} m), other river water cells {other_water.sum()}")

# ============================================================================= LiDAR water-surface profile
zmin = ndi.minimum_filter(Z, size=5).ravel()[cl_flat]
prof = np.minimum.accumulate(zmin)
k = 21
prof_s = np.convolve(np.pad(prof, k // 2, mode="edge"), np.ones(k) / k, mode="valid")
prof_s = np.minimum.accumulate(prof_s)
log(f"LiDAR water-surface profile {prof_s[0]:.1f} m (dam) -> {prof_s[-1]:.1f} m (Fraser)")
dnorm = np.clip(dist_cl.ravel() / max(C.CHANNEL_HALF_WIDTH, 1), 0, 1)
near_prof = prof_s[clid[nearest_flat]]


def burn(depth):
    """Terrain with a channel of `depth` m below the LiDAR water surface (parabolic-ish section)."""
    bed = prof_s - depth
    zb = Z.copy().ravel()
    nb = near_prof - depth
    zb[chan_f] = np.minimum(zb[chan_f], nb[chan_f] + 0.6 * depth * dnorm[chan_f] ** 2)
    zb[cl_flat] = bed
    return zb, bed


# ============================================================================= flow direction (pysheds), once
from pysheds.grid import Grid  # noqa: E402

Zb0, _ = burn(C.CHANNEL_BURN_DEPTH)
tmp = C.WORK / "dem_burned.tif"
with rasterio.open(tmp, "w", **{**PROF, "dtype": "float64", "nodata": -9999}) as d:
    d.write(Zb0.reshape(H, W), 1)
grid = Grid.from_raster(str(tmp))
dem = grid.read_raster(str(tmp))
dem = grid.resolve_flats(grid.fill_depressions(grid.fill_pits(dem)))
fdir = np.asarray(grid.flowdir(dem, dirmap=(64, 128, 1, 2, 4, 8, 16, 32)))
OFFS = {64: (-1, 0), 128: (-1, 1), 1: (0, 1), 2: (1, 1), 4: (1, 0), 8: (1, -1), 16: (0, -1), 32: (-1, -1)}
nxt = np.arange(N, dtype=np.int64).reshape(H, W)
for code, (dr, dc) in OFFS.items():
    r, c = np.nonzero(fdir == code)
    r2, c2 = r + dr, c + dc
    good = (r2 >= 0) & (r2 < H) & (c2 >= 0) & (c2 < W)
    nxt[r[good], c[good]] = r2[good] * W + c2[good]
nxt = nxt.ravel()
nxt[cl_flat] = cl_flat  # main stem cells are the drainage targets
for _ in range(64):
    n2 = nxt[nxt]
    if np.array_equal(n2, nxt):
        break
    nxt = n2
drain = np.where(clid[nxt] >= 0, nxt, -1)
has_drain = drain >= 0
# centreline index each cell takes its water level from: HAND drain point, else nearest centreline cell
cl_of = np.where(has_drain, clid[np.maximum(drain, 0)], clid[nearest_flat])
log(f"flow directions: {has_drain.mean():.1%} of cells drain to the main stem")

# ============================================================================= dikes (BC Flood Protection Works)
dk = json.loads((C.RAW / "bc_flood_protection_works.json").read_text())["features"]
Zmax_peak = ndi.maximum_filter(Zmax, size=5)  # GIS lines can sit a few metres off the surveyed crest
dike_cells = np.zeros((H, W), bool)
dikes = []
for f in dk:
    p = f["properties"]
    g = shapely.geometry.shape(f["geometry"])
    g = shapely.ops.transform(lambda x, y, z=None: osm._tf.transform(x, y), shapely.force_2d(g))
    m = rasterize([(g, 1)], out_shape=(H, W), transform=T, dtype="uint8", all_touched=True).astype(bool)
    dike_cells |= m
    dikes.append({"props": p, "geom": g})
dike_band = ndi.binary_dilation(dike_cells, iterations=1)
crest_grid = np.where(dike_band, Zmax_peak, np.nan)
log(f"{len(dikes)} flood-protection segments, {dike_cells.sum()} dike cells")

# barrier crest per cell: dikes use the LiDAR crest, other sharp crests (embankments) use the 5 m max
sharp = (Zmax - Z) > 1.0
crest_f = np.full(N, -np.inf)
crest_f[sharp.ravel()] = Zmax.ravel()[sharp.ravel()]
crest_f[dike_band.ravel()] = Zmax_peak.ravel()[dike_band.ravel()]

# ============================================================================= flood fill
domain = (dist_cl <= 3000).ravel() & ~other_water.ravel()


dike_line_f = dike_cells.ravel()


def flood(wse_cl, zb):
    """River-side connected inundation for a water-surface elevation per centreline cell.

    Dike centrelines always block here; flooding behind an overtopped dike is handled by behind_fill().
    """
    wse = wse_cl[cl_of]
    cand = domain & (zb < wse) & (crest_f < wse) & ~dike_line_f
    cand[cl_flat] = True
    lab, _ = ndi.label(cand.reshape(H, W))
    lab = lab.ravel()
    keep = np.unique(lab[cl_flat])
    keep = keep[keep > 0]
    wet = np.isin(lab, keep)
    return wet, np.where(wet, wse - zb, 0.0), wse


# ============================================================================= reaches + SRC geometry
reach_cl = (cl_station // C.REACH_LENGTH).astype(int)
NR = reach_cl.max() + 1
reach_len = np.full(NR, C.REACH_LENGTH)
reach_len[-1] = max(cl_station[-1] - (NR - 1) * C.REACH_LENGTH, 50)
reach_mid = (np.arange(NR) + 0.5) * C.REACH_LENGTH
reach_mid[-1] = (NR - 1) * C.REACH_LENGTH + reach_len[-1] / 2
gy, gx = np.gradient(Z, C.RES)
sf = np.sqrt(1 + gx ** 2 + gy ** 2).ravel()
reach_of = np.where(has_drain, reach_cl[cl_of], -1)
HS = np.round(np.arange(0.1, 14.01, 0.1), 2)


def reach_slopes(bed):
    s = np.array([-np.polyfit(cl_station[reach_cl == r_], bed[reach_cl == r_], 1)[0]
                  if (reach_cl == r_).sum() > 3 else C.MIN_SLOPE for r_ in range(NR)])
    return np.maximum(s, C.MIN_SLOPE)


def src_geometry(zb, bed):
    geom = {k_: np.zeros((len(HS), NR)) for k_ in ("Ac", "Pc", "Ao", "Po")}
    for i, h in enumerate(HS):
        wet, depth, _ = flood(bed + h, zb)
        sel = wet & has_drain
        for sub, (ka, kp) in ((chan_f, ("Ac", "Pc")), (~chan_f, ("Ao", "Po"))):
            s2 = sel & sub
            geom[ka][i] = np.bincount(reach_of[s2], weights=depth[s2] * CELL, minlength=NR) / reach_len
            geom[kp][i] = np.bincount(reach_of[s2], weights=sf[s2] * CELL, minlength=NR) / reach_len
    return geom


def src_q(geom, slope, n_mult=1.0):
    q = np.zeros((len(HS), NR))
    for ka, kp, n in (("Ac", "Pc", C.MANNING_N_CHANNEL), ("Ao", "Po", C.MANNING_N_OVERBANK)):
        A, P = geom[ka], geom[kp]
        R = np.divide(A, P, out=np.zeros_like(A), where=P > 0)
        q += A * R ** (2 / 3) * np.sqrt(slope)[None, :] / (n * n_mult)
    return np.maximum.accumulate(q, axis=0)


def stage_profile(q_target, qtab, bed):
    """Water-surface elevation per centreline cell for discharge q_target."""
    h_r = np.array([np.interp(q_target, qtab[:, r_], HS) for r_ in range(NR)])
    h = np.interp(cl_station, reach_mid, h_r)
    wse = np.maximum(bed + h, np.where(cl_station > cl_station[-1] - 2000, C.FRASER_NORMAL_WSE, -99))
    return np.maximum.accumulate(wse[::-1])[::-1]  # water can't flow uphill


# ============================================================================= gauge observations
gx_, gy_ = osm._tf.transform(*C.GAUGE_LONLAT)
g_station = line.project(shapely.Point(gx_, gy_))
g_cl = int(np.argmin(np.abs(cl_station - g_station)))
daily = json.loads((C.RAW / "gauge_hydrometric-daily-mean.json").read_text())
obs_daily = [(r_["DISCHARGE"], r_["LEVEL"]) for r_ in daily
             if r_["DISCHARGE"] and r_["LEVEL"] and r_["DATE"] >= "2019-01-01"]
rt = json.loads((C.RAW / "gauge_hydrometric-realtime.json").read_text())
obs_rt = [(r_["DISCHARGE"], r_["LEVEL"]) for r_ in rt if r_["DISCHARGE"] and r_["LEVEL"]]
peaks = json.loads((C.RAW / "gauge_hydrometric-annual-peaks.json").read_text())
pk_q = {p["DATE"][:4]: p for p in peaks if p["DATA_TYPE_EN"] == "Discharge" and p["PEAK_CODE_EN"] == "Maximum"}
pk_h = {p["DATE"][:4]: p for p in peaks if p["DATA_TYPE_EN"].startswith("Water") and p["PEAK_CODE_EN"] == "Maximum"}
peak_pairs = [(pk_q[y]["PEAK"], pk_h[y]["PEAK"], y) for y in sorted(set(pk_q) & set(pk_h))
              if y >= "2015" and pk_q[y]["DATE"][:10] == pk_h[y]["DATE"][:10]]
Qo, Ho = np.array(obs_daily + obs_rt + [(q, h) for q, h, _ in peak_pairs]).T


def rating(q, a, b, c):
    return a + b * q ** c


popt, _ = curve_fit(rating, Qo, Ho, p0=(7.5, 0.1, 0.5), maxfev=20000)
log(f"observed rating from {len(Qo)} pairs: H = {popt[0]:.3f} + {popt[1]:.4f} Q^{popt[2]:.3f}")
QREF = 50.0
q_eval = np.array([75, 100, 125, 150, 175, 200, 225], float)
obs_dh = rating(q_eval, *popt) - rating(QREF, *popt)

# ============================================================================= calibration search
# Unknowns: channel depth below the LiDAR water surface (no bathymetry) and roughness.
# Search burn depth with n kept physically plausible (multiplier 0.75-1.5); prefer n_mult near 1.
BURNS = [1.0, 1.5, 2.0, 2.5, 3.0]
MULTS = np.round(np.arange(0.75, 1.51, 0.05), 2)
search = []
cache = {}
for bd in BURNS:
    zb, bed = burn(bd)
    geom = src_geometry(zb, bed)
    slope = reach_slopes(bed)
    cache[bd] = (zb, bed, geom, slope)
    for mlt in MULTS:
        qt = src_q(geom, slope, mlt)
        g_r = reach_cl[g_cl]
        hq = np.interp(np.r_[QREF, q_eval], qt[:, g_r], HS)
        mod_dh = hq[1:] - hq[0]
        rmse = float(np.sqrt(np.mean((mod_dh - obs_dh) ** 2)))
        search.append({"burn": bd, "n_mult": float(mlt), "rmse": rmse, "model_dh": mod_dh.tolist()})
    best_b = min((s for s in search if s["burn"] == bd), key=lambda s: s["rmse"])
    log(f"burn {bd:.1f} m: best n x{best_b['n_mult']:.2f}, RMSE {best_b['rmse']:.3f} m")
score = lambda s: s["rmse"] + 0.05 * abs(np.log(s["n_mult"]))  # noqa: E731
best = min(search, key=score)
BURN, NMULT = best["burn"], best["n_mult"]
Zb, bed, geom, slope = cache[BURN]
QT = src_q(geom, slope, NMULT)
log(f"calibrated: channel {BURN} m below LiDAR water surface, Manning n x{NMULT} "
    f"(n_channel {C.MANNING_N_CHANNEL * NMULT:.3f}), RMSE {best['rmse']:.3f} m")

# baseline for the report: the milestone-2 setup (1.2 m burn, uncalibrated n)
zb12, bed12 = burn(C.CHANNEL_BURN_DEPTH)
qt12 = src_q(src_geometry(zb12, bed12), reach_slopes(bed12), 1.0)
h12 = np.interp(np.r_[QREF, q_eval], qt12[:, reach_cl[g_cl]], HS)
base_dh = h12[1:] - h12[0]

# ============================================================================= flood steps
bld = osm.buildings()
bld_grid = rasterize([(g, i + 1) for i, g in enumerate(bld)], out_shape=(H, W), transform=T,
                     dtype="int32", all_touched=True).ravel()
base_chan = chan_f | other_water.ravel()
EIGHT = np.ones((3, 3), bool)


def behind_fill(wse, wet, zb):
    """Potential ponding behind overtopped dikes: flat level = river level at each spill point.

    Spill points are dike-line cells next to river-side water whose LiDAR crest is below the local river
    level. Each group of spill cells floods the connected land below its level (embankments higher than
    the level still block). Volume and duration are NOT modelled, so this is an upper bound.
    """
    near_wet = ndi.binary_dilation(wet.reshape(H, W), structure=EIGHT).ravel()
    spill = dike_line_f & near_wet & (crest_f < wse)
    level = np.full(N, -np.inf)
    if not spill.any():
        return level, spill
    lab_s, ns = ndi.label(spill.reshape(H, W), structure=EIGHT)
    lab_s = lab_s.ravel()
    lv = ndi.maximum(wse, labels=lab_s, index=np.arange(1, ns + 1))
    for gi in np.argsort(lv)[::-1]:
        L = lv[gi]
        seeds = lab_s == gi + 1
        cand = domain & ~wet & (zb < L) & (crest_f < L)
        cand |= seeds
        lab, _ = ndi.label(cand.reshape(H, W))
        lab = lab.ravel()
        keep = np.unique(lab[seeds])
        region = np.isin(lab, keep[keep > 0])
        level = np.where(region, np.maximum(level, L), level)
    return level, spill


depths, stats, wse_steps = [], [], []
behind_first = np.full(N, 255, np.uint8)
behind_depth_max = np.zeros(N, np.float32)
for si, q in enumerate(C.FLOW_STEPS):
    wse_cl = stage_profile(q, QT, bed)
    wet, depth, wse = flood(wse_cl, Zb)
    blevel, spill = behind_fill(wse, wet, Zb)
    bdepth = np.where(np.isfinite(blevel), blevel - Zb, 0)
    behind = (bdepth > 0.05) & ~wet & ~base_chan
    behind_first[behind & (behind_first == 255)] = si
    behind_depth_max = np.maximum(behind_depth_max, np.where(behind, bdepth, 0))
    over = wet & ~base_chan & (depth > 0.05)
    hit = np.unique(bld_grid[over & (depth > 0.15)])
    hit = hit[hit > 0]
    signed = np.where(wet, wse - Zb, np.minimum(wse - Zb, -0.3))
    depths.append(np.clip(signed, -2.0, 10.7).astype(np.float16).reshape(H, W))
    wse_steps.append(wse_cl)
    stats.append({"q": q, "flooded_km2": round(float(over.sum() * CELL / 1e6), 4), "buildings": int(len(hit)),
                  "gauge_stage_m": round(float(wse_cl[g_cl] - bed[g_cl]), 3),
                  "max_depth_m": round(float(depth[over].max() if over.any() else 0), 2),
                  "spill_cells": int(spill.sum())})
    log(f"Q={q:4d}  wet outside channel {stats[-1]['flooded_km2']:6.3f} km2  buildings {len(hit):4d}  "
        f"stage@gauge {stats[-1]['gauge_stage_m']:.2f} m  | spill cells {stats[-1]['spill_cells']}")
wse_steps = np.array(wse_steps)  # steps x NCL

# Potential behind-dike ponding is reported cumulatively: once a flow overtops a dike, the area it could
# fill stays "potential" at higher flows (unless river-side water covers it). Matches what the viewer draws.
bfirst = behind_first
for si, st_ in enumerate(stats):
    river_wet = depths[si].ravel().astype(np.float32) > 0
    pot = (bfirst <= si) & ~river_wet & ~base_chan
    hb = np.unique(bld_grid[pot & (behind_depth_max > 0.15)])
    hb = hb[hb > 0]
    st_["behind_dike_km2"] = round(float(pot.sum() * CELL / 1e6), 4)
    st_["behind_dike_buildings"] = int(len(hb))
    log(f"Q={st_['q']:4d}  potential behind overtopped dikes (cumulative) {st_['behind_dike_km2']:6.3f} km2, "
        f"{len(hb)} bldgs")

# ============================================================================= dike freeboard
cl_xy = np.c_[(cl_flat % W + 0.5) * C.RES + T.c, T.f - (cl_flat // W + 0.5) * C.RES]
dike_out = []
for d in dikes:
    p, g = d["props"], d["geom"]
    coq = any(w in (p.get("WATER_COURSE") or "") for w in ("Coquitlam", "Scott Creek"))
    verts = []
    for part in getattr(g, "geoms", [g]):
        n = max(int(part.length // 10), 1)
        verts.append(np.array([part.interpolate(i / n, normalized=True).coords[0][:2] for i in range(n + 1)]))
    pts_ = np.vstack(verts)
    cols_, rows_ = ~T * (pts_[:, 0], pts_[:, 1])
    rows_ = np.clip(rows_.astype(int), 0, H - 1)
    cols_ = np.clip(cols_.astype(int), 0, W - 1)
    crest = Zmax_peak[rows_, cols_]
    entry = {"name": p["DIKE_NAME"], "authority": p["DIKING_AUTHORITY"], "watercourse": p["WATER_COURSE"],
             "number": p["DIKE_NUMBER"], "coquitlam": coq, "parts": [len(v) for v in verts],
             "xy": pts_.round(1).tolist(), "crest": crest.round(2).tolist()}
    if coq:
        dd = np.hypot(cl_xy[None, :, 0] - pts_[:, None, 0], cl_xy[None, :, 1] - pts_[:, None, 1])
        ncl = dd.argmin(1)
        fb = crest[None, :] - wse_steps[:, ncl]  # steps x vertices
        fb[:, dd.min(1) > 400] = np.nan  # too far from the main stem to compare
        entry["freeboard"] = np.round(fb, 2).tolist()
        mins = np.nanmin(np.where(np.isnan(fb), np.inf, fb), axis=1)
        over_q = [q for q, m in zip(C.FLOW_STEPS, mins) if m < 0]
        entry["first_overtopped_q"] = over_q[0] if over_q else None
        entry["min_freeboard_by_step"] = [None if not np.isfinite(m) else round(float(m), 2) for m in mins]
        log(f"dike {p['DIKE_NAME']:<28} #{p['DIKE_NUMBER']:<4} {g.length:6.0f} m  crest "
            f"{np.median(crest):5.2f} m  min freeboard @225 {mins[C.FLOW_STEPS.index(225)]:5.2f} "
            f"@400 {mins[C.FLOW_STEPS.index(400)]:5.2f} @575 {mins[C.FLOW_STEPS.index(575)]:5.2f}  "
            f"first overtopped {entry['first_overtopped_q']}")
    dike_out.append(entry)
(C.WORK / "dikes.json").write_text(json.dumps(dike_out))

# ============================================================================= save
calib = {
    "gauge": C.GAUGE_ID, "gauge_station_m": float(g_station), "gauge_reach": int(reach_cl[g_cl]),
    "n_pairs": int(len(Qo)), "n_daily": len(obs_daily), "n_realtime": len(obs_rt), "n_peaks": len(peak_pairs),
    "rating_fit": {"a": popt[0], "b": popt[1], "c": popt[2], "form": "H = a + b*Q^c (gauge assumed datum)"},
    "reference_q": QREF, "burn_depth_m": BURN, "n_multiplier": NMULT,
    "n_channel": C.MANNING_N_CHANNEL * NMULT, "n_overbank": C.MANNING_N_OVERBANK * NMULT,
    "rmse_baseline_m": float(np.sqrt(np.mean((base_dh - obs_dh) ** 2))), "rmse_calibrated_m": best["rmse"],
    "table": [{"q": float(q), "obs_dh": float(o), "baseline_dh": float(b_), "model_dh": float(m_)}
              for q, o, b_, m_ in zip(q_eval, obs_dh, base_dh, best["model_dh"])],
    "search": search, "peak_pairs": [{"year": y, "q": q, "h": h} for q, h, y in peak_pairs],
    "observed_points": {"q": Qo.round(2).tolist(), "h": Ho.round(3).tolist()},
}
(C.WORK / "calibration.json").write_text(json.dumps(calib, indent=1))
np.savez_compressed(C.WORK / "depth_steps.npz", depth=np.stack(depths), q=np.array(C.FLOW_STEPS),
                    behind_first=behind_first.reshape(H, W), behind_depth_max=behind_depth_max.reshape(H, W))
np.savez_compressed(C.WORK / "hydro.npz", Z=Z.astype(np.float32), Zb=Zb.reshape(H, W).astype(np.float32),
                    Zmax=Zmax.astype(np.float32), chan=chan, other_water=other_water, dike_band=dike_band,
                    cl_flat=cl_flat, cl_station=cl_station, bed=bed, prof=prof_s, wse_steps=wse_steps,
                    transform=np.array(T)[:6])
(C.WORK / "stats.json").write_text(json.dumps(stats, indent=1))
(C.WORK / "src.json").write_text(json.dumps({
    "hs": HS.tolist(), "reach_mid_m": reach_mid.tolist(), "slope": slope.tolist(),
    "q": QT.T.round(2).tolist(), "n_multiplier": NMULT, "burn_depth_m": BURN}))
log("done")

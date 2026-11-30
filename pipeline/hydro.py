"""Step 2: channel burn, HAND, synthetic rating curves, gauge calibration, flood depth per flow step.

Outputs to data/work/: hydro.npz (grids), depth_steps.npz, src.json, stats.json, calibration.json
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


# ----------------------------------------------------------------------------- load terrain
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

# ----------------------------------------------------------------------------- centreline
line = osm.main_stem()
stations = np.arange(0.0, line.length, 1.0)
pts = shapely.line_interpolate_point(line, stations)
px, py = shapely.get_x(pts), shapely.get_y(pts)
inv = ~T
cc, rr = inv * (px, py)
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

# ----------------------------------------------------------------------------- channel mask
coq_poly, other_poly = osm.river_polygons()
chan = dist_cl <= C.CHANNEL_HALF_WIDTH
if coq_poly is not None:
    pm = rasterize([(coq_poly, 1)], out_shape=(H, W), transform=T, dtype="uint8").astype(bool)
    chan |= pm & (dist_cl <= 60)
other_water = np.zeros((H, W), bool)
if other_poly is not None:
    other_water = rasterize([(other_poly, 1)], out_shape=(H, W), transform=T, dtype="uint8").astype(bool)
    other_water &= ~chan & (dist_cl > 40)
log(f"channel cells {chan.sum()}, other river water cells {other_water.sum()}")

# ----------------------------------------------------------------------------- water-surface profile + burn
zmin = ndi.minimum_filter(Z, size=5).ravel()[cl_flat]
prof = np.minimum.accumulate(zmin)
k = 21
prof_s = np.convolve(np.pad(prof, k // 2, mode="edge"), np.ones(k) / k, mode="valid")
prof_s = np.minimum.accumulate(prof_s)
bed = prof_s - C.CHANNEL_BURN_DEPTH
Zb = Z.copy().ravel()
near_bed = bed[clid[nearest_flat]]
chan_f = chan.ravel()
dnorm = np.clip(dist_cl.ravel() / max(C.CHANNEL_HALF_WIDTH, 1), 0, 1)
Zb[chan_f] = np.minimum(Zb[chan_f], near_bed[chan_f] + 0.6 * C.CHANNEL_BURN_DEPTH * dnorm[chan_f] ** 2)
Zb[cl_flat] = bed
Zb = Zb.reshape(H, W)
log(f"LiDAR water-surface profile {prof_s[0]:.1f} m (dam) -> {prof_s[-1]:.1f} m (Fraser)")

# ----------------------------------------------------------------------------- flow direction (pysheds)
from pysheds.grid import Grid  # noqa: E402

tmp = C.WORK / "dem_burned.tif"
with rasterio.open(tmp, "w", **{**PROF, "dtype": "float64", "nodata": -9999}) as d:
    d.write(Zb, 1)
grid = Grid.from_raster(str(tmp))
dem = grid.read_raster(str(tmp))
dem = grid.fill_pits(dem)
dem = grid.fill_depressions(dem)
dem = grid.resolve_flats(dem)
DIRMAP = (64, 128, 1, 2, 4, 8, 16, 32)
fdir = np.asarray(grid.flowdir(dem, dirmap=DIRMAP))
log("flow directions done")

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
Zb_f = Zb.ravel()
HAND = np.full(N, np.nan)
HAND[has_drain] = np.maximum(Zb_f[has_drain] - Zb_f[drain[has_drain]], 0)
# centreline index each cell takes its water level from: HAND drain point, else nearest centreline cell
cl_of = np.where(has_drain, clid[np.maximum(drain, 0)], clid[nearest_flat])
log(f"HAND: {has_drain.mean():.1%} of cells drain to the main stem")

# ----------------------------------------------------------------------------- flood-fill helper
domain = (dist_cl <= 3000).ravel() & ~other_water.ravel()
barrier_f = ((Zmax - Z) > 1.0).ravel()  # sharp crests (dikes, embankments) resolved by the max DEM
Zmax_f = Zmax.ravel()
seed_flat = cl_flat


def flood(wse_cl):
    """Connected inundation for a water-surface elevation per centreline cell."""
    wse = wse_cl[cl_of]
    cand = domain & (Zb_f < wse) & ~(barrier_f & (Zmax_f >= wse))
    cand[seed_flat] = True
    lab, _ = ndi.label(cand.reshape(H, W))
    lab = lab.ravel()
    keep = np.unique(lab[seed_flat])
    keep = keep[keep > 0]
    wet = np.isin(lab, keep)
    depth = np.where(wet, wse - Zb_f, 0.0)
    return wet, depth, wse


# ----------------------------------------------------------------------------- reaches + SRC
reach_cl = (cl_station // C.REACH_LENGTH).astype(int)
NR = reach_cl.max() + 1
reach_len = np.bincount(reach_cl, minlength=NR) * 0 + C.REACH_LENGTH
reach_len[-1] = max(cl_station[-1] - (NR - 1) * C.REACH_LENGTH, 50)
slope = np.zeros(NR)
for r_ in range(NR):
    m = reach_cl == r_
    s_, b_ = cl_station[m], bed[m]
    slope[r_] = -np.polyfit(s_, b_, 1)[0] if m.sum() > 3 else C.MIN_SLOPE
slope = np.maximum(slope, C.MIN_SLOPE)
reach_mid = (np.arange(NR) + 0.5) * C.REACH_LENGTH
reach_mid[-1] = (NR - 1) * C.REACH_LENGTH + reach_len[-1] / 2

gy, gx = np.gradient(Z, C.RES)
sf = np.sqrt(1 + gx ** 2 + gy ** 2).ravel()
reach_of = np.where(has_drain, reach_cl[cl_of], -1)

HS = np.round(np.arange(0.1, 14.01, 0.1), 2)
geom = {k_: np.zeros((len(HS), NR)) for k_ in ("Ac", "Pc", "Ao", "Po")}
for i, h in enumerate(HS):
    wet, depth, _ = flood(bed + h)
    sel = wet & has_drain
    for sub, (ka, kp) in ((chan_f, ("Ac", "Pc")), (~chan_f, ("Ao", "Po"))):
        s2 = sel & sub
        geom[ka][i] = np.bincount(reach_of[s2], weights=depth[s2] * CELL, minlength=NR) / reach_len
        geom[kp][i] = np.bincount(reach_of[s2], weights=sf[s2] * CELL, minlength=NR) / reach_len
log(f"SRC geometry for {len(HS)} stage heights x {NR} reaches")


def src_q(n_mult=1.0):
    q = np.zeros((len(HS), NR))
    for ka, kp, n in (("Ac", "Pc", C.MANNING_N_CHANNEL), ("Ao", "Po", C.MANNING_N_OVERBANK)):
        A, P = geom[ka], geom[kp]
        R = np.divide(A, P, out=np.zeros_like(A), where=P > 0)
        q += A * R ** (2 / 3) * np.sqrt(slope)[None, :] / (n * n_mult)
    return np.maximum.accumulate(q, axis=0)


def stage_for(q_target, qtab):
    """h per reach for discharge q_target, then interpolated along the centreline."""
    h_r = np.array([np.interp(q_target, qtab[:, r_], HS) for r_ in range(NR)])
    return np.interp(cl_station, reach_mid, h_r)


# ----------------------------------------------------------------------------- gauge calibration
gx_, gy_ = osm._tf.transform(*C.GAUGE_LONLAT)
gpt = shapely.Point(gx_, gy_)
g_station = line.project(gpt)
g_cl = int(np.argmin(np.abs(cl_station - g_station)))
g_reach = reach_cl[g_cl]

daily = json.loads((C.RAW / "gauge_hydrometric-daily-mean.json").read_text())
pairs = [(r_["DISCHARGE"], r_["LEVEL"]) for r_ in daily
         if r_["DISCHARGE"] and r_["LEVEL"] and r_["DATE"] >= "2019-01-01"]
rt = json.loads((C.RAW / "gauge_hydrometric-realtime.json").read_text())
pairs += [(r_["DISCHARGE"], r_["LEVEL"]) for r_ in rt if r_["DISCHARGE"] and r_["LEVEL"]]
peaks = json.loads((C.RAW / "gauge_hydrometric-annual-peaks.json").read_text())
pk_q = {p["DATE"][:4]: p for p in peaks if p["DATA_TYPE_EN"] == "Discharge" and p["PEAK_CODE_EN"] == "Maximum"}
pk_h = {p["DATE"][:4]: p for p in peaks if p["DATA_TYPE_EN"].startswith("Water") and p["PEAK_CODE_EN"] == "Maximum"}
peak_pairs = [(pk_q[y]["PEAK"], pk_h[y]["PEAK"], y) for y in sorted(set(pk_q) & set(pk_h))
              if y >= "2015" and pk_q[y]["DATE"][:10] == pk_h[y]["DATE"][:10]]
pairs += [(q, h) for q, h, _ in peak_pairs]
Qo, Ho = np.array(pairs).T


def rating(q, a, b, c):
    return a + b * q ** c


popt, _ = curve_fit(rating, Qo, Ho, p0=(7.5, 0.1, 0.5), maxfev=20000)
log(f"observed rating fit from {len(Qo)} pairs (2019+ daily, realtime, annual peaks): "
    f"H = {popt[0]:.3f} + {popt[1]:.4f} Q^{popt[2]:.3f}")

QREF = 50.0
q_eval = np.array([q for q in (75, 100, 125, 150, 175, 200, 225) if q <= Qo.max() * 1.05])
obs_dh = rating(q_eval, *popt) - rating(QREF, *popt)


def model_dh(n_mult):
    qt = src_q(n_mult)
    hq = lambda q: np.interp(q, qt[:, g_reach], HS)  # noqa: E731
    return np.array([hq(q) - hq(QREF) for q in q_eval])


mults = np.round(np.arange(0.5, 3.01, 0.05), 2)
rmse = [float(np.sqrt(np.mean((model_dh(m) - obs_dh) ** 2))) for m in mults]
n_mult = float(mults[int(np.argmin(rmse))])
QT = src_q(n_mult)
calib = {
    "gauge": C.GAUGE_ID, "gauge_station_m": float(g_station), "gauge_reach": int(g_reach),
    "n_pairs": int(len(Qo)), "rating_fit": {"a": popt[0], "b": popt[1], "c": popt[2],
                                            "form": "H = a + b*Q^c (gauge assumed datum)"},
    "reference_q": QREF, "n_multiplier": n_mult,
    "rmse_uncalibrated_m": rmse[list(mults).index(1.0)], "rmse_calibrated_m": min(rmse),
    "table": [{"q": float(q), "obs_dh": float(o), "model_dh_uncal": float(u), "model_dh": float(m_)}
              for q, o, u, m_ in zip(q_eval, obs_dh, model_dh(1.0), model_dh(n_mult))],
    "peak_pairs": [{"year": y, "q": q, "h": h} for q, h, y in peak_pairs],
}
(C.WORK / "calibration.json").write_text(json.dumps(calib, indent=1))
log(f"calibration: Manning n x{n_mult} (RMSE {calib['rmse_uncalibrated_m']:.2f} -> {calib['rmse_calibrated_m']:.2f} m)")
print("    Q     obs dH   model dH (uncal)  model dH (cal)")
for row in calib["table"]:
    print(f"  {row['q']:5.0f}   {row['obs_dh']:6.2f}   {row['model_dh_uncal']:8.2f}        {row['model_dh']:8.2f}")

# ----------------------------------------------------------------------------- flood steps
bld = osm.buildings()
bld_grid = rasterize([(g, i + 1) for i, g in enumerate(bld)], out_shape=(H, W), transform=T,
                     dtype="int32", all_touched=True).ravel()
base_chan = chan_f | other_water.ravel()
depths, stats = [], []
for q in C.FLOW_STEPS:
    h_cl = stage_for(q, QT)
    wse_cl = np.maximum(bed + h_cl, np.where(cl_station > cl_station[-1] - 2000, C.FRASER_NORMAL_WSE, -99))
    # water can't flow uphill: enforce a non-increasing profile (raise upstream where needed)
    wse_cl = np.maximum.accumulate(wse_cl[::-1])[::-1]
    h_cl = wse_cl - bed
    wet, depth, wse = flood(wse_cl)
    over = wet & ~base_chan & (depth > 0.05)
    hit = np.unique(bld_grid[over & (depth > 0.15)])
    hit = hit[hit > 0]
    signed = np.where(wet, wse - Zb_f, np.minimum(wse - Zb_f, -0.3))
    depths.append(np.clip(signed, -2.0, 10.7).astype(np.float16).reshape(H, W))
    stats.append({"q": q, "flooded_km2": float(over.sum() * CELL / 1e6),
                  "buildings": int(len(hit)),
                  "gauge_stage_m": float(h_cl[g_cl]), "max_depth_m": float(depth[over].max() if over.any() else 0)})
    log(f"Q={q:4d}  flooded outside channel {stats[-1]['flooded_km2']:6.3f} km2  buildings {len(hit):5d}  "
        f"stage@gauge {h_cl[g_cl]:.2f} m")

np.savez_compressed(C.WORK / "depth_steps.npz", depth=np.stack(depths), q=np.array(C.FLOW_STEPS))
np.savez_compressed(C.WORK / "hydro.npz", Z=Z.astype(np.float32), Zb=Zb.astype(np.float32),
                    Zmax=Zmax.astype(np.float32), HAND=HAND.reshape(H, W).astype(np.float32),
                    chan=chan, other_water=other_water, cl_flat=cl_flat, cl_station=cl_station,
                    bed=bed, prof=prof_s, transform=np.array(T)[:6])
(C.WORK / "stats.json").write_text(json.dumps(stats, indent=1))
(C.WORK / "src.json").write_text(json.dumps({
    "hs": HS.tolist(), "reach_mid_m": reach_mid.tolist(), "slope": slope.tolist(),
    "q": QT.T.round(2).tolist(), "n_multiplier": n_mult}, indent=0))
log("done")

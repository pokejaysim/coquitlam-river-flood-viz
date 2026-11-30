"""Step 3: export web assets to web/public/data.

Scene coordinates: metres, origin at grid centre, +x east, -z north, +y up (m CGVD2013).
Grid cell (row j, col i) centre -> x = (i + .5) * res - W*res/2, z = (j + .5) * res - H*res/2.
"""
import json

import numpy as np
from PIL import Image

import config as C

hy = np.load(C.WORK / "hydro.npz")
ds = np.load(C.WORK / "depth_steps.npz")
stats = json.loads((C.WORK / "stats.json").read_text())
calib = json.loads((C.WORK / "calibration.json").read_text())
Zb = hy["Zb"].astype(np.float64)
H, W = Zb.shape
T = hy["transform"]  # a, b, c, d, e, f
x0, y0 = T[2], T[5]
OUT = C.OUT
STRIDE = 2  # mesh vertex grid = every 2nd 5 m cell (10 m)


# ----------------------------------------------------------------------------- heightmap (16-bit in R,G)
zmin, zmax = float(np.floor(Zb.min())), float(np.ceil(Zb.max()))
v = np.round((Zb - zmin) / (zmax - zmin) * 65535).astype(np.uint16)
rgb = np.stack([(v >> 8).astype(np.uint8), (v & 255).astype(np.uint8), np.zeros_like(v, np.uint8)], -1)
Image.fromarray(rgb, "RGB").save(OUT / "terrain_height.png", optimize=True)


# ----------------------------------------------------------------------------- ground colour + REM
def hillshade(z, az, alt=38, ex=1.6):
    gy, gx = np.gradient(z * ex, C.RES)
    slope = np.pi / 2 - np.arctan(np.hypot(gx, gy))
    aspect = np.arctan2(-gx, gy)
    a, b = np.radians(az), np.radians(alt)
    return np.clip(np.sin(b) * np.sin(slope) + np.cos(b) * np.cos(slope) * np.cos(a - aspect), 0, 1)


Z = hy["Z"].astype(np.float64)
hs = 0.5 * hillshade(Z, 315) + 0.3 * hillshade(Z, 255) + 0.2 * hillshade(Z, 15)


def ramp(t, stops):
    t = np.clip(t, 0, 1)
    xs = np.array([s[0] for s in stops])
    cols = np.array([s[1] for s in stops], float)
    return np.stack([np.interp(t, xs, cols[:, k]) for k in range(3)], -1)


# muted, dark hypsometric palette (lowland sage -> forest -> slate -> pale summit)
hyp = ramp(np.log1p(np.maximum(Z, 0)) / np.log1p(1200), [
    (0.00, (92, 104, 92)), (0.35, (96, 114, 92)), (0.55, (72, 94, 76)),
    (0.75, (84, 92, 98)), (0.92, (140, 144, 150)), (1.0, (196, 198, 202))])
shade = (0.45 + 0.85 * hs)[..., None]
ground = np.clip(hyp * shade, 0, 255)
ground[hy["other_water"]] = ground[hy["other_water"]] * 0.35 + np.array([20, 40, 60]) * 0.65
Image.fromarray(ground.astype(np.uint8), "RGB").save(OUT / "ground.jpg", quality=88)

# Relative Elevation Model: height above the low-flow water surface of the nearest centreline cell
from scipy import ndimage as ndi  # noqa: E402

clmask = np.zeros(H * W, bool)
clmask[hy["cl_flat"]] = True
clid = np.full(H * W, -1)
clid[hy["cl_flat"]] = np.arange(len(hy["cl_flat"]))
_, idx = ndi.distance_transform_edt(~clmask.reshape(H, W), return_indices=True)
near = clid[(idx[0] * W + idx[1]).ravel()].reshape(H, W)
rem = Z - hy["prof"][near]
remc = ramp(np.sqrt(np.clip(rem, 0, 25) / 25), [
    (0.0, (120, 235, 255)), (0.18, (40, 170, 210)), (0.4, (30, 90, 140)), (0.7, (28, 44, 70)), (1.0, (18, 22, 32))])
remc = np.clip(remc * (0.55 + 0.6 * hs)[..., None], 0, 255)
Image.fromarray(remc.astype(np.uint8), "RGB").save(OUT / "rem.jpg", quality=88)

# ----------------------------------------------------------------------------- depth stack (10 m)
D = ds["depth"][:, ::STRIDE, ::STRIDE].astype(np.float32)  # steps x h x w, signed depth (m)
gh, gw = D.shape[1:]
anywet = (D.max(0) > 0)
rows, cols = np.nonzero(anywet)
pad = 12
cr0, cr1 = max(rows.min() - pad, 0), min(rows.max() + pad + 1, gh)
cc0, cc1 = max(cols.min() - pad, 0), min(cols.max() + pad + 1, gw)
Dc = D[:, cr0:cr1, cc0:cc1]
DEPTH_MIN, DEPTH_SCALE = -2.0, 0.05
u8 = np.clip(np.round((Dc - DEPTH_MIN) / DEPTH_SCALE), 0, 255).astype(np.uint8)
n = u8.shape[0]
depth_files = []
for k in range(0, n, 3):
    chans = [u8[k + j] if k + j < n else np.zeros_like(u8[0]) for j in range(3)]
    name = f"depth_{k // 3}.png"
    Image.fromarray(np.stack(chans, -1), "RGB").save(OUT / name, optimize=True)
    depth_files.append(name)

# ----------------------------------------------------------------------------- vectors in scene coords
xc, zc = x0 + W * C.RES / 2, y0 - H * C.RES / 2  # grid centre (UTM)
cl = hy["cl_flat"]
clr, clc = cl // W, cl % W
cx = (clc + 0.5) * C.RES - W * C.RES / 2
cz = (clr + 0.5) * C.RES - H * C.RES / 2
keep = np.arange(0, len(cl), 6)
centreline = [[round(float(cx[i]), 1), round(float(Zb.ravel()[cl[i]] + 1.0), 2), round(float(cz[i]), 1),
               round(float(hy["cl_station"][i]), 1)] for i in keep]

manifest = {
    "name": "Coquitlam River flood visualization — prototype",
    "crs": C.CRS, "vertical_datum": C.VERTICAL_DATUM,
    "grid": {"width": W, "height": H, "res": C.RES, "origin_utm": [x0, y0], "centre_utm": [xc, zc]},
    "terrain": {"file": "terrain_height.png", "encoding": "uint16 = R*256+G", "zmin": zmin, "zmax": zmax},
    "textures": {"ground": "ground.jpg", "rem": "rem.jpg"},
    "depth": {"files": depth_files, "channels_per_file": 3, "steps": [int(q) for q in ds["q"]],
              "stride": STRIDE, "crop": {"row0": int(cr0), "col0": int(cc0), "rows": int(cr1 - cr0),
                                         "cols": int(cc1 - cc0)},
              "grid": {"rows": int(gh), "cols": int(gw)},
              "decode": "depth_m = value * scale + min (signed: negative = dry)",
              "min": DEPTH_MIN, "scale": DEPTH_SCALE},
    "stats": stats,
    "thresholds": C.THRESHOLDS,
    "gauge": {"id": C.GAUGE_ID, "lonlat": C.GAUGE_LONLAT, "station_m": calib["gauge_station_m"]},
    "calibration": {k: calib[k] for k in ("n_multiplier", "rmse_uncalibrated_m", "rmse_calibrated_m", "table")},
    "centreline": centreline,
    "assumptions": {
        "channel_burn_depth_m": C.CHANNEL_BURN_DEPTH, "channel_half_width_m": C.CHANNEL_HALF_WIDTH,
        "manning_n_channel": C.MANNING_N_CHANNEL, "manning_n_overbank": C.MANNING_N_OVERBANK,
        "manning_n_multiplier": calib["n_multiplier"], "reach_length_m": C.REACH_LENGTH,
        "fraser_normal_wse_m": C.FRASER_NORMAL_WSE},
    "sources": [
        {"name": "NRCan HRDEM Mosaic 1 m DTM", "license": "OGL-Canada"},
        {"name": "Water Survey of Canada 08MH002 (GeoMet API)", "license": "OGL-Canada"},
        {"name": "OpenStreetMap contributors", "license": "ODbL"},
    ],
}
(OUT / "manifest.json").write_text(json.dumps(manifest, indent=1))
sizes = {p.name: p.stat().st_size // 1024 for p in OUT.iterdir()}
print("exported", sizes, "KB; depth crop", Dc.shape)

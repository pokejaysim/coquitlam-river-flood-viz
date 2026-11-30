"""Quick matplotlib previews of terrain + flood extents (milestone 1 check)."""
import json
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from matplotlib.colors import LinearSegmentedColormap  # noqa: E402

import config as C  # noqa: E402

hy = np.load(C.WORK / "hydro.npz")
ds = np.load(C.WORK / "depth_steps.npz")
stats = json.loads((C.WORK / "stats.json").read_text())
Z, chan = hy["Z"], hy["chan"]
H, W = Z.shape
qs = list(ds["q"])


def hillshade(z, az=315, alt=40):
    gy, gx = np.gradient(z * 2, C.RES)
    slope = np.pi / 2 - np.arctan(np.hypot(gx, gy))
    aspect = np.arctan2(-gx, gy)
    a, b = np.radians(az), np.radians(alt)
    return np.clip(np.sin(b) * np.sin(slope) + np.cos(b) * np.cos(slope) * np.cos(a - aspect), 0, 1)


hs = hillshade(Z)
cl = hy["cl_flat"]
clr, clc = cl // W, cl % W
water = LinearSegmentedColormap.from_list("w", ["#7fe3ff", "#1d7fd6", "#0a2a6b"])
flows = [int(a) for a in sys.argv[1:]] or [140, 228, 300, 500]
r0, r1 = 1500, H  # crop to the lowland reach (rows above are the canyon)
c0, c1 = 0, W

fig, axes = plt.subplots(1, len(flows) + 1, figsize=(4.2 * (len(flows) + 1), 8.5), dpi=110)
ax = axes[0]
ax.imshow(hs[r0:r1, c0:c1], cmap="gray", vmin=0, vmax=1)
im = ax.imshow(np.ma.masked_where(Z > 60, Z)[r0:r1, c0:c1], cmap="terrain", alpha=0.45, vmin=-5, vmax=60)
sel = clr >= r0
ax.plot(clc[sel] - c0, clr[sel] - r0, color="#3ad1ff", lw=0.8)
ax.set_title("Terrain (HRDEM 1 m → 5 m)\nlowlands < 60 m tinted")
for ax, q in zip(axes[1:], flows):
    i = int(np.argmin(np.abs(np.array(qs) - q)))
    d = ds["depth"][i].astype(np.float32)
    ax.imshow(hs[r0:r1, c0:c1], cmap="gray", vmin=0, vmax=1)
    ax.imshow(np.ma.masked_where(d <= 0, d)[r0:r1, c0:c1], cmap=water, vmin=0, vmax=4, alpha=0.9)
    bh = (ds["behind_first"] <= i) & (d <= 0)
    ax.imshow(np.ma.masked_where(~bh, bh)[r0:r1, c0:c1], cmap="autumn", vmin=0, vmax=1, alpha=0.55)
    dk = np.ma.masked_where(~hy["dike_band"], hy["dike_band"])
    ax.imshow(dk[r0:r1, c0:c1], cmap="spring", alpha=0.9)
    s = stats[i]
    ax.set_title(f"{qs[i]} m³/s\nriver-side {s['flooded_km2']:.2f} km², {s['buildings']} bldgs\n"
                 f"behind overtopped dikes {s['behind_dike_km2']:.2f} km², {s['behind_dike_buildings']} bldgs",
                 fontsize=9)
for ax in axes:
    ax.set_xticks([]), ax.set_yticks([])
fig.suptitle("Coquitlam River — screening-level flood extent (educational prototype, not an official hazard map)")
fig.tight_layout()
out = C.PREVIEW / ("extent_" + "_".join(map(str, flows)) + ".png")
fig.savefig(out)
print(out)

# long profile
fig, ax = plt.subplots(figsize=(11, 4), dpi=110)
st = hy["cl_station"] / 1000
ax.plot(st, hy["prof"], color="#555", lw=1, label="LiDAR water surface (smoothed)")
ax.plot(st, hy["bed"], color="#a0522d", lw=1, label="burned bed")
for q in (140, 228, 400, 573):
    i = int(np.argmin(np.abs(np.array(qs) - q)))
    d = ds["depth"][i].astype(np.float32).ravel()[hy["cl_flat"]]
    ax.plot(st, hy["Zb"].ravel()[hy["cl_flat"]] + d, lw=1, label=f"WSE {qs[i]} m³/s")
ax.set_xlabel("km downstream of Coquitlam Dam"), ax.set_ylabel("m CGVD2013")
ax.set_ylim(-3, 60), ax.set_xlim(5, st[-1]), ax.legend(fontsize=8), ax.grid(alpha=0.3)
fig.tight_layout()
fig.savefig(C.PREVIEW / "profile.png")

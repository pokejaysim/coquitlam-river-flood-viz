"""Step 1: download raw inputs (terrain, OSM, gauge records). Cached in data/raw."""
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import rasterio
import requests
from pyproj import Transformer
from pystac_client import Client
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject, transform_bounds
from rasterio.windows import from_bounds

import config as C

UA = {"User-Agent": "coquitlam-river-flood-viz/0.1 (open-data research prototype)"}
OVERPASS = "https://overpass-api.de/api/interpreter"


def grid():
    """Analysis grid in UTM 10N snapped to RES."""
    minx, miny, maxx, maxy = transform_bounds("EPSG:4326", C.CRS, *C.BBOX_WGS84)
    r = C.RES
    minx, miny = np.floor(minx / r) * r, np.floor(miny / r) * r
    maxx, maxy = np.ceil(maxx / r) * r, np.ceil(maxy / r) * r
    w, h = int((maxx - minx) / r), int((maxy - miny) / r)
    return from_origin(minx, maxy, r, r), w, h


# --------------------------------------------------------------------------- terrain
def hrdem_href():
    cat = Client.open(C.HRDEM_STAC)
    items = list(cat.search(collections=[C.HRDEM_COLLECTION], bbox=C.BBOX_WGS84).items())
    if not items:
        raise SystemExit("No HRDEM coverage for bbox; fall back to LidarBC (not implemented)")
    it = items[0]
    return it.id, it.assets["dtm"].href


def fetch_terrain():
    out_mean, out_max = C.RAW / "dtm_mean_5m.tif", C.RAW / "dtm_max_5m.tif"
    if out_mean.exists() and out_max.exists():
        print("terrain cached")
        return
    item_id, href = hrdem_href()
    print("HRDEM item", item_id, href)
    transform, W, H = grid()
    print(f"grid {W}x{H} @ {C.RES} m")
    mean = np.full((H, W), np.nan, np.float32)
    mx = np.full((H, W), np.nan, np.float32)
    T = 200  # tile size in output cells (1 km)
    tiles = [(r0, c0) for r0 in range(0, H, T) for c0 in range(0, W, T)]
    env = dict(AWS_NO_SIGN_REQUEST="YES", GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
               GDAL_HTTP_MULTIRANGE="YES", GDAL_HTTP_MERGE_CONSECUTIVE_RANGES="YES",
               GDAL_CACHEMAX=512, GDAL_HTTP_MAX_RETRY=5, GDAL_HTTP_RETRY_DELAY=2)

    def work(rc):
        r0, c0 = rc
        h, w = min(T, H - r0), min(T, W - c0)
        tt = transform * rasterio.Affine.translation(c0, r0)
        b = (tt.c, tt.f - h * C.RES, tt.c + w * C.RES, tt.f)
        with rasterio.Env(**env), rasterio.open(href) as src:
            sb = transform_bounds(C.CRS, src.crs, *b, densify_pts=21)
            pad = 10
            win = from_bounds(sb[0] - pad, sb[1] - pad, sb[2] + pad, sb[3] + pad, src.transform)
            win = win.round_offsets().round_lengths()
            arr = src.read(1, window=win, boundless=True, fill_value=src.nodata).astype(np.float32)
            arr[arr == src.nodata] = np.nan
            st = src.window_transform(win)
            for res, dst in ((Resampling.average, mean), (Resampling.max, mx)):
                o = np.full((h, w), np.nan, np.float32)
                reproject(arr, o, src_transform=st, src_crs=src.crs, src_nodata=np.nan,
                          dst_transform=tt, dst_crs=C.CRS, dst_nodata=np.nan, resampling=res)
                dst[r0:r0 + h, c0:c0 + w] = o
        return rc

    t0 = time.time()
    with ThreadPoolExecutor(8) as ex:
        for i, _ in enumerate(ex.map(work, tiles)):
            if i % 10 == 0:
                print(f"  tile {i + 1}/{len(tiles)}  {time.time() - t0:.0f}s", flush=True)
    prof = dict(driver="GTiff", width=W, height=H, count=1, dtype="float32", crs=C.CRS,
                transform=transform, nodata=np.nan, compress="deflate", tiled=True)
    for p, a in ((out_mean, mean), (out_max, mx)):
        with rasterio.open(p, "w", **prof) as d:
            d.write(a, 1)
            d.update_tags(SOURCE=href, VERTICAL_DATUM=C.VERTICAL_DATUM)
    print("terrain nan fraction", float(np.isnan(mean).mean()))


# --------------------------------------------------------------------------- OSM
def overpass(name, query):
    p = C.RAW / f"osm_{name}.json"
    if p.exists():
        return
    s, w, n, e = C.BBOX_WGS84[1], C.BBOX_WGS84[0], C.BBOX_WGS84[3], C.BBOX_WGS84[2]
    q = f"[out:json][timeout:180];({query.format(bb=f'{s},{w},{n},{e}')});out geom;"
    for attempt in range(4):
        r = requests.post(OVERPASS, data={"data": q}, headers=UA, timeout=240)
        if r.ok:
            p.write_text(r.text)
            print("osm", name, len(r.json()["elements"]), "elements")
            return
        print("overpass retry", r.status_code)
        time.sleep(20)
    r.raise_for_status()


def fetch_osm():
    overpass("river", 'way["waterway"="river"]["name"~"Coquitlam"]({bb});'
                      'way["waterway"="dam"]["name"~"Coquitlam"]({bb});')
    overpass("water", 'way["natural"="water"]({bb});relation["natural"="water"]({bb});'
                      'way["waterway"="riverbank"]({bb});')
    overpass("streams", 'way["waterway"~"^(stream|river|canal)$"]({bb});')
    overpass("buildings", 'way["building"]({bb});')
    overpass("landmarks", 'way["highway"]["name"~"Lougheed Highway|Mary Hill Bypass|Kingsway Avenue"]({bb});'
                          'way["leisure"="park"]["name"~"Colony Farm"]({bb});'
                          'relation["leisure"="park"]["name"~"Colony Farm"]({bb});'
                          'way["landuse"="cemetery"]({bb});')


# --------------------------------------------------------------------------- gauge
def geomet(collection, extra):
    feats, offset = [], 0
    while True:
        url = (f"https://api.weather.gc.ca/collections/{collection}/items?"
               f"STATION_NUMBER={C.GAUGE_ID}&limit=10000&offset={offset}&f=json{extra}")
        d = requests.get(url, headers=UA, timeout=120).json()
        fs = d.get("features", [])
        feats += [f["properties"] for f in fs]
        if len(fs) < 10000:
            break
        offset += 10000
    return feats


def fetch_gauge():
    for coll in ("hydrometric-daily-mean", "hydrometric-realtime", "hydrometric-annual-peaks"):
        p = C.RAW / f"gauge_{coll}.json"
        if p.exists() and coll != "hydrometric-realtime":
            continue
        rows = geomet(coll, "")
        p.write_text(json.dumps(rows))
        print(coll, len(rows), "rows")


# --------------------------------------------------------------------------- dikes
def fetch_dikes():
    """BC Data Catalogue: Flood Protection Works - Structural Works (WFS, OGL-BC)."""
    p = C.RAW / "bc_flood_protection_works.json"
    if p.exists():
        return
    w, s, e, n = C.BBOX_WGS84
    url = ("https://openmaps.gov.bc.ca/geo/pub/wfs?service=WFS&version=2.0.0&request=GetFeature"
           "&typeName=pub:WHSE_WATER_MANAGEMENT.FPW_FLOOD_PROTECTION_WRK_LINE&outputFormat=application/json"
           f"&srsName=EPSG:4326&bbox={s},{w},{n},{e},urn:ogc:def:crs:EPSG::4326")
    r = requests.get(url, headers=UA, timeout=180)
    r.raise_for_status()
    p.write_text(r.text)
    print("dikes", len(r.json()["features"]), "segments")


if __name__ == "__main__":
    steps = sys.argv[1:] or ["osm", "gauge", "dikes", "terrain"]
    if "osm" in steps:
        fetch_osm()
    if "gauge" in steps:
        fetch_gauge()
    if "dikes" in steps:
        fetch_dikes()
    if "terrain" in steps:
        fetch_terrain()

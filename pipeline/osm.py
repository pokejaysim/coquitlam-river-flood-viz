"""Helpers to turn Overpass `out geom` JSON into shapely geometries in the analysis CRS."""
import json

from pyproj import Transformer
from shapely.geometry import LineString, Polygon
from shapely.ops import linemerge, polygonize, unary_union

import config as C

_tf = Transformer.from_crs("EPSG:4326", C.CRS, always_xy=True)


def xy(geom):
    return [_tf.transform(p["lon"], p["lat"]) for p in geom]


def load(name):
    return json.loads((C.RAW / f"osm_{name}.json").read_text())["elements"]


def way_line(e):
    return LineString(xy(e["geometry"]))


def way_poly(e):
    pts = xy(e["geometry"])
    if len(pts) < 4:
        return None
    p = Polygon(pts)
    return p if p.is_valid else p.buffer(0)


def relation_poly(e):
    outers = [LineString(xy(m["geometry"])) for m in e.get("members", [])
              if m.get("type") == "way" and m.get("role") in ("outer", "") and m.get("geometry")]
    inners = [LineString(xy(m["geometry"])) for m in e.get("members", [])
              if m.get("type") == "way" and m.get("role") == "inner" and m.get("geometry")]
    if not outers:
        return None
    outer = unary_union(list(polygonize(linemerge(outers))))
    if inners:
        outer = outer.difference(unary_union(list(polygonize(linemerge(inners)))))
    return outer


def main_stem():
    """Coquitlam River centreline below the dam, upstream -> downstream."""
    ways = {e["id"]: e for e in load("river") if e["type"] == "way"}
    coords = []
    for wid in C.OSM_MAIN_STEM_WAYS:
        pts = xy(ways[wid]["geometry"])
        if coords and coords[-1] == pts[0]:
            pts = pts[1:]
        coords += pts
    return LineString(coords)


def river_polygons():
    """(coquitlam_polygon, other_river_polygons) from OSM natural=water + water=river."""
    coq, other = [], []
    for e in load("water"):
        t = e.get("tags", {})
        if t.get("water") != "river" and t.get("waterway") != "riverbank":
            continue
        g = relation_poly(e) if e["type"] == "relation" else way_poly(e)
        if g is None or g.is_empty:
            continue
        (coq if "Coquitlam" in (t.get("name") or "") else other).append(g)
    return unary_union(coq) if coq else None, unary_union(other) if other else None


def buildings():
    out = []
    for e in load("buildings"):
        if e["type"] == "way":
            p = way_poly(e)
            if p is not None and not p.is_empty:
                out.append(p)
    return out

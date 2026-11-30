"""Shared configuration for the Coquitlam River flood pipeline."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
RAW = DATA / "raw"
WORK = DATA / "work"
OUT = ROOT.parent / "web" / "public" / "data"
PREVIEW = ROOT / "preview"
for p in (RAW, WORK, OUT, PREVIEW):
    p.mkdir(parents=True, exist_ok=True)

# Study area (WGS84). Coquitlam Dam (~49.353 N) to the Fraser confluence (~49.225 N),
# buffered to include the floodplain on both banks (Riverview / Colony Farm to the west,
# Port Coquitlam / Mary Hill to the east). Checked against OSM waterway geometry.
BBOX_WGS84 = (-122.845, 49.214, -122.740, 49.360)  # minlon, minlat, maxlon, maxlat

CRS = "EPSG:32610"  # UTM zone 10N (NAD83(CSRS) source reprojected; sub-metre difference ignored)
RES = 5.0            # analysis grid resolution (m)
WEB_WATER_RES = 10.0  # resolution of the depth textures shipped to the browser (m)

HRDEM_STAC = "https://datacube.services.geo.ca/stac/api"
HRDEM_COLLECTION = "hrdem-mosaic-1m"
VERTICAL_DATUM = "CGVD2013 (HRDEM)"

GAUGE_ID = "08MH002"
GAUGE_LONLAT = (-122.78150177001952, 49.26523971557617)  # from GeoMet hydrometric-stations

# Coquitlam River OSM way ids for the main stem below the dam, upstream -> downstream.
OSM_MAIN_STEM_WAYS = [72794631, 72832223, 72832421, 72831383, 72831478]

# Hydraulic assumptions (see ASSUMPTIONS.md)
CHANNEL_BURN_DEPTH = 1.2   # m below LiDAR water surface at the centreline
CHANNEL_HALF_WIDTH = 12.0  # m, used where no OSM water polygon exists
MANNING_N_CHANNEL = 0.04
MANNING_N_OVERBANK = 0.08
MIN_SLOPE = 0.0005
REACH_LENGTH = 500.0       # m
FRASER_NORMAL_WSE = 1.0    # m CGVD2013, assumed "normal" Fraser level at the confluence

FLOW_STEPS = list(range(50, 601, 25))  # m^3/s

THRESHOLDS = [
    {"q": 140, "label": "BC Hydro downstream flood alert", "source": "BC Hydro Coquitlam Water Use Plan"},
    {"q": 152, "label": "Dec 16, 2025 flood warning", "source": "WSC 08MH002 / BC River Forecast Centre"},
    {"q": 200, "label": "Nov 2021 atmospheric river (approx.)", "source": "WSC 08MH002"},
    {"q": 228, "label": "Oct 19, 2024 record peak", "source": "WSC 08MH002"},
    {"q": 400, "label": "Est. present-day dike capacity", "source": "City of Port Coquitlam, 2022"},
    {"q": 573, "label": "Original dike design flow", "source": "Lower Coquitlam River dike design"},
]

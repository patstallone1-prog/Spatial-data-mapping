#!/usr/bin/env python3
"""The overhead photographs of the area, both flights, on one 0.25 m grid.

    python tools/vision/roofs/photos.py --buildings buildings.json --out photos/ [--first laz.json]

NOAA's National Geodetic Survey flew the city in August 2022 and in February 2025 (four bands, 0.25 m,
CC0). August's sun stands high and its colour is near neutral; February's shadows are long and blue but
it is newer. Two looks from two camera positions also show what one hides. Both are read window by
window straight out of NOAA's cloud-optimised GeoTIFFs, in 250 m squares, and kept as five-band GeoTIFFs
(red, green, blue, near-infrared, covered) under ``<out>/<flight>/<east>_<north>.tif``. A square with no
building is not fetched, and a finished one never again.
"""

from __future__ import annotations

import argparse
import json
import os
import threading
import time
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

CELL = 0.25
SQUARE_M = 250
STEP = 250
MARGIN_M = 12.0
CRS = "EPSG:6339"
USER_AGENT = "asset-fetch/1.0"
WORKERS = 4
BASE = "https://coastalimagery.blob.core.windows.net/digitalcoast/"
FLIGHTS = {
    "noaa-2022": {"folder": "SanFranciscoCA_RGBN_2022_9784", "list": "urllist9784.txt", "flown": "2022-08-04/2022-08-07",
                  "gsd_m": 0.25, "licence": "CC0-1.0", "attribution": "NOAA National Geodetic Survey"},
    "noaa-2025": {"folder": "SanFranciscoCA_RGBN_2025_10318", "list": "urllist10318.txt", "flown": "2025-02-05/2025-02-08",
                  "gsd_m": 0.25, "licence": "CC0-1.0", "attribution": "NOAA National Geodetic Survey"},
}
REMOTE = {"GDAL_HTTP_TIMEOUT": 300, "GDAL_HTTP_LOW_SPEED_TIME": 40, "GDAL_HTTP_LOW_SPEED_LIMIT": 500, "GDAL_HTTP_CONNECTTIMEOUT": 20, "GDAL_HTTP_MAX_RETRY": 5, "GDAL_HTTP_RETRY_DELAY": 3,
          "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "GDAL_HTTP_USERAGENT": USER_AGENT, "GDAL_CACHEMAX": 64,
          "GDAL_HTTP_MULTIPLEX": "YES", "VSI_CACHE": "FALSE"}


def squares(buildings: list[dict]) -> list[tuple[int, int]]:
    """South-west corners (metres) of the squares any building's window touches, fullest first."""
    count: Counter = Counter()
    for b in buildings:
        xs, ys = [p[0] for p in b["utm"]], [p[1] for p in b["utm"]]
        for i in range(int((min(xs) - MARGIN_M) // SQUARE_M), int((max(xs) + MARGIN_M) // SQUARE_M) + 1):
            for j in range(int((min(ys) - MARGIN_M) // SQUARE_M), int((max(ys) + MARGIN_M) // SQUARE_M) + 1):
                count[(i * SQUARE_M, j * SQUARE_M)] += 1
    return [s for s, _ in count.most_common()]


def tile_index(flight: dict) -> list[tuple[str, tuple[int, int, int, int]]]:
    request = urllib.request.Request(f"{BASE}{flight['folder']}/{flight['list']}", headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=60) as reply:
        names = [u for u in reply.read().decode().split() if u.endswith(".tif")]
    out = []
    for url in names:
        stem = url.rsplit("/", 1)[1][:-4]
        east, north = int(stem.split("e")[0]), int(stem.split("e")[1].rstrip("n"))
        out.append((url, (east - 5, north - 3005, east + 3005, north + 5)))
    return out


def fetch(tiles, corner: tuple[int, int], out: Path) -> float:
    """Read one square; returns the share of it the flight covers."""
    import rasterio
    import rasterio.errors
    from rasterio.transform import from_origin
    from rasterio.windows import Window, from_bounds

    w, s = corner
    e, n = w + SQUARE_M, s + SQUARE_M
    size = int(SQUARE_M / CELL)
    data = np.zeros((5, size, size), np.uint8)
    with rasterio.Env(**REMOTE):
        for url, (tw, ts, te, tn) in tiles:
            if te <= w or tw >= e or tn <= s or ts >= n or data[4].all():
                continue
            part = np.zeros_like(data)
            with rasterio.open("/vsicurl/" + url) as src:
                whole = from_bounds(w, s, e, n, src.transform).round_offsets().round_lengths()
                for r in range(0, size, STEP):   # small asks: a slow line does not run into the time limit
                    for c in range(0, size, STEP):
                        ask = Window(whole.col_off + c, whole.row_off + r, STEP, STEP)
                        for attempt in range(5):
                            try:
                                part[:, r:r + STEP, c:c + STEP] = src.read(window=ask, boundless=True, fill_value=0)
                                break
                            except rasterio.errors.RasterioIOError:
                                if attempt == 4:
                                    raise
                                time.sleep(5 * 2**attempt)
            fresh = (part[4] > 0) & (data[4] == 0)
            data[:, fresh] = part[:, fresh]
    tmp = out.with_suffix(".part.tif")
    with rasterio.open(tmp, "w", driver="GTiff", width=size, height=size, count=5, dtype="uint8", crs=CRS,
                       transform=from_origin(w, n, CELL, CELL), tiled=True, blockxsize=256, blockysize=256,
                       compress="deflate", predictor=2, zlevel=8) as dst:
        dst.write(data)
    os.replace(tmp, out)
    return float((data[4] > 0).mean())


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--buildings", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--first", type=Path, help="LiDAR tile list: its order decides which ground comes first")
    args = parser.parse_args()
    buildings = json.loads(args.buildings.read_text())["buildings"]
    want = squares(buildings)
    if args.first:
        boxes = [t[2] for t in json.loads(args.first.read_text())]

        def rank(corner):
            inside = [b for b in buildings if corner[0] <= b["utm"][0][0] < corner[0] + SQUARE_M
                      and corner[1] <= b["utm"][0][1] < corner[1] + SQUARE_M]
            hits = Counter(k for b in inside for k, x in enumerate(boxes)
                           if x["minX"] <= b["lonlat"][0] <= x["maxX"] and x["minY"] <= b["lonlat"][1] <= x["maxY"])
            return min(hits, default=len(boxes))

        want.sort(key=rank)
    lists = {}
    for key in FLIGHTS:
        (args.out / key).mkdir(parents=True, exist_ok=True)
    cover_path = args.out / "cover.json"
    cover = json.loads(cover_path.read_text()) if cover_path.exists() else {}
    lock = threading.Lock()
    failed = []

    def one(job) -> None:
        n, corner, key = job
        name = f"{corner[0]}_{corner[1]}"
        out = args.out / key / f"{name}.tif"
        if out.exists():
            return
        started = time.time()
        try:
            share = round(fetch(lists[key], corner, out), 4)
        except Exception as exc:  # left for the next pass
            failed.append(name)
            print(f"{key}/{name}: FAILED {type(exc).__name__}: {exc}", flush=True)
            return
        with lock:
            cover[f"{key}/{name}"] = share
            tmp = cover_path.with_suffix(".tmp")
            tmp.write_text(json.dumps(cover))
            os.replace(tmp, cover_path)
        print(f"{n + 1}/{len(want)} {key}/{name}: cover {share:.3f}, {time.time() - started:.0f} s, "
              f"{out.stat().st_size / 1e6:.1f} MB", flush=True)

    for key, flight in FLIGHTS.items():
        lists[key] = tile_index(flight)
    jobs = [(n, corner, key) for n, corner in enumerate(want) for key in FLIGHTS]
    with ThreadPoolExecutor(WORKERS) as pool:
        list(pool.map(one, jobs))
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())

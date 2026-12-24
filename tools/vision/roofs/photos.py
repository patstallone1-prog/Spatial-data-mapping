#!/usr/bin/env python3
"""The overhead photographs of the area, both flights, on one 0.25 m grid.

    python tools/vision/roofs/photos.py --buildings buildings.json --out photos/ [--first laz.json]

NOAA's National Geodetic Survey flew the city in August 2022 and in February 2025 (four bands, 0.25 m,
CC0). August's sun stands high and its colour is near neutral; February's shadows are long and blue but
it is newer. Two looks from two camera positions also show what one hides. Both are read straight out of
NOAA's cloud-optimised GeoTIFFs in those files' own 128 m blocks, so no byte is asked for twice, and kept
as five-band GeoTIFFs (red, green, blue, near-infrared, covered) under ``<out>/<flight>/<west>_<north>.tif``.
Blocks with no building near are not fetched, and a finished one never again. ``plan.json`` lists what is
wanted, ``index.json`` what is here and how much of it the flight really covers.
"""

from __future__ import annotations

import argparse
import json
import os
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

CELL = 0.25
BLOCK = 512
MARGIN_M = 13.0
WORKERS = 5
CRS = "EPSG:6339"
USER_AGENT = "asset-fetch/1.0"
BASE = "https://coastalimagery.blob.core.windows.net/digitalcoast/"
FLIGHTS = {
    "noaa-2022": {"folder": "SanFranciscoCA_RGBN_2022_9784", "list": "urllist9784.txt", "flown": "2022-08-04/2022-08-07",
                  "gsd_m": 0.25, "licence": "CC0-1.0", "attribution": "NOAA National Geodetic Survey"},
    "noaa-2025": {"folder": "SanFranciscoCA_RGBN_2025_10318", "list": "urllist10318.txt", "flown": "2025-02-05/2025-02-08",
                  "gsd_m": 0.25, "licence": "CC0-1.0", "attribution": "NOAA National Geodetic Survey"},
}
REMOTE = {"GDAL_HTTP_TIMEOUT": 240, "GDAL_HTTP_CONNECTTIMEOUT": 20, "GDAL_HTTP_LOW_SPEED_TIME": 40,
          "GDAL_HTTP_LOW_SPEED_LIMIT": 500, "GDAL_HTTP_MAX_RETRY": 5, "GDAL_HTTP_RETRY_DELAY": 3,
          "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "GDAL_HTTP_USERAGENT": USER_AGENT, "GDAL_CACHEMAX": 48}


def save(path: Path, value) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value))
    os.replace(tmp, path)


def tile_index(flight: dict) -> list[tuple[str, int, int]]:
    """Every file of a flight: its URL and its north-west corner (5 m outside the name's)."""
    request = urllib.request.Request(f"{BASE}{flight['folder']}/{flight['list']}", headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=60) as reply:
        names = [u for u in reply.read().decode().split() if u.endswith(".tif")]
    out = []
    for url in names:
        stem = url.rsplit("/", 1)[1][:-4]
        out.append((url, int(stem.split("e")[0]) - 5, int(stem.split("e")[1].rstrip("n")) + 5))
    return out


def blocks(tiles, boxes: np.ndarray, side_m: float = 3010.0) -> list[dict]:
    """The blocks any building's window touches: file, column, row, ground box, and the first building
    (in the order given) that needs it. Ground two files share is taken from one of them."""
    size = BLOCK * CELL
    out = []
    for url, west, north in tiles:
        near = np.nonzero((boxes[:, 2] > west) & (boxes[:, 0] < west + side_m) & (boxes[:, 1] < north)
                          & (boxes[:, 3] > north - side_m))[0]
        need: dict[tuple[int, int], int] = {}
        last = int((side_m - 0.01) // size)
        for k in near:
            x0, y0, x1, y1 = boxes[k]
            # a window that lies wholly in the 10 m two files share is left to the file it is further inside
            for c in range(max(0, int((x0 - west) // size)), min(last, int((x1 - west) // size)) + 1):
                for r in range(max(0, int((north - y1) // size)), min(last, int((north - y0) // size)) + 1):
                    need.setdefault((c, r), int(k))
        for (c, r), first in need.items():
            box = [west + c * size, north - (r + 1) * size, west + (c + 1) * size, north - r * size]
            out.append({"url": url, "col": c, "row": r, "box": box, "first": first})
    return sorted(out, key=lambda b: b["first"])


def fetch(block: dict, out: Path) -> float:
    """Read one block; returns the share of it the flight covers."""
    import rasterio
    import rasterio.errors
    from rasterio.transform import from_origin
    from rasterio.windows import Window

    ask = Window(block["col"] * BLOCK, block["row"] * BLOCK, BLOCK, BLOCK)
    for attempt in range(6):
        try:
            with rasterio.Env(**REMOTE), rasterio.open("/vsicurl/" + block["url"]) as src:
                got = src.read(window=ask.intersection(Window(0, 0, src.width, src.height)))
            break
        except rasterio.errors.RasterioIOError:
            if attempt == 5:
                raise
            time.sleep(4 * 2**attempt)
    data = np.zeros((5, BLOCK, BLOCK), np.uint8)
    data[:, :got.shape[1], :got.shape[2]] = got
    tmp = out.with_suffix(".part.tif")
    with rasterio.open(tmp, "w", driver="GTiff", width=BLOCK, height=BLOCK, count=5, dtype="uint8", crs=CRS,
                       transform=from_origin(block["box"][0], block["box"][3], CELL, CELL), tiled=True, blockxsize=256,
                       blockysize=256, compress="deflate", predictor=2) as dst:
        dst.write(data)
    os.replace(tmp, out)
    return float((data[4] > 0).mean())


def ordered(buildings: list[dict], tiles: list) -> list[dict]:
    """Buildings in the order the LiDAR tiles come in."""
    boxes = [t[2] for t in tiles]

    def rank(b):
        lon, lat = b["lonlat"]
        return next((k for k, x in enumerate(boxes) if x["minX"] <= lon <= x["maxX"] and x["minY"] <= lat <= x["maxY"]), 999)

    return sorted(buildings, key=rank)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--buildings", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--first", type=Path, help="LiDAR tile list: its order decides which ground comes first")
    args = parser.parse_args()
    buildings = json.loads(args.buildings.read_text())["buildings"]
    if args.first:
        buildings = ordered(buildings, json.loads(args.first.read_text()))
    boxes = np.array([[min(p[0] for p in b["utm"]) - MARGIN_M, min(p[1] for p in b["utm"]) - MARGIN_M,
                       max(p[0] for p in b["utm"]) + MARGIN_M, max(p[1] for p in b["utm"]) + MARGIN_M] for b in buildings])
    args.out.mkdir(parents=True, exist_ok=True)
    plan_path, index_path = args.out / "plan.json", args.out / "index.json"
    if plan_path.exists():
        plan = json.loads(plan_path.read_text())
    else:
        plan = {}
        for key, flight in FLIGHTS.items():
            for b in blocks(tile_index(flight), boxes):
                plan[f"{key}/{b['box'][0]:.0f}_{b['box'][3]:.0f}"] = b
        plan = dict(sorted(plan.items(), key=lambda t: t[1]["first"]))
        save(plan_path, plan)
    index = json.loads(index_path.read_text()) if index_path.exists() else {}
    for key in FLIGHTS:
        (args.out / key).mkdir(exist_ok=True)
    lock = threading.Lock()
    failed = []

    def one(name: str) -> None:
        out = args.out / f"{name}.tif"
        if name in index and out.exists():
            return
        started = time.time()
        try:
            share = round(fetch(plan[name], out), 4)
        except Exception as exc:  # left for the next pass
            failed.append(name)
            print(f"{name}: FAILED {type(exc).__name__}: {exc}", flush=True)
            return
        with lock:
            index[name] = share
            save(index_path, index)
            print(f"{len(index)}/{len(plan)} {name}: cover {share:.3f}, {time.time() - started:.0f} s, "
                  f"{out.stat().st_size / 1e6:.1f} MB", flush=True)

    with ThreadPoolExecutor(WORKERS) as pool:
        list(pool.map(one, plan))
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())

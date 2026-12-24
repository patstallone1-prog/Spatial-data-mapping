#!/usr/bin/env python3
"""The LiDAR of the area as rasters on the photographs' own 0.25 m grid, one tile at a time.

    python tools/vision/roofs/rasters.py --tiles laz.json --buildings buildings.json --out rasters/

USGS flew San Francisco in spring 2023 at 70 to 100 points a square metre and published it in the public
domain as 500 m LAZ tiles (CA_SanFrancisco_1_B23). A quarter-metre cell therefore holds about five
returns: enough to see a skylight's kerb. Each tile is downloaded, turned into a five-band GeoTIFF
(EPSG:6339, centimetres) and deleted, so the pass never holds more than one tile (about 150 MB) on the
disk nor 500 MB in memory. A finished tile is never done again.

Bands: 1 top (highest return), 2 middle (median), 3 low (lowest), 4 returns in the cell x 100 + share of
them that were one of several from one pulse (leaves, edges) in percent, 5 mean strength of the returns
(1064 nm). Beside each: ``<tile>.ground.npz``, the ground on a 1 m grid. Only cells within ``REACH_M`` of
a footprint are kept. ``<tile>.top.npz`` holds the highest return and the share of multiple returns over the
whole tile at 0.5 m, for the wall job.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

CELL = 0.25
REACH_M = 8.0
CRS = "EPSG:6339"
NODATA = -32768
SLICES = 5
PIECES = 10
USER_AGENT = "asset-fetch/1.0"
NOISE = (7, 18)


def _piece(url: str, path: Path, first: int, last: int, tries: int = 12) -> None:
    """Bytes ``first..last`` into ``path``, carrying on from what is already there."""
    want = last - first + 1
    failures = 0
    while True:
        have = path.stat().st_size if path.exists() else 0
        if have >= want:
            return
        request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Range": f"bytes={first + have}-{last}"})
        try:
            with urllib.request.urlopen(request, timeout=45) as reply:
                if reply.status != 206:
                    raise OSError("the server does not serve ranges")
                with path.open("ab") as out:
                    while chunk := reply.read(1 << 18):
                        out.write(chunk)
                        failures = 0
        except OSError:
            failures += 1
            if failures >= tries:
                raise
            time.sleep(min(120, 3 * 2**failures))


def download(url: str, path: Path, size: int, pieces: int = PIECES) -> None:
    """Fetch in a few ranges at once; what a killed run left behind is carried on from, not redone."""
    if path.exists() and path.stat().st_size == size:
        return
    step = -(-size // pieces)
    parts = [(path.with_suffix(f".p{i:02d}"), i * step, min(size, (i + 1) * step) - 1) for i in range(pieces)]
    with ThreadPoolExecutor(pieces) as pool:
        list(pool.map(lambda p: _piece(url, *p), parts))
    tmp = path.with_suffix(".whole")
    with tmp.open("wb") as out:
        for part, _, _ in parts:
            with part.open("rb") as src:
                shutil.copyfileobj(src, out, 1 << 20)
    if tmp.stat().st_size != size:
        raise OSError(f"{url}: {tmp.stat().st_size} bytes, not {size}")
    os.replace(tmp, path)
    for part, _, _ in parts:
        part.unlink()


def plane_map(bounds, src_crs: str, dst_crs: str):
    """A quadratic that carries tile coordinates to the raster's grid; better than 1 mm over 500 m."""
    from rasterio.warp import transform

    x0, y0, x1, y1 = bounds
    gx, gy = np.meshgrid(np.linspace(x0, x1, 9), np.linspace(y0, y1, 9))
    tx, ty = transform(src_crs, dst_crs, gx.ravel().tolist(), gy.ravel().tolist())
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2

    def basis(x, y):
        u, v = (x - cx) / 500, (y - cy) / 500
        return np.column_stack([np.ones_like(u), u, v, u * v, u * u, v * v])

    ox, oy = float(np.mean(tx)), float(np.mean(ty))
    a = basis(gx.ravel(), gy.ravel())
    kx = np.linalg.lstsq(a, np.asarray(tx) - ox, rcond=None)[0]
    ky = np.linalg.lstsq(a, np.asarray(ty) - oy, rcond=None)[0]
    worst = max(np.abs(a @ kx + ox - tx).max(), np.abs(a @ ky + oy - ty).max())

    def carry(x, y):
        b = basis(x, y)
        return b @ kx + ox, b @ ky + oy

    return carry, worst


def grid_points(cell: np.ndarray, z_cm: np.ndarray, multi: np.ndarray, strength: np.ndarray, cells: int):
    """Per cell: top, middle, low, count, share multiple, mean strength."""
    n = np.bincount(cell, minlength=cells)
    share = np.bincount(cell, weights=multi, minlength=cells)
    power = np.bincount(cell, weights=strength, minlength=cells)
    key = (cell.astype(np.int64) << 20) | (z_cm.astype(np.int64) + 500_000)
    key.sort()
    z = (key & 0xFFFFF).astype(np.int32) - 500_000
    del key
    end = np.cumsum(n)
    start = end - n
    has = n > 0
    top = np.full(cells, NODATA, np.int16)
    mid, low = top.copy(), top.copy()
    top[has] = z[end[has] - 1]
    low[has] = z[start[has]]
    mid[has] = z[(start[has] + end[has] - 1) // 2]
    safe = np.maximum(n, 1)
    return top, mid, low, n, (100 * share / safe).round().astype(np.int16), (power / safe).round()


def near_buildings(buildings: list[dict], left: float, top: float, rows: int, cols: int) -> np.ndarray:
    import cv2

    mask = np.zeros((rows, cols), np.uint8)
    for b in buildings:
        ring = np.array([[(x - left) / CELL, (top - y) / CELL] for x, y in b["utm"]])
        if ring[:, 0].max() < -40 or ring[:, 1].max() < -40 or ring[:, 0].min() > cols + 40 or ring[:, 1].min() > rows + 40:
            continue
        cv2.fillPoly(mask, [np.round(ring).astype(np.int32)], 1)
    k = int(REACH_M / CELL)
    return cv2.dilate(mask, np.ones((2 * k + 1, 2 * k + 1), np.uint8)) > 0


def source_crs(head) -> str:
    """The tile's own horizontal system, out of its header (without a projection library)."""
    for record in [*head.vlrs, *(head.evlrs or [])]:
        text = getattr(record, "string", None)
        if text and "PROJCS" in text:
            text = text.strip("\x00 ")
            if text.startswith("COMPD_CS"):   # only the plane part: heights are already NAVD88 metres
                a = text.index("PROJCS")
                depth = 0
                for i in range(a, len(text)):
                    depth += (text[i] == "[") - (text[i] == "]")
                    if depth == 0 and text[i] == "]":
                        return text[a:i + 1]
            return text
    return "EPSG:7131"


def make_tile(laz: Path, buildings: list[dict], out: Path) -> dict:
    import laspy
    import rasterio
    from rasterio.transform import from_origin

    with laspy.open(laz) as reader:
        head = reader.header
        carry, worst = plane_map((*head.mins[:2], *head.maxs[:2]), source_crs(head), CRS)
        corners = carry(np.array([head.mins[0], head.maxs[0]] * 2), np.array([head.mins[1]] * 2 + [head.maxs[1]] * 2))
        left = np.floor(corners[0].min())
        top = np.ceil(corners[1].max())
        cols = int(np.ceil(corners[0].max()) - left) * 4
        rows = int(top - np.floor(corners[1].min())) * 4
        keep = near_buildings(buildings, left, top, rows, cols)
        total = head.point_count
        cell = np.empty(total, np.int32)
        z_cm, strength, multi = np.empty(total, np.int32), np.empty(total, np.uint16), np.empty(total, np.uint8)
        ground = np.full((rows // 4) * (cols // 4), np.inf, np.float32)
        coarse = (rows // 2) * (cols // 2)   # the whole tile at 0.5 m: skylines and street trees, for the wall job
        high, seen, several = np.full(coarse, NODATA, np.int16), np.zeros(coarse, np.int32), np.zeros(coarse, np.int32)
        used = 0
        for chunk in reader.chunk_iterator(1_500_000):
            kind = np.asarray(chunk.classification)
            x, y = carry(np.asarray(chunk.x), np.asarray(chunk.y))
            c = np.floor((x - left) / CELL).astype(np.int32)
            r = np.floor((top - y) / CELL).astype(np.int32)
            inside = (c >= 0) & (c < cols) & (r >= 0) & (r < rows) & ~np.isin(kind, NOISE)
            z = np.asarray(chunk.z)
            floor = inside & (kind == 2)
            np.minimum.at(ground, (r[floor] // 4) * (cols // 4) + c[floor] // 4, z[floor])
            half = (r[inside] // 2) * (cols // 2) + c[inside] // 2
            np.maximum.at(high, half, np.round(z[inside] * 100).astype(np.int16))
            seen += np.bincount(half, minlength=coarse).astype(np.int32)
            several += np.bincount(half[np.asarray(chunk.number_of_returns)[inside] > 1], minlength=coarse).astype(np.int32)
            inside[inside] = keep[r[inside], c[inside]]
            m = int(inside.sum())
            cell[used:used + m] = r[inside] * cols + c[inside]
            z_cm[used:used + m] = np.round(z[inside] * 100)
            strength[used:used + m] = np.asarray(chunk.intensity)[inside]
            multi[used:used + m] = np.asarray(chunk.number_of_returns)[inside] > 1
            used += m
    bands = np.full((5, rows, cols), NODATA, np.int16)
    step = -(-rows // SLICES)
    scale = 65535 if used and strength[:used].max() > 4095 * 4 else 4095
    for s in range(SLICES):
        a, b = s * step, min(rows, (s + 1) * step)
        if a >= b:
            break
        pick = np.nonzero((cell[:used] >= a * cols) & (cell[:used] < b * cols))[0]
        if not pick.size:
            continue
        hi, mid, low, n, share, power = grid_points(cell[pick] - a * cols, z_cm[pick], multi[pick], strength[pick], (b - a) * cols)
        shape = (b - a, cols)
        bands[0, a:b], bands[1, a:b], bands[2, a:b] = hi.reshape(shape), mid.reshape(shape), low.reshape(shape)
        bands[3, a:b] = np.where(n > 0, np.minimum(n, 300) * 100 + np.minimum(share, 99), 0).reshape(shape)
        bands[4, a:b] = np.where(n > 0, power * (10000 / scale), 0).reshape(shape)
        del pick
    tmp = out.with_suffix(".part.tif")
    with rasterio.open(tmp, "w", driver="GTiff", width=cols, height=rows, count=5, dtype="int16", crs=CRS, nodata=NODATA,
                       transform=from_origin(left, top, CELL, CELL), tiled=True, blockxsize=256, blockysize=256,
                       compress="deflate", predictor=2) as dst:
        dst.write(bands)
    g = ground.reshape(rows // 4, cols // 4)
    np.savez_compressed(out.with_suffix(".ground.npz"), z=np.where(np.isfinite(g), np.round(g * 100), NODATA).astype(np.int16),
                        left=left, top=top)
    np.savez_compressed(out.with_suffix(".top.npz"), top=high.reshape(rows // 2, cols // 2), left=left, top_edge=top, step=0.5,
                        multi=(100 * several / np.maximum(seen, 1)).round().astype(np.uint8).reshape(rows // 2, cols // 2))
    os.replace(tmp, out)
    return {"points": int(total), "used": int(used), "map_error_m": float(worst), "strength_scale": scale,
            "bounds": [left, top - rows * CELL, left + cols * CELL, top]}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--tiles", required=True, type=Path)
    parser.add_argument("--buildings", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    buildings = json.loads(args.buildings.read_text())["buildings"]
    index_path = args.out / "index.json"
    index = json.loads(index_path.read_text()) if index_path.exists() else {}
    tiles = [(t[0].rsplit("_", 1)[1][:-4], t[0], t[1]) for t in json.loads(args.tiles.read_text())]
    tiles.sort(key=lambda t: t[0] in index)   # a tile made before the skyline grid existed is done over last
    for name, url, size in tiles:
        out = args.out / f"{name}.tif"
        if name in index and out.exists() and out.with_suffix(".top.npz").exists():
            continue
        started = time.time()
        laz = args.out / f"{name}.laz"
        try:
            download(url, laz, size)
            fetched = time.time() - started
            index[name] = make_tile(laz, buildings, out) | {"source": url}
        except Exception as exc:  # one bad tile must not end the pass; it is tried again on the next run
            print(f"{name}: FAILED {type(exc).__name__}: {exc}", flush=True)
            continue
        laz.unlink(missing_ok=True)
        tmp = index_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(index))
        os.replace(tmp, index_path)
        print(f"{name}: {index[name]['points'] / 1e6:.1f} M points, fetch {fetched:.0f} s, all {time.time() - started:.0f} s, "
              f"{out.stat().st_size / 1e6:.0f} MB", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

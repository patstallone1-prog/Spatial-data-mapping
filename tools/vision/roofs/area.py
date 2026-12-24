#!/usr/bin/env python3
"""The buildings the roof job works on: every footprint of the city-mode districts.

    python tools/vision/roofs/area.py --payload sf-corridor-3d.json --grid city-neighbourhoods.json --out buildings.json

Each building keeps its id, district, city block (from the parcel number), height, ground position and
its outline in UTM 10N metres (EPSG:6339, the grid of the photographs), so that nothing downstream needs
the 33 MB payload or a projection library.
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np

CRS = "EPSG:6339"


def district_of(grid: dict, lon: float, lat: float) -> str | None:
    col = int((lon - grid["west"]) * grid["metres_per_lon"] // grid["cell_m"])
    row = int((lat - grid["south"]) * 111_320 // grid["cell_m"])
    if not (0 <= row < len(grid["grid"]) and 0 <= col < grid["cols"]):
        return None
    code = grid["grid"][row][col]
    return None if code == "." else grid["names"][ord(code) - 65]


def ring_area(ring: list) -> float:
    return abs(sum(ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1] for i in range(len(ring)))) / 2


def streets(payload: dict, project) -> list[tuple[str, float, float, float, float]]:
    """Street centreline pieces: name and both ends."""
    out = []
    for way in payload["ways"]:
        if way.get("kind") != "street" or len(way.get("points") or []) < 2:
            continue
        xs, ys = project([p[0] for p in way["points"]], [p[1] for p in way["points"]])
        out += [(way.get("name") or "", xs[i], ys[i], xs[i + 1], ys[i + 1]) for i in range(len(xs) - 1)]
    return out


def streets_near(payload: dict, project, found: list[dict]) -> list[list[float]]:
    """Street pieces inside the buildings' box: their asphalt is the grey card the photographs are balanced on."""
    xs, ys = [b["utm"][0][0] for b in found], [b["utm"][0][1] for b in found]
    return [[round(v, 1) for v in p[1:]] for p in streets(payload, project)
            if min(xs) < p[1] < max(xs) and min(ys) < p[2] < max(ys)]


def front_of(ring: list, street: str | None, pieces: np.ndarray, names: list[str]) -> dict | None:
    """The side of the outline that faces its street: the outward bearing of that side (degrees clockwise
    from north), the street and how it was chosen (the address's own street when it passes within 45 m)."""
    pts = np.asarray(ring)
    centre = pts.mean(0)
    a, d = pieces[:, :2], pieces[:, 2:] - pieces[:, :2]
    t = np.clip(((centre - a) * d).sum(1) / np.maximum((d * d).sum(1), 1e-9), 0, 1)
    near = a + d * t[:, None]
    dist = np.hypot(*(near - centre).T)
    basis = "nearest street"
    pick = int(dist.argmin())
    if street:
        own = [i for i in np.nonzero(dist < 45)[0] if names[i].lower() == street.lower()]
        if own:
            pick, basis = min(own, key=lambda i: dist[i]), "address"
    if dist[pick] > 80:
        return None
    to_street = near[pick] - centre
    best = None
    for i in range(len(pts)):
        edge = pts[(i + 1) % len(pts)] - pts[i]
        length = float(np.hypot(*edge))
        if length < 1.5:
            continue
        out = np.array([edge[1], -edge[0]]) / length   # rings are counter-clockwise
        score = float(out @ to_street) / max(float(np.hypot(*to_street)), 1e-6) * min(length, 12) ** 0.5
        if best is None or score > best[0]:
            best = (score, out)
    if best is None:
        return None
    return {"bearing": round(math.degrees(math.atan2(best[1][0], best[1][1])) % 360, 1), "street": names[pick] or None,
            "basis": basis}


def buildings(payload: dict, grid: dict, project) -> list[dict]:
    """``project(lons, lats) -> (xs, ys)``. Outlines are open rings, counter-clockwise."""
    out = []
    city = set(grid["city_area"])
    pieces = streets(payload, project)
    names = [p[0] for p in pieces]
    lines = np.array([p[1:] for p in pieces], float).reshape(-1, 4)
    for way in payload["ways"]:
        if way.get("kind") != "building" or way.get("underground") or not way.get("osm_id"):
            continue
        district = district_of(grid, *way["centroid"])
        if district not in city:
            continue
        ring = way["points"][:-1] if way["points"][0] == way["points"][-1] else way["points"]
        if len(ring) < 3:
            continue
        xs, ys = project([p[0] for p in ring], [p[1] for p in ring])
        utm = [[round(x, 3), round(y, 3)] for x, y in zip(xs, ys, strict=True)]
        if sum(utm[i - 1][0] * utm[i][1] - utm[i][0] * utm[i - 1][1] for i in range(len(utm))) < 0:
            utm.reverse()
        parcel = str((way.get("parcel") or {}).get("blklot") or "")
        out.append({"id": str(way["osm_id"]), "district": district, "block": parcel[:4] or None,
                    "height_m": way.get("height_m"), "height_source": way.get("height_source"),
                    "archetype": way.get("archetype"), "lonlat": way["centroid"], "utm": utm,
                    "front": front_of(utm, (way.get("address") or {}).get("street"), lines, names) if len(lines) else None,
                    "area_m2": round(ring_area(utm), 1)})
    seen: dict[str, dict] = {}
    for b in out:
        seen.setdefault(b["id"], b)
    return sorted(seen.values(), key=lambda b: (b["district"], b["block"] or "", int(b["id"])))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--payload", required=True, type=Path)
    parser.add_argument("--grid", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    from rasterio.warp import transform

    payload = json.loads(args.payload.read_text())

    def project(lon, lat):
        return transform("EPSG:4326", CRS, lon, lat)

    found = buildings(payload, json.loads(args.grid.read_text()), project)
    args.out.write_text(json.dumps({"schema": "kerbside.roof_buildings/1", "crs": CRS, "buildings": found, "streets": streets_near(payload, project, found)},
                                   separators=(",", ":")))
    print(len(found), "buildings", args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

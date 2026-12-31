#!/usr/bin/env python3
"""The living city's streets and buildings for all of City mode's area, without their geometry.

City mode draws a window of the area at a time (docs/124 section 2), but the living city has to
know the whole of it at once: people live in Cow Hollow and work on Polk, a car driven from the
Marina into Pacific Heights keeps its trip, and the district is built once, never rebuilt under
the people in it (a rebuild cleared every driver's car). This writes the ways the city reads
(docs/city/view.mjs buildDistrict) for the four neighbourhoods -- buildings, streets and the
walks -- with only the fields it reads, from the payload the windows are cut from:

    docs/city/area-ways.json

The page merges them under the first window's own ways (module 30 ``regionData``): a way the
window drew keeps the window's copy, with the page's drawn widths and doors.

    .venv/bin/python tools/build_city_area_ways.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from smc.buildings.tenants import apply_review  # noqa: E402

PAYLOAD = ROOT / "docs" / "sf-corridor-3d.json"
AREA = ROOT / "docs" / "city-neighbourhoods.json"
OUT = ROOT / "docs" / "city" / "area-ways.json"
#: The businesses looked at one by one: a payload made before the rule (smc/buildings/tenants.py) is put right here.
REVIEWED = ROOT / "tools" / "city" / "tenants-reviewed.json"

#: A street's width past the area's edge: the streets that bound it are its own.
MARGIN_DEG = 0.0012
WALKS = {"sidewalk", "path", "crossing", "footway"}
BUILDING_FIELDS = ("osm_id", "kind", "name", "height_m", "centroid", "points", "archetype", "address", "shops", "tags")
STREET_FIELDS = ("osm_id", "kind", "name", "points", "lanes", "osm_oneway", "road_m", "service", "busway",
                 "parking_sides", "tunnel_kind", "cycleway", "cycleway_left", "cycleway_right", "cycleway_both")


def _round(points):
    return [[round(p[0], 6), round(p[1], 6)] for p in points]


def _inside(points, box):
    w, s, e, n = box
    return any(w <= p[0] <= e and s <= p[1] <= n for p in points)


def slim(way: dict) -> dict | None:
    kind = way.get("kind")
    if kind == "building":
        out = {k: way[k] for k in BUILDING_FIELDS if way.get(k) not in (None, [], "")}
        if "address" in out:
            out["address"] = {"formatted": (way["address"] or {}).get("formatted")}
        if "tags" in out:
            out["tags"] = {"building": (way["tags"] or {}).get("building")}
        out["points"] = _round(way["points"])
        out["centroid"] = [round(way["centroid"][0], 6), round(way["centroid"][1], 6)]
        out["height_m"] = round(float(way.get("height_m") or 6), 1)
        return out
    if kind == "street":
        out = {k: way[k] for k in STREET_FIELDS if way.get(k) not in (None, [], "")}
        # (A turning lane's own width is worked out from the walk beside it: docs/turning-lanes.mjs.)
        if way.get("lanes") == 1 and way.get("osm_oneway") == "yes" and not way.get("name") and not way.get("service"):
            out.update({k: way[k] for k in ("walk_m", "road_source") if way.get(k)})
        out["points"] = _round(way["points"])
        return out
    if kind in WALKS:
        return {"kind": kind, "points": _round(way["points"])}
    return None


def held_cells(grid: dict):
    """The cells City mode holds (module 30 ``cityNeighbourhoods.held``): the four neighbourhoods'
    own cells, the cells away from every street, and two cells past them -- a border street's far
    kerb. A function of (lon, lat)."""
    rows, cols, cell = int(grid["rows"]), int(grid["cols"]), float(grid["cell_m"])
    area = {chr(65 + grid["names"].index(n)) for n in grid["city_area"]}
    own = [[grid["grid"][r][c] in area or grid["grid"][r][c] == "." for c in range(cols)] for r in range(rows)]
    held = [[False] * cols for _ in range(rows)]
    for r in range(rows):
        for c in range(cols):
            if not own[r][c]:
                continue
            for dr in range(-2, 3):
                for dc in range(-2, 3):
                    if 0 <= r + dr < rows and 0 <= c + dc < cols:
                        held[r + dr][c + dc] = True
    west, south, mpl = float(grid["west"]), float(grid["south"]), float(grid["metres_per_lon"])

    def at(lon, lat):
        c, r = int((lon - west) * mpl // cell), int((lat - south) * 111320.0 // cell)
        return 0 <= r < rows and 0 <= c < cols and held[r][c]
    return at


def build(payload: dict, area_bbox, grid: dict | None = None, reviewed: dict | None = None) -> dict:
    s, w, n, e = area_bbox
    box = (w - MARGIN_DEG, s - MARGIN_DEG, e + MARGIN_DEG, n + MARGIN_DEG)
    holds = held_cells(grid) if grid else None
    ways, counts = [], {}
    for way in payload.get("ways", []):
        pts = way.get("points")
        if not isinstance(pts, list) or len(pts) < 2:
            continue
        if way.get("kind") == "building":
            c = way.get("centroid")
            if not c or not (box[0] <= c[0] <= box[2] and box[1] <= c[1] <= box[3]):
                continue
            # (Not Nob Hill's, the Tenderloin's or North Beach's: the box takes corners of them.)
            if holds and not holds(c[0], c[1]):
                continue
        elif not _inside(pts, box) or (holds and not any(holds(p[0], p[1]) for p in pts)):
            continue
        out = slim(way)
        if out and out["kind"] == "building" and reviewed:
            apply_review(out, reviewed)
        if out:
            ways.append(out)
            counts[out["kind"]] = counts.get(out["kind"], 0) + 1
    return {"schema": "kerbside.city_area_ways/1",
            "about": "The living city's streets and buildings for City mode's whole area (tools/build_city_area_ways.py), "
                     "from the payload the windows are cut from; the page keeps a window's own copy of a way it drew.",
            "source_sha256_16": None, "bbox": [round(v, 6) for v in box], "counts": counts, "ways": ways}


def main() -> int:
    import hashlib
    raw = PAYLOAD.read_bytes()
    area = json.loads(AREA.read_text())
    out = build(json.loads(raw), area["city_area_bbox"], area, json.loads(REVIEWED.read_text()))
    out["source_sha256_16"] = hashlib.sha256(raw).hexdigest()[:16]
    OUT.write_text(json.dumps(out, separators=(",", ":")))
    print(f"{OUT.relative_to(ROOT)}: {out['counts']} ({OUT.stat().st_size / 1e6:.1f} MB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())

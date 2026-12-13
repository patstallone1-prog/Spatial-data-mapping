#!/usr/bin/env python3
"""Lot lines for the walk: the property line along every street, from the city's parcels.

San Francisco's sidewalk runs from the face of the kerb to the property line (Public Works'
recorded sidewalk widths are measured that way). The page lays each street's walk from the kerb
it draws to the line written here (module 08 ``lotLineDistance``, module 09), so the walk ends
where the lots begin -- not a recorded width laid from a kerb that may sit a metre off the right
of way's middle (docs/123).

The parcels (DataSF "Parcels - Active and Retired", acdm-wktn, PDDL) are merged into blocks and
each block's outline is written as one ring of [lon, lat] pairs:

    python3 tools/build_lot_lines.py --parcels parcels.geojson --out docs/lot-lines.json
    python3 tools/build_lot_lines.py --fetch --out docs/lot-lines.json   # asks DataSF for the corridor

Needs shapely.
"""

from __future__ import annotations

import argparse
import json
import math
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
#: The corridor's box (docs/sf-corridor-3d.json bbox) and a few hundred metres round it.
BOX = {"south": 37.7830, "west": -122.4505, "north": 37.8125, "east": -122.3890}
SOURCE = "https://data.sf.gov/resource/acdm-wktn.geojson"
#: Outlines are simplified to within this (m): a lot line is a straight run between corners.
SIMPLIFY_M = 0.15
#: Lots closer than this (m) are one block: a hairline between two parcels is not a street.
JOIN_M = 0.05


def fetch(box: dict = BOX) -> dict:
    where = (f"within_box(shape, {box['north']}, {box['west']}, {box['south']}, {box['east']}) "
             "AND active = true")
    query = urllib.parse.urlencode({"$where": where, "$select": "blklot,shape", "$limit": "60000"})
    request = urllib.request.Request(f"{SOURCE}?{query}", headers={"User-Agent": "kerbside-lot-lines"})
    with urllib.request.urlopen(request, timeout=600) as response:
        return json.load(response)


def lot_lines(parcels: dict, box: dict = BOX) -> dict:
    from shapely.affinity import affine_transform
    from shapely.geometry import Polygon, shape
    from shapely.ops import unary_union

    lat0 = (box["south"] + box["north"]) / 2
    k = 111320.0 * math.cos(math.radians(lat0))
    # lon/lat -> local metres, and back.
    to_m = [k, 0, 0, 111320.0, -box["west"] * k, -box["south"] * 111320.0]
    to_ll = [1 / k, 0, 0, 1 / 111320.0, box["west"], box["south"]]
    lots = []
    for feature in parcels.get("features", []):
        if not feature.get("geometry"):
            continue
        geometry = affine_transform(shape(feature["geometry"]), to_m)
        if not geometry.is_valid:
            geometry = geometry.buffer(0)
        if geometry.is_empty:
            continue
        lots.append(geometry.buffer(JOIN_M))
    merged = unary_union(lots).buffer(-JOIN_M)
    blocks = list(merged.geoms) if hasattr(merged, "geoms") else [merged]
    rings = []
    for block in blocks:
        if block.area < 20:
            continue
        outline = Polygon(block.exterior).simplify(SIMPLIFY_M, preserve_topology=True)
        ring = affine_transform(outline, to_ll).exterior.coords
        flat = []
        for lon, lat in ring:
            flat += [round(lon, 7), round(lat, 7)]
        rings.append(flat)
    return {
        "schema": "kerbside.lot_lines/1",
        "about": "the property line along the streets: each city block's outline, merged from its parcels",
        "source": "DataSF Parcels - Active and Retired (acdm-wktn), active lots",
        "license": "PDDL",
        "bbox": box,
        "simplified_m": SIMPLIFY_M,
        "parcels": len(lots),
        "rings": rings,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--parcels", type=Path, help="a parcels GeoJSON already fetched")
    parser.add_argument("--fetch", action="store_true", help="ask DataSF for the corridor's parcels")
    parser.add_argument("--out", type=Path, default=ROOT / "docs/lot-lines.json")
    args = parser.parse_args()
    if not args.parcels and not args.fetch:
        parser.error("give --parcels or --fetch")
    parcels = json.loads(args.parcels.read_text()) if args.parcels else fetch()
    payload = lot_lines(parcels)
    args.out.write_text(json.dumps(payload, separators=(",", ":")) + "\n")
    points = sum(len(r) // 2 for r in payload["rings"])
    print(f"lot lines: {len(payload['rings'])} blocks, {points} points from {payload['parcels']} lots -> {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

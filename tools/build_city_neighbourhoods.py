#!/usr/bin/env python3
"""Which neighbourhood every spot in City mode's area is in, from the city's own street list.

DataSF's street centrelines ("Streets - Active and Retired", 3psu-pn9h, PDDL) carry each block's
SF Find neighbourhood (``nhood``): Marina, Cow Hollow, Pacific Heights, Russian Hill and the rest.
Cow Hollow has no outline of its own in the city's 41 analysis neighbourhoods (it is part of
"Marina" there), but every street in it is tagged, so the map is drawn from the streets: a grid of
square cells, each given the neighbourhood most of its nearest blocks are in.

The page reads it to name where you are and to bound City mode (module 30); the comparison tests
(tests/test_city_neighbourhoods.py) read it to measure each neighbourhood on its own.

    python3 tools/build_city_neighbourhoods.py --fetch --out docs/city-neighbourhoods.json
    python3 tools/build_city_neighbourhoods.py --streets streets.json --out docs/city-neighbourhoods.json
"""

from __future__ import annotations

import argparse
import json
import math
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = "https://data.sf.gov/resource/3psu-pn9h.json"
#: The grid's box: the four neighbourhoods City mode plays in and a block round them.
BOX = {"south": 37.7840, "west": -122.4500, "north": 37.8125, "east": -122.4100}
#: The neighbourhoods City mode plays in, in the order the game names them.
CITY_AREA = ["Marina", "Cow Hollow", "Pacific Heights", "Russian Hill"]
#: A cell's side (m).
CELL_M = 20.0
#: How many of a cell's nearest blocks vote, and how far a block can be and still vote (m). Past
#: that it is water, the Presidio's woods or a park's middle with no street of its own.
VOTERS = 5
REACH_M = 160.0
#: SF Find's spelling slips, put right.
SPELLING = {"Lower Pacfic Heights": "Lower Pacific Heights", "Presisio": "Presidio"}


def fetch(box: dict = BOX) -> list[dict]:
    where = (f"active = true AND within_box(line, {box['north']}, {box['west']}, {box['south']}, {box['east']})")
    query = urllib.parse.urlencode({"$where": where, "$select": "cnn,streetname,nhood,line", "$limit": "20000"})
    request = urllib.request.Request(f"{SOURCE}?{query}", headers={"User-Agent": "kerbside-neighbourhoods"})
    with urllib.request.urlopen(request, timeout=300) as response:
        return json.load(response)


def _segments(streets: list[dict], box: dict) -> tuple[list[tuple[float, float, float, float]], list[str]]:
    lat0 = (box["south"] + box["north"]) / 2
    k = 111320.0 * math.cos(math.radians(lat0))
    segs, names = [], []
    for row in streets:
        name = SPELLING.get(row.get("nhood") or "", row.get("nhood") or "")
        line = row.get("line") or {}
        if not name or not line:
            continue
        parts = [line["coordinates"]] if line.get("type") == "LineString" else line.get("coordinates", [])
        for part in parts:
            for (alon, alat), (blon, blat) in zip(part, part[1:]):
                segs.append(((alon - box["west"]) * k, (alat - box["south"]) * 111320.0,
                             (blon - box["west"]) * k, (blat - box["south"]) * 111320.0))
                names.append(name)
    return segs, names


def neighbourhoods(streets: list[dict], box: dict = BOX, cell_m: float = CELL_M) -> dict:
    import numpy as np

    lat0 = (box["south"] + box["north"]) / 2
    k = 111320.0 * math.cos(math.radians(lat0))
    cols = int(math.ceil((box["east"] - box["west"]) * k / cell_m))
    rows = int(math.ceil((box["north"] - box["south"]) * 111320.0 / cell_m))
    segs, seg_names = _segments(streets, box)
    if not segs:
        raise ValueError("no tagged streets in the box")
    labels = sorted(set(seg_names))
    seg_label = np.array([labels.index(n) for n in seg_names])
    s = np.array(segs)
    ax, ay, bx, by = s[:, 0], s[:, 1], s[:, 2], s[:, 3]
    dx, dy = bx - ax, by - ay
    ll = np.maximum(dx * dx + dy * dy, 1e-9)
    grid = []
    for r in range(rows):
        cy = (r + 0.5) * cell_m
        line = []
        for c in range(cols):
            cx = (c + 0.5) * cell_m
            t = np.clip(((cx - ax) * dx + (cy - ay) * dy) / ll, 0, 1)
            d = np.hypot(ax + t * dx - cx, ay + t * dy - cy)
            near = np.argsort(d)[:VOTERS]
            near = near[d[near] <= REACH_M]
            if not len(near):
                line.append(".")
                continue
            # The nearest block's vote counts double: a cell beside a street is on its side.
            votes = Counter(seg_label[near].tolist())
            votes[int(seg_label[near[0]])] += 1
            line.append(chr(65 + votes.most_common(1)[0][0]))
        grid.append("".join(line))
    stats = {}
    for i, name in enumerate(labels):
        cells = [(r, c) for r, row in enumerate(grid) for c, ch in enumerate(row) if ch == chr(65 + i)]
        if not cells:
            continue
        rs = [rc[0] for rc in cells]
        cs = [rc[1] for rc in cells]
        stats[name] = {
            "cells": len(cells),
            "area_km2": round(len(cells) * cell_m * cell_m / 1e6, 3),
            # [south, west, north, east]
            "bbox": [round(box["south"] + min(rs) * cell_m / 111320.0, 5), round(box["west"] + min(cs) * cell_m / k, 5),
                     round(box["south"] + (max(rs) + 1) * cell_m / 111320.0, 5), round(box["west"] + (max(cs) + 1) * cell_m / k, 5)],
        }
    area = [n for n in CITY_AREA if n in stats]
    union = [min(stats[n]["bbox"][0] for n in area), min(stats[n]["bbox"][1] for n in area),
             max(stats[n]["bbox"][2] for n in area), max(stats[n]["bbox"][3] for n in area)] if area else None
    return {
        "schema": "kerbside.city_neighbourhoods/1",
        "about": "SF Find neighbourhoods on a grid of square cells, drawn from the city's street centrelines' nhood tags. "
                 "Row 0 is the south edge; a cell's letter is names[code - 65]; '.' is no street within reach.",
        "source": "DataSF Streets - Active and Retired (3psu-pn9h), nhood",
        "license": "PDDL",
        "cell_m": cell_m,
        "south": box["south"], "west": box["west"], "north": box["north"], "east": box["east"],
        "metres_per_lon": round(k, 3),
        "cols": cols, "rows": rows,
        "names": labels,
        "city_area": area,
        "city_area_bbox": union,
        "stats": stats,
        "grid": grid,
    }


def name_at(payload: dict, lon: float, lat: float) -> str | None:
    """The neighbourhood at (lon, lat), or None off the grid or away from every street."""
    c = int((lon - payload["west"]) * payload["metres_per_lon"] // payload["cell_m"])
    r = int((lat - payload["south"]) * 111320.0 // payload["cell_m"])
    if r < 0 or c < 0 or r >= payload["rows"] or c >= payload["cols"]:
        return None
    ch = payload["grid"][r][c]
    return None if ch == "." else payload["names"][ord(ch) - 65]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--streets", type=Path, help="a DataSF streets JSON already fetched")
    parser.add_argument("--fetch", action="store_true", help="ask DataSF for the streets")
    parser.add_argument("--out", type=Path, default=ROOT / "docs" / "city-neighbourhoods.json")
    args = parser.parse_args()
    streets = fetch() if args.fetch or not args.streets else json.loads(args.streets.read_text())
    payload = neighbourhoods(streets)
    args.out.write_text(json.dumps(payload, separators=(",", ":")) + "\n")
    print(json.dumps({n: payload["stats"][n] for n in payload["city_area"]}, indent=1))
    print("city area bbox", payload["city_area_bbox"])


if __name__ == "__main__":
    main()

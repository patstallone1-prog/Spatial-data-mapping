"""What is known of every home one can go into, before any room is laid out in it (docs/221-homes.md).

    python tools/interiors/home_inputs.py --out DIR

The homes are those with a street door in the game (server/live/home-doors.json). For each: its outline, its storeys, where its
windows, garage doors and party walls are, by the page's own rules (scripts/export_interior_envelopes.mjs), and its street door as
the game has it. Written to DIR/inputs.json ({osm id: input}), which plan_homes.py and pick_homes.py read.
"""

from __future__ import annotations

import argparse
import json
import math
import subprocess
from pathlib import Path

from shapely.geometry import Polygon, mapping

ROOT = Path(__file__).resolve().parents[2]
LAT_M = 111320.0


def page_frame(bbox: dict):
    """The page's metres (x east, z south) as longitude and latitude."""
    lon, lat = (bbox["west"] + bbox["east"]) / 2, (bbox["south"] + bbox["north"]) / 2
    per_lon = LAT_M * math.cos(math.radians(lat))
    return lambda x, z: (lon + x / per_lon, lat - z / LAT_M)


def rows(city: dict, doors: dict) -> list[dict]:
    to_lonlat, out = page_frame(city["bbox"]), []
    per_lon = LAT_M * math.cos(math.radians((city["bbox"]["south"] + city["bbox"]["north"]) / 2))
    for way in city["ways"]:
        key = str(way.get("osm_id"))
        if way.get("kind") != "building" or key not in doors or not way.get("points"):
            continue
        lon, lat = way.get("centroid") or way["points"][0]
        ring = [((x - lon) * per_lon, (y - lat) * LAT_M) for x, y in way["points"]]
        x, z, nx, nz = doors[key][0]
        dlon, dlat = to_lonlat(x, z)
        out.append({
            "id": f"osm-{key}", "osm_id": key, "units": "metres", "origin_lon_lat": [lon, lat],
            "name": (way.get("address") or {}).get("formatted") or f"OSM {key}",
            "footprint": mapping(Polygon(ring)), "door": [(dlon - lon) * per_lon, (dlat - lat) * LAT_M], "door_out": [nx, -nz],
            "entrance": None, "height_m": float(way.get("height_m") or 6),
            "neighborhood": (way.get("parcel") or {}).get("analysis_neighborhood"),
            "building": (way.get("tags") or {}).get("building"), "archetype": way.get("archetype"), "shops": bool(way.get("shops")),
        })
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    city = json.loads((ROOT / "docs/sf-corridor-3d.json").read_text())
    doors = json.loads((ROOT / "server/live/home-doors.json").read_text())["homes"]
    listed = rows(city, doors)
    asked = args.out / "asked.json"
    asked.write_text(json.dumps(listed))
    answer = subprocess.run(["node", str(ROOT / "scripts/export_interior_envelopes.mjs"), str(asked), "--with-garages"], cwd=ROOT, capture_output=True, text=True, check=True)
    got = json.loads(answer.stdout)
    homes = {r["osm_id"]: {**r, "envelope": got["buildings"].get(r["id"]), "refused": (got.get("rejected") or {}).get(r["id"])} for r in listed}
    (args.out / "inputs.json").write_text(json.dumps(homes, separators=(",", ":")))
    asked.unlink()
    print(f"{len(homes)} homes, {sum(1 for h in homes.values() if h['envelope'])} with a shell")
    for why in sorted({h["refused"] for h in homes.values() if h["refused"]}):
        print("  refused:", why, sum(1 for h in homes.values() if h["refused"] == why))


if __name__ == "__main__":
    main()

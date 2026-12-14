#!/usr/bin/env python3
"""The four City-mode neighbourhoods side by side: how much of each is drawn from what (docs/124).

City mode plays in the Marina, Cow Hollow, Pacific Heights and Russian Hill. The Marina was built
first and by hand; the others should be drawn as well. Every measure here is taken from the same
committed data the page draws from, cut by neighbourhood (docs/city-neighbourhoods.json):

- **coverage** -- a share of things that have the detail (buildings with a measured height, shops
  with a storefront plan, streets with the city's kerb lines, trees with a measured crown). These
  should be alike in every neighbourhood; tests/test_neighbourhood_parity.py holds each to the
  Marina's.
- **density** -- how much there is (lights per km of street, buildings per km²). Real streets
  differ, so these are reported, not held.

Written to docs/neighbourhood-parity.json:

    python3 tools/neighbourhood_parity.py              # write the report
    python3 tools/neighbourhood_parity.py --print      # and print the table
"""

from __future__ import annotations

import argparse
import glob
import importlib.util
import itertools
import json
import math
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("build_city_neighbourhoods", ROOT / "tools" / "build_city_neighbourhoods.py")
_nb = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_nb)

#: Heights read from the lidar, not guessed: the city's own median (DataSF ynuv-fyni), a 3dfier
#: fit, or OpenStreetMap's height from the city's building import -- 39 of 40 such buildings in Cow
#: Hollow, Pacific Heights and Russian Hill sit on a DataSF lidar footprint and agree with its
#: median to 0.27 m (median; p90 0.44 m), 2026-12-13: the enrichment's match missed them, the
#: height is the same survey's.
MEASURED_HEIGHTS = {"datasf_lidar_median_height", "3dfier_lod12", "osm_height"}
#: Each coverage measure, what it is a share of, and how alike it must be held (the least share of
#: the Marina's that another neighbourhood may have; tests/test_neighbourhood_parity.py).
COVERAGE = {
    "buildings_measured_height": ("buildings whose height is read from the lidar", 0.95),
    "buildings_coloured": ("buildings with a wall colour", 0.85),
    "buildings_facade": ("buildings with a facade reading", 0.85),
    "buildings_addressed": ("buildings with an address", 0.9),
    "buildings_room_plan": ("buildings with an inferred room plan (sf-corridor-interiors)", 0.9),
    "homes_window_openings": ("homes with window openings read from photographs", 0.55),
    "shops_storefront_plan": ("buildings with shops that have a storefront exterior plan", 0.85),
    "shops_tenant_names": ("buildings with shops whose tenants are named (OSM and Overture everywhere)", 0.8),
    "shops_opening_hours": ("buildings with shops whose real opening hours are known", 0.6),
    "shops_observed_front": ("buildings with shops whose storefront was read from photographs", 0.6),
    "streets_kerb_lines": ("street length with the city's kerb lines both sides", 0.85),
    "streets_parking_census": ("street length counted by the SFMTA parking census", 0.8),
    "streets_lot_lines": ("street length with a lot line beside it", 0.85),
    "junctions_ramps": ("junctions with the city's curb-ramp records", 0.85),
    "junctions_high_confidence": ("junctions drawn with high confidence (docs/74)", 0.85),
    # (Measured for all four by the same run and rule: a crown is read where its tree has room, half
    # way to the next at least 1.5 m, so the closer-planted streets of Pacific Heights and Russian
    # Hill -- 1.5 to 1.9 times the Marina's trees a km -- have fewer to read.)
    "trees_measured_crown": ("surveyed street trees whose crown is read from the lidar", 0.55),
    "homes_census_tract": ("homes in a census tract with its own household profile", 0.95),
    "stops_served": ("the city's bus stops with a Muni line running to them in the game", 0.85),
}
#: Coverage measures not yet alike, each with why and the work that closes it (docs/124 names
#: them). The tests hold the rest; these are reported until their run is done.
PENDING = {
    "shops_opening_hours": "OpenStreetMap and All the Places were read for the whole area, then Google Places for the "
                           "first ~120 unnamed-hours tenants (scripts/fetch_google_hours.py; 31 matched): Cow Hollow 8%, "
                           "Pacific Heights 16%. The project's Places Text Search quota is 100 a day; the rest (~840 "
                           "tenants) are asked as the quota allows, then build_opening_hours.py is run again",
    "shops_observed_front": "Opus readings of the three's fronts were started 2026-12-13 (41 read, then deferred by the "
                            "owner): every shop front there already has an inferred plan with its tenant's name "
                            "(shops_storefront_plan); the photo reading of the rest is a later paid run (~$0.25 a front)",
}


def _streets_m(points, frame):
    total = 0.0
    for (alon, alat), (blon, blat) in itertools.pairwise(points):
        total += math.hypot((blon - alon) * frame, (blat - alat) * 111320.0)
    return total


def _sample(points, step_m, frame):
    """Points along a line every ``step_m`` (lon, lat)."""
    out = []
    for (alon, alat), (blon, blat) in itertools.pairwise(points):
        d = math.hypot((blon - alon) * frame, (blat - alat) * 111320.0)
        n = max(1, int(d // step_m))
        for i in range(n):
            t = (i + 0.5) / n
            out.append((alon + (blon - alon) * t, alat + (blat - alat) * t, d / n))
    return out


class Grid:
    """Points near lines: a coarse bucket grid in metres."""

    def __init__(self, cell_m=40.0, frame=88000.0):
        self.cell, self.frame, self.buckets = cell_m, frame, defaultdict(list)

    def _key(self, lon, lat):
        return int(lon * self.frame // self.cell), int(lat * 111320.0 // self.cell)

    def add_line(self, points):
        for lon, lat, _ in _sample(points, 4.0, self.frame):
            self.buckets[self._key(lon, lat)].append((lon, lat))

    def add_point(self, lon, lat):
        self.buckets[self._key(lon, lat)].append((lon, lat))

    def near(self, lon, lat, reach_m):
        kx, ky = self._key(lon, lat)
        r = math.ceil(reach_m / self.cell)
        for dx in range(-r, r + 1):
            for dy in range(-r, r + 1):
                for plon, plat in self.buckets.get((kx + dx, ky + dy), ()):
                    if math.hypot((plon - lon) * self.frame, (plat - lat) * 111320.0) <= reach_m:
                        return True
        return False


def measure(root: Path = ROOT) -> dict:
    grid = json.loads((root / "docs" / "city-neighbourhoods.json").read_text())
    names = grid["city_area"]
    frame = grid["metres_per_lon"]

    def nb(lon, lat):
        n = _nb.name_at(grid, lon, lat)
        return n if n in names else None

    counts = {n: defaultdict(float) for n in names}

    def tally(name, key, value=1.0):
        if name:
            counts[name][key] += value

    # ---- buildings and streets (the corridor's cells) ----
    buildings, streets, seen = {}, [], set()
    for path in sorted(glob.glob(str(root / "docs/cells/sf-corridor-3d/*.json"))):
        for _, way in json.loads(Path(path).read_text()).get("ways", []):
            key = way.get("osm_id")
            if way.get("kind") == "building" and way.get("centroid"):
                if key in buildings:
                    continue
                name = nb(*way["centroid"])
                if name:
                    buildings[key] = (name, way)
            elif way.get("kind") == "street" and not way.get("service") and way.get("tunnel_kind") != "underground":
                if key in seen or len(way.get("points") or []) < 2:
                    continue
                seen.add(key)
                streets.append(way["points"])
    shops_of = {str(k): v for k, v in buildings.items() if (v[1].get("shops") or [])}
    homes_of = {str(k): v for k, v in buildings.items() if not v[1].get("shops") and v[1].get("archetype") not in ("civic", "industrial", "garage")}

    def load(name):
        p = root / "docs" / name
        return json.loads(p.read_text()) if p.exists() else {}

    exteriors = load("storefront-exteriors.json").get("buildings", {})
    # Read from photographs (the kerbfront lab, docs/69): replica_status "observed_storefront...".
    observed = {k for k, v in exteriors.items() if str(v.get("replica_status", "")).startswith("observed")}
    names_file = load("sf-corridor-storefront-names.json").get("buildings", {})
    hours = load("city/opening-hours.json").get("places", {})
    openings = load("sf-corridor-home-openings.json").get("buildings", {})
    plans = load("sf-corridor-interiors.json").get("buildings", {})
    for bid, (name, way) in buildings.items():
        sid = str(bid)
        tally(name, "buildings")
        tally(name, "buildings_measured_height", way.get("height_source") in MEASURED_HEIGHTS)
        tally(name, "buildings_coloured", bool(way.get("colour")))
        tally(name, "buildings_facade", bool(way.get("facade")))
        tally(name, "buildings_addressed", bool(way.get("address")))
        tally(name, "buildings_room_plan", sid in plans)
        if sid in shops_of:
            tally(name, "shops")
            tally(name, "shops_storefront_plan", sid in exteriors)
            tally(name, "shops_tenant_names", sid in names_file)
            tally(name, "shops_opening_hours", sid in hours)
            tally(name, "shops_observed_front", sid in observed)
        elif sid in homes_of:
            tally(name, "homes")
            tally(name, "homes_window_openings", sid in openings)

    # ---- the streets and what runs beside them ----
    official = Grid(frame=frame)
    ramps = Grid(frame=frame)
    for path in sorted(glob.glob(str(root / "docs/cells/sf-corridor-official/*.json"))):
        data = json.loads(Path(path).read_text())
        for _, line in data.get("curb_lines", []):
            official.add_line(line["p"])
        for _, ramp in data.get("curb_ramps", []):
            ramps.add_point(*ramp["p"])
    census = Grid(frame=frame)
    for seg in load("sf-corridor-parking-census.json").get("segments", []):
        census.add_line(seg["p"])
    lots = Grid(frame=frame)
    for ring in load("lot-lines.json").get("rings", []):
        lots.add_line(list(zip(ring[0::2], ring[1::2], strict=False)))
    for pts in streets:
        for lon, lat, d in _sample(pts, 10.0, frame):
            name = nb(lon, lat)
            if not name:
                continue
            tally(name, "street_m", d)
            # Both sides: a kerb line within 14 m of the middle on either hand (most streets are
            # 10-25 m kerb to kerb). Approximated as two kerb points found round the sample.
            tally(name, "streets_kerb_lines", d if official.near(lon, lat, 14.0) else 0.0)
            tally(name, "streets_parking_census", d if census.near(lon, lat, 12.0) else 0.0)
            tally(name, "streets_lot_lines", d if lots.near(lon, lat, 22.0) else 0.0)

    # ---- junctions: the confidence report names each (docs/74) ----
    conf = load("marina-confidence.json")
    for j in conf.get("intersections", []):
        name = nb(j["lon"], j["lat"])
        tally(name, "junctions")
        tally(name, "junctions_high_confidence", j["band"] == "high")
        tally(name, "junctions_ramps", ramps.near(j["lon"], j["lat"], 25.0))
    for i in conf.get("islands", []):
        tally(nb(i["lon"], i["lat"]), "islands")

    # ---- trees ----
    for path in sorted(glob.glob(str(root / "docs/sf-tree-survey/*.json"))):
        data = json.loads(Path(path).read_text())
        if not isinstance(data, list):
            continue   # the index
        for tree in data:
            name = nb(*tree["p"])
            tally(name, "trees")
            tally(name, "trees_measured_crown", bool(tree.get("profile")))

    # ---- furniture: lights, racks, stops ----
    for path in sorted(glob.glob(str(root / "docs/cells/sf-corridor-furniture/*.json"))):
        data = json.loads(Path(path).read_text())
        for layer, items in data.items():
            if "light" not in layer:
                continue
            for _, item in items:
                if item.get("p"):
                    tally(nb(*item["p"][:2]), "street_lights")
    for rack in load("bike-racks.json").get("racks", []):
        tally(nb(*rack["p"]), "bike_racks")
    served = set()
    for line in load("city/muni-routes.json").get("lines", []):
        for stop in line.get("stops", []):
            sid = stop.get("id") if isinstance(stop, dict) else None
            if sid:
                served.add(str(sid))
    for stop in load("transit-stops.json").get("stops", []):
        if stop.get("agency") != "sfmta" or "bus" not in (stop.get("modes") or []):
            continue
        name = nb(stop["lon"], stop["lat"])
        tally(name, "bus_stops")
        tally(name, "stops_served", str(stop.get("id")) in served)

    # ---- census: homes in a tract with its own profile ----
    tracts = [t for t in load("city/neighbourhoods.json").get("tracts", []) if t.get("profile")]

    def in_ring(lon, lat, ring):
        c = False
        for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1], strict=True):
            if (y1 > lat) != (y2 > lat) and lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
                c = not c
        return c

    for _bid, (name, way) in ((k, v) for k, v in buildings.items() if str(k) in homes_of):
        lon, lat = way["centroid"]
        tally(name, "homes_census_tract", any(in_ring(lon, lat, r) for t in tracts for r in t["rings"]))

    # ---- the report ----
    denominators = {
        "buildings_measured_height": "buildings", "buildings_coloured": "buildings", "buildings_facade": "buildings",
        "buildings_addressed": "buildings", "buildings_room_plan": "buildings", "homes_window_openings": "homes",
        "shops_storefront_plan": "shops", "shops_tenant_names": "shops", "shops_opening_hours": "shops",
        "shops_observed_front": "shops", "streets_kerb_lines": "street_m", "streets_parking_census": "street_m",
        "streets_lot_lines": "street_m", "junctions_ramps": "junctions", "junctions_high_confidence": "junctions",
        "trees_measured_crown": "trees", "homes_census_tract": "homes", "stops_served": "bus_stops",
    }
    out = {}
    for name in names:
        c = counts[name]
        km = c["street_m"] / 1000.0
        area = grid["stats"][name]["area_km2"]
        coverage = {k: round(c[k] / c[d], 3) if c[d] else None for k, d in denominators.items()}
        density = {
            "buildings_per_km2": round(c["buildings"] / area, 1),
            "shops_share": round(c["shops"] / c["buildings"], 3) if c["buildings"] else None,
            "street_km": round(km, 2),
            "trees_per_street_km": round(c["trees"] / km, 1) if km else None,
            "street_lights_per_street_km": round(c["street_lights"] / km, 1) if km else None,
            "bike_racks_per_street_km": round(c["bike_racks"] / km, 1) if km else None,
            "bus_stops_per_street_km": round(c["bus_stops"] / km, 1) if km else None,
            "islands_per_junction": round(c["islands"] / c["junctions"], 2) if c["junctions"] else None,
        }
        out[name] = {"area_km2": area, "counts": {k: round(v, 1) for k, v in sorted(c.items())}, "coverage": coverage, "density": density}
    return {
        "schema": "kerbside.neighbourhood_parity/1",
        "about": (__doc__ or "").strip().split("\n\n")[0],
        "neighbourhoods": names,
        "coverage_measures": {k: {"of": v[0], "least_share_of_marina": v[1]} for k, v in COVERAGE.items()},
        "pending": PENDING,
        "by_neighbourhood": out,
    }


def table(report: dict) -> str:
    names = report["neighbourhoods"]
    lines = ["measure".ljust(30) + "".join(n[:15].rjust(16) for n in names)]
    for section in ("coverage", "density"):
        lines.append(f"-- {section}")
        for key in report["by_neighbourhood"][names[0]][section]:
            row = key.ljust(30)
            for n in names:
                v = report["by_neighbourhood"][n][section][key]
                row += ("-" if v is None else f"{v}").rjust(16)
            lines.append(row)
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--print", action="store_true", help="print the table too")
    parser.add_argument("--out", type=Path, default=ROOT / "docs" / "neighbourhood-parity.json")
    args = parser.parse_args()
    report = measure()
    args.out.write_text(json.dumps(report, indent=1) + "\n")
    if args.print:
        print(table(report))


if __name__ == "__main__":
    main()

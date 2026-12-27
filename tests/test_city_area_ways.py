"""City mode's whole-area ways (tools/build_city_area_ways.py, docs/127): the four neighbourhoods'
buildings and streets, only the fields the living city reads, nothing from the neighbourhoods
round them past a border street's far kerb."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

from build_city_area_ways import BUILDING_FIELDS, STREET_FIELDS, build, held_cells  # noqa: E402

AREA = json.loads((ROOT / "docs" / "city-neighbourhoods.json").read_text())
WAYS = json.loads((ROOT / "docs" / "city" / "area-ways.json").read_text())


def test_the_file_holds_the_area_and_only_what_is_read():
    assert WAYS["schema"] == "kerbside.city_area_ways/1"
    kinds = {}
    for way in WAYS["ways"]:
        kinds[way["kind"]] = kinds.get(way["kind"], 0) + 1
        allowed = set(BUILDING_FIELDS) if way["kind"] == "building" else set(STREET_FIELDS) | {"kind", "points"} | ({"walk_m", "road_source"} if way.get("lanes") == 1 and not way.get("name") else set())
        assert set(way) <= allowed | {"kind", "points"}, sorted(set(way) - allowed)
    assert kinds["building"] > 5000 and kinds["street"] > 500


def test_buildings_are_the_four_neighbourhoods_own():
    holds = held_cells(AREA)
    for way in WAYS["ways"]:
        if way["kind"] == "building":
            assert holds(*way["centroid"]), way.get("osm_id")


def test_a_building_outside_the_held_cells_is_left_out():
    s, w, n, e = AREA["city_area_bbox"]
    holds = held_cells(AREA)
    # A point in the box no neighbourhood of the area holds (Nob Hill's corner, the Tenderloin's).
    outside = next((lon, lat) for lat in [s + (n - s) * k / 40 for k in range(40)] for lon in [w + (e - w) * k / 40 for k in range(40)] if not holds(lon, lat))
    inside = next((lon, lat) for lat in [s + (n - s) * k / 40 for k in range(40)] for lon in [w + (e - w) * k / 40 for k in range(40)] if holds(lon, lat))
    square = lambda c: [[c[0], c[1]], [c[0] + 1e-4, c[1]], [c[0] + 1e-4, c[1] + 1e-4]]  # noqa: E731
    payload = {"ways": [{"kind": "building", "osm_id": 1, "centroid": list(outside), "points": square(outside)},
                        {"kind": "building", "osm_id": 2, "centroid": list(inside), "points": square(inside)}]}
    kept = [x["osm_id"] for x in build(payload, AREA["city_area_bbox"], AREA)["ways"]]
    assert kept == [2]

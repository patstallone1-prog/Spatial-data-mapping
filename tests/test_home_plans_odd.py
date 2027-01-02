"""Houses that once had a room nobody could get to, or a stair in the door (docs/230-homes.md)."""

import gzip
import json
from pathlib import Path

import pytest
from shapely.geometry import Point, shape

from smc.interiors.homes import furnish, walk, write

HOMES = json.loads(gzip.decompress((Path(__file__).parent / "fixtures/home-inputs-odd.json.gz").read_bytes()))


@pytest.fixture(scope="module")
def plans():
    return {k: write.house_of(h, furnish.furnish) for k, h in HOMES.items()}


@pytest.mark.parametrize("home", sorted(HOMES))
def test_one_gets_from_the_street_to_every_room(plans, home):
    assert walk.walk(plans[home]) == []


def test_a_stair_stands_within_the_walls(plans):
    for s in plans["255132023"]["stairs"]:
        for level in (s["from_level"], s["to_level"]):
            assert shape(s["footprint"]).difference(shape(plans["255132023"]["storeys"][level]["inside"]).buffer(0.03)).area < 0.02


def test_no_stair_stands_in_the_street_door(plans):
    for p in plans.values():
        way = next((o for o in p["storeys"][0]["openings"] if o.get("entrance")), None)
        for s in p["stairs"] if way else []:
            (a, b), (c, d) = way["segment"]["coordinates"]
            assert shape(s["footprint"]).distance(Point((a + c) / 2, (b + d) / 2)) > 0.6


def test_a_storey_without_a_stair_is_shut_and_its_curtains_are_drawn(plans):
    p = plans["257794923"]
    assert [len(s["rooms"]) for s in p["storeys"]] == [1, 0, 0]
    up = p["storeys"][1]["elevation_m"] - 0.3
    assert all(bool(w.get("shut")) == (w["v"] >= up) for w in p["envelope"]["windows"])


def test_what_hangs_on_by_a_corner_is_shut(plans):
    p = plans["257011030"]
    assert any(w.get("shut") for w in p["envelope"]["windows"]) and all(s["rooms"] for s in p["storeys"])

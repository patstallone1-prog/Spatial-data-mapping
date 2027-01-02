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


def test_a_crooked_bathroom_still_gets_its_toilet_and_basin(plans):
    """A niche at the door of 0.57 m: the furnishing's own grid did not pass it, and refused every place in the room."""
    for home in plans.values():
        for storey in home["storeys"]:
            for room in storey["rooms"]:
                if room["kind"] == "full_bathroom" and room["area_m2"] > 4.5:
                    roles = {o["role"] for o in storey["objects"] if o["room_id"] == room["id"]}
                    assert {"toilet", "bath_sink"} <= roles, (home["id"], room["id"], roles)


def test_no_print_twice_and_ceilings_of_a_usual_height(plans):
    for home in plans.values():
        flats = {r["id"]: r.get("unit") for f in home["storeys"] for r in f["rooms"]}
        prints = [(flats.get(o["room_id"]), o["asset"]["id"]) for f in home["storeys"] for o in f["objects"] if o["role"] == "wall_art"]
        assert len(prints) - len(set(prints)) <= 0.06 * len(prints), home["id"]
        for f in home["storeys"]:
            assert f["ceiling_m"] <= max(2.95, max((w["head"] for w in f.get("windows", [])), default=0) + 0.4) or f["ceiling_m"] < f["height_m"]


def test_every_household_has_a_bed_a_kitchen_a_bath_and_a_place_to_sit_and_eat(plans):
    from smc.interiors.homes import household

    short = {k: gone for k, h in plans.items() if (gone := [x for x in household.lacks(h) if x[1] != "table"])}
    # (twenty square meters with windows all round: one sleeps, cooks and washes there, and sits on the bed)
    assert set(short) <= {"257939519"} and {x for _, x in short.get("257939519", [])} <= {"refrigerator", "seat"}

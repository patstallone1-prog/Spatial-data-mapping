"""Hero buildings from the owner's Spawn world (docs/162-hero-buildings.md): where they were put."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("place_heroes", ROOT / "tools/spawn-kit/place_heroes.py")
place = importlib.util.module_from_spec(spec)
spec.loader.exec_module(place)
HEROES = json.loads((ROOT / "docs/heroes.json").read_text())["heroes"]
COME = json.loads((ROOT / "data/heroes-to-come.json").read_text())["heroes"]


def test_an_outline_turns_clockwise_as_a_bird_sees_it_about_where_it_stands():
    [square] = place.outline([[[0, -10], [2, -10], [2, 0], [0, 0]]], 90, (100, 50))
    x0, z0, x1, z1 = square.bounds
    # Its north end (z -10) points east after a quarter turn clockwise.
    assert [round(v, 6) for v in (x0, z0, x1, z1)] == [100, 50, 110, 52]
    [round_] = place.outline([[3, 4, 2]], 0, (0, 0))
    assert round(round_.centroid.x, 3) == 3 and round(round_.centroid.y, 3) == 4 and 11 < round_.area < 12.6


def test_a_place_goes_to_the_page_and_back():
    x, z = place.page(-122.43, 37.80)
    assert x < 0 and z < 0  # west and north of the page's middle
    assert place.lonlat(x, z) == [-122.43, 37.8]


def test_heroes_stand_on_the_houses_they_replace_and_out_of_the_streets():
    ways = json.loads((ROOT / "docs/sf-corridor-3d.json").read_text())["ways"]
    houses = {str(w["osm_id"]) for w in ways if w.get("kind") == "building"}
    shapes = json.loads((ROOT / "docs/sf-corridor-building-shapes.json").read_text())
    for v in shapes.values():
        if isinstance(v, list):
            houses |= {str(w["osm_id"]) for w in v if isinstance(w, dict) and w.get("kind") == "building"}
    gone = {str(d) for h in HEROES for d in h.get("drives") or []}
    roads = [LineString([place.page(*p[:2]) for p in w["points"]]).buffer((w.get("road_m") or 8) / 2, cap_style=2)
             for w in ways if w.get("kind") == "street" and len(w.get("points") or []) > 1 and not w.get("tunnel") and str(w.get("osm_id")) not in gone]
    for h in HEROES:
        assert {str(i) for i in h["replaces"]} <= houses, h["id"]
        rings = [Polygon([place.page(*p) for p in r]).buffer(0) for r in h["rings"]]
        if not rings:
            continue
        whole = unary_union(rings)
        over = unary_union([r for r in roads if r.intersects(whole)] or [Polygon()]).intersection(whole).area
        assert over < max(3.0, 0.02 * whole.area), f"{h['id']} stands {over:.0f} m2 in a street"


def test_a_turn_told_wrong_is_mended_and_one_a_little_off_is_left():
    clear = [[[-8.75, 0.1], [1.35, 0.1], [1.35, -25.4], [-8.75, -25.4]]]
    home = unary_union(place.outline(clear, 261, (-80, -980)))
    turn, at = place.mended_turn(clear, 278, (-81, -983), home)
    assert abs(turn - 261) <= 0.5 and abs(at[0] + 80) < 0.3 and abs(at[1] + 980) < 0.3
    assert place.mended_turn(clear, 263, (-81, -983), home) == (263, (-81, -983))


def test_the_list_still_to_convert_names_none_that_already_stands():
    ids = [r[0] for r in COME]
    assert len(ids) == len(set(ids)) and not set(ids) & {h["id"] for h in HEROES}
    assert "gracecathedral" in ids and all(37 < lat < 38.4 and -123.1 < lon < -121.5 for _, _, lat, lon, _ in COME)

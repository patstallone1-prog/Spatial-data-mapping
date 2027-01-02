"""The old rooms leave the map without a wall of the street or a shop's room going with them (tools/unreal/old_rooms.py)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/unreal"))
import old_rooms as old


def home(i, x, y, w=8.0, d=20.0, envelope=True):
    ring = [[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]]
    shape = {"type": "Polygon", "coordinates": [ring]}
    return {"id": f"osm-{i}", "footprint": shape, "envelope": {"footprint": shape, "floor_y_m": 12.0, "shell_top_y_m": 21.0} if envelope else None}


def test_an_outline_stands_where_the_page_has_it():
    got = old.outline(home("1", 0, 0), (100.0, -300.0))
    assert got["ring"] == [(100.0, -300.0), (108.0, -300.0), (108.0, -320.0), (100.0, -320.0)]  # y north is z the other way
    assert (got["low"], got["high"]) == (11.3, 22.5)
    corners, counts, lows, highs = old.ask_of([got])
    assert corners[2] == (10800.0, -32000.0) and counts == [4] and round(lows[0]) == 1130 and round(highs[0]) == 2250


def test_a_home_over_a_squares_edge_is_cut_in_both_and_a_shop_in_neither():
    homes = {"1": home("1", 0, 0), "2": home("2", 20, 0, envelope=False)}
    got = old.by_square(homes, {"1": (245.0, 100.0), "2": (245.0, 100.0)}, None)
    assert set(got) == {"0:0", "1:0"}
    assert [o["id"] for o in got["1:0"]["new"]] == ["osm-1"] and [o["id"] for o in got["1:0"]["kept"]] == ["osm-2"]
    shop = old.by_square(homes, {"1": (245.0, 100.0), "2": (245.0, 100.0)}, {"1:0"}, None, {"7": [[260, 90], [270, 90], [270, 80], [260, 90]]})
    assert [o["id"] for o in shop["1:0"]["kept"]] == ["osm-2", "7"] and len(shop["1:0"]["kept"][1]["ring"]) == 3
    assert old.by_square(homes, {"1": (245.0, 100.0), "2": (245.0, 100.0)}, None, {"9"}) == {}


def test_only_rooms_are_opened():
    models = [{"name": "house_shell_-8_-5_0123456789abcdef0123456789abcdef", "rooms": False}, {"name": "interior_-8_-5", "rooms": True},
              {"name": "house_shell_-8_-5", "rooms": True}, {"name": "window_3", "rooms": False}]
    assert [m["name"] for m in old.rooms_only(models)] == ["interior_-8_-5"]


def test_only_outlines_a_model_reaches_are_asked():
    a, b = old.outline(home("1", 0, 0), (0.0, 0.0)), old.outline(home("2", 0, 0), (50.0, 0.0))
    assert old.near([100, -500, 0, 300, 0, 100], [a, b]) == [a]


def test_a_blind_is_known_by_its_color_and_a_wall_is_none():
    assert old.hung((0.8796, 0.8469, 0.7758), 0.92)            # the linen blind, 0xf1ede4
    assert not old.hung((0.8796, 0.8469, 0.7758), 0.8)         # a wall painted alike is another stuff
    assert not old.hung((0.5, 0.5, 0.5), 0.92)
    models = [{"name": "house_shell_-8_-5", "rooms": False}, {"name": "interior_-8_-5", "rooms": True}, {"name": "window_3", "rooms": False}]
    assert [m["name"] for m in old.facades_only(models)] == ["house_shell_-8_-5"]

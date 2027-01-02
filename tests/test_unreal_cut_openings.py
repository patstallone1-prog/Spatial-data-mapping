import importlib.util
import math
from pathlib import Path

import pytest

SPEC = importlib.util.spec_from_file_location("cut_openings", Path(__file__).resolve().parents[1] / "tools/unreal/cut_openings.py")
cut = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(cut)
TILES = b"/Game/KerbsideRuntime/Tiles/City_r1223d/"


def actor(label: str, model: bytes) -> bytes:
    return b"\1\2" + model + b"\0\7" + label.encode("utf-16-le") + b"\0\0"


def test_a_models_file_is_found_from_its_actor_joined_or_not():
    h = "5fc1bce704810c257105fb1976b8f6a5"
    wall = cut.model_of(actor(f"Kerbside -4,-3 — house_shell_-8_-5_{h}", TILES + b"tile_-4_-3_v3a/tile_-4_-3/StaticMeshes/house_shell_-8_-5_" + h.encode()))
    assert wall == {"square": "-4:-3", "rooms": False, "name": f"house_shell_-8_-5_{h}", "joined": False,
                    "path": f"/Game/KerbsideRuntime/Tiles/City_r1223d/tile_-4_-3_v3a/tile_-4_-3/StaticMeshes/house_shell_-8_-5_{h}"}
    room = cut.model_of(actor("Kerbside rooms -4,-3 — joined -13,-9 38", TILES + b"tile_-4_-3_rooms_joined_1231e/StaticMeshes/rooms_m4_m3_at_m13_m9"))
    assert room["joined"] and room["rooms"] and room["path"].endswith("/StaticMeshes/rooms_m4_m3_at_m13_m9_38")
    assert cut.model_of(actor("Kerbside -4,-3 — doors", b"nothing")) is None
    assert cut.may_hold(wall, {"surface": "house_shell"}) and not cut.may_hold(wall, {"surface": "wall"})
    assert not cut.may_hold(wall, {"surface": "house_shell", "rooms": True}) and cut.may_hold(room, {"surface": "room_structure", "rooms": True})


@pytest.mark.parametrize("angle", [0, 30, 81, 170, -98])
def test_a_box_lies_along_its_wall_whichever_way_the_wall_runs(angle):
    dx, dz = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    box = cut.box_cm({"middle": [-811.5, 20.0, -542.7], "along": [dx, dz], "half": [0.8, 0.7, 0.02]})

    def at(a, u, c):
        return (-811.5 + dx * a - dz * c) * 100, (-542.7 + dz * a + dx * c) * 100, (20.0 + u) * 100

    assert cut.holds(box, at(0.79, 0.69, 0.019)) and cut.holds(box, at(-0.79, -0.69, -0.019))
    assert not cut.holds(box, at(0.82, 0, 0)) and not cut.holds(box, at(0, 0.72, 0)) and not cut.holds(box, at(0, 0, 0.03))


def test_a_house_is_cut_whole_or_not_at_all():
    layers = [{"surface": "house_shell", "count": 4}, {"surface": "room_structure", "rooms": True, "count": 2}]
    good, left = cut.decide([{"house": "a", "layers": layers}, {"house": "b", "layers": layers}, {"house": "c", "layers": []}],
                            {(0, 0): {"m": 3, "n": 1}, (0, 1): {"r": 2}, (1, 0): {"m": 4}, (1, 1): {}})
    assert good == [0] and left == {"b": "room_structure (rooms) 0 of 2", "c": "no layers"}


def test_only_what_was_taken_may_be_missing():
    was = {"materials": {"red": [100, 5000.0], "blue": [40, 900.0]}, "box": [0, 0, 0, 10, 10, 10]}

    def now(red, blue=(40, 900.0), box=(0, 0, 0, 10, 10, 10), **more):
        return {"materials": {"red": list(red), "blue": list(blue), **more}, "box": list(box)}

    assert cut.lost(was, now((96, 4800.0)), 4) == []
    assert cut.lost(was, now((96, 4800.0), box=(0, 0, 0, 9, 10, 10)), 4) == []
    assert cut.lost(was, now((95, 4800.0)), 4) and cut.lost(was, now((96, 5200.0)), 4) and cut.lost(was, now((96, 4800.0), (40, 700.0)), 4)
    assert cut.lost(was, now((96, 4800.0), green=[1, 1.0]), 4) and cut.lost(was, now((96, 4800.0), box=(0, 0, 0, 11, 10, 10)), 4)
    # A model of nothing but what is to go keeps a speck (no model may be empty), and no more than that.
    only, box = {"materials": {"rooms": [504, 9000.0]}, "box": [0, 0, 0, 10, 10, 10]}, [0, 0, 0, 0.02, 0.02, 0]
    assert cut.lost(only, {"materials": {"rooms": [1, 0.0002]}, "box": box}, 504) == []
    assert cut.lost(only, {"materials": {"rooms": [1, 40.0]}, "box": box}, 504) and cut.lost(only, {"materials": {"rooms": [2, 0.0004]}, "box": box}, 504)
    assert cut.lost(only, {"materials": {"rooms": [1, 0.0002]}, "box": box}, 502)


def test_the_ways_through_an_opening_cross_its_wall():
    box = {"middle": [-948.5, 19.3, -518.1], "along": [0.98942547, -0.14504222], "half": [1.44, 0.79, 0.006]}
    for a, b in cut.through({"boxes": [box]}):
        middle = tuple((p + q) / 2 for p, q in zip(a, b, strict=True))
        assert cut.holds(cut.box_cm(box), middle) and not cut.holds(cut.box_cm(box), a) and not cut.holds(cut.box_cm(box), b)
        assert math.isclose(math.dist(a, b), 80.0)


def test_a_model_of_one_triangle_that_goes_leaves_a_speck():
    """The ceiling of one room, 18 m2 in one triangle: its speck was taken for a triangle that had shrunk (2 January)."""
    before = {"materials": {"a": (1, 184573.0)}, "box": [0, 0, 0, 600, 600, 1]}
    assert cut.lost(before, {"materials": {"a": (1, 0.0)}, "box": [0, 0, 0, 0.02, 0.02, 0]}, 1) == []
    assert cut.lost(before, {"materials": {"a": (1, 90000.0)}, "box": [0, 0, 0, 600, 600, 1]}, 1)

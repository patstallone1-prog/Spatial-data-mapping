"""Trees that grow into a house (docs/226): how far in, and what is done to them."""

from __future__ import annotations

import math
import struct

import numpy as np
import pytest

pytest.importorskip("scipy.ndimage")
from tools.unreal import crowns_in_walls as C
from tools.unreal import mend_streets

#: A house from x = 2 on, 10 m high.
HOUSE = np.array([[[2, 10, -20], [22, 10, -20], [22, 10, 20]], [[2, 10, -20], [22, 10, 20], [2, 10, 20]]], np.float32)


def crown(wide: float, thin: float, high: float = 6.0) -> np.ndarray:
    """A crown that is ``wide`` along x and ``thin`` along z, at 4 to ``high`` m."""
    a, y, r = (v.ravel() for v in np.meshgrid(np.linspace(0, 2 * math.pi, 72, endpoint=False), np.linspace(4, high, 5), np.linspace(0.2, 1, 5)))
    return np.stack([wide * r * np.cos(a), y, thin * r * np.sin(a)], 1)


def tree(x: float, **more) -> dict:
    return {"x": x, "y": 0.0, "z": 0.0, "yaw": 0.0, "size": 1.0, "kind": "SM_Tree_quixel_willow_a_natural", **more}


def mend(x: float, crowns: dict) -> dict:
    walls = C.Walls(HOUSE, x, 0.0, 8.0)
    return C.mended(tree(x), walls, crowns, {k: 6.0 for k in crowns})


def test_how_far_a_crown_reaches_into_a_house_is_measured_and_over_the_roof_is_not_in_it():
    walls = C.Walls(HOUSE, 0.0, 0.0, 8.0)
    assert abs(walls.reach(crown(4, 4)) - 2.0) < 0.2
    assert walls.reach(crown(1.9, 1.9)) < 0.2
    assert walls.reach(crown(4, 4) + np.array([0, 8, 0])) == 0


def test_a_tree_is_turned_first_then_smaller_then_moved_and_only_then_slim():
    natural, slim = "SM_Tree_quixel_willow_a_natural", "SM_Tree_quixel_willow_a_slim"
    got = mend(0.0, {natural: crown(4, 1.5), slim: crown(1, 1)})
    assert got["how"] == "turned" and got["size"] == 1 and got["by"] == [0, 0] and got["reach"] <= C.REACH_M
    got = mend(0.0, {natural: crown(3, 3), slim: crown(1, 1)})
    assert got["how"] == "smaller" and C.LEAST <= got["size"] < 1 and got["reach"] <= C.REACH_M
    got = mend(0.0, {natural: crown(3.4, 3.4), slim: crown(1, 1)})
    assert got["how"] == "moved" and got["by"][0] < 0 and math.hypot(*got["by"]) <= C.MOVE_M + 1e-6, "away from the house"
    got = mend(0.0, {natural: crown(5, 5), slim: crown(1, 1)})
    assert got["how"] == "slim" and got["kind"] == slim
    got = mend(0.0, {natural: crown(7, 7)})
    assert got["how"] == "as well as it can be" and got["size"] >= C.LEAST, "none is taken away"


def test_the_trees_are_read_as_the_map_holds_them():
    def row(x, y, size, yaw):
        c, s = size * math.cos(yaw), size * math.sin(yaw)
        return struct.pack("<16d", c, s, 0, 0, -s, c, 0, 0, 0, 0, size, 0, x, y, 7, 1)
    raw = b"Kerbside trees -5,-3 at -9,-5\0SM_Tree_quixel_maple_a_slim\0SM_Tree_quixel_beech_a_slim\0" + b"x" * 40 + row(10, 20, 1.5, 0.4) + row(30, 40, 0.8, 1) + b"y" * 60 + row(50, 60, 1.1, 2)
    label, rows, kinds = C.standing(raw)
    assert label == "Kerbside trees -5,-3 at -9,-5" and rows[:, 3, 0].tolist() == [10, 30, 50]
    assert [k[15:20] for k in kinds] == ["beech", "beech", "maple"]
    with pytest.raises(ValueError):
        C.standing(raw.replace(b"maple_a_slim", b"beech_a_slim"))


def test_a_new_shape_is_called_as_the_plan_calls_it():
    assert mend_streets.form_of("SM_Tree_quixel_willow_a2_slim") == "a2-slim"

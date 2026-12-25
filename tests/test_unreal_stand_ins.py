"""The boxes that stood in for clothes, found by their shape in a tile already made (tools/unreal/shop_stand_ins.py)."""
import math

import numpy as np
import pytest

import shop_stand_ins as s


def block(at, size, yaw):
    c, n = math.cos(yaw), math.sin(yaw)
    out = []
    for i in range(8):
        x, y, z = ((1 if i >> k & 1 else -1) * size[k] / 2 for k in range(3))
        out.append([at[0] + x * c - z * n, at[1] + y, at[2] + x * n + z * c])
    return np.array(out)


@pytest.mark.parametrize("yaw", [0.0, 0.17, 1.4, -2.2])
def test_a_slab_is_known_however_its_shop_stands(yaw):
    box = s.box_of(block((-1700.0, 8.6, -290.0), (0.03, 0.8, 0.42), yaw))
    assert s.is_slab(box)
    assert box["half"] == pytest.approx([0.015, 0.4, 0.21], abs=1e-3)
    # (Either way along its thickness is the same slab.)
    assert abs(math.sin(box["yaw"] - yaw)) < 5e-3


@pytest.mark.parametrize("size", [(1.4, 0.03, 0.03), (0.03, 1.56, 0.03), (0.05, 0.78, 0.05), (0.04, 2.2, 1.0)])
def test_the_rail_and_the_rest_of_the_room_stay(size):
    assert not s.is_slab(s.box_of(block((0, 1, 0), size, 0.3)))


def test_the_same_box_in_unreal():
    box = {"at": [1.0, 2.0, 3.0], "half": [0.015, 0.4, 0.21], "yaw": 0.0}
    middle, half, turn = s.as_unreal(box, "xzy")
    assert middle == (100.0, 300.0, 200.0) and turn == 0.0
    assert half == pytest.approx((1.9, 21.4, 40.4))
    assert abs(s.as_unreal(box, "zxy")[2]) == pytest.approx(90.0)
    mesh = {"low": [1, 2, 3], "high": [4, 6, 9]}
    assert s.frame_of(mesh, (300, 100, 200), (900, 400, 600)) == "zxy"
    assert s.frame_of(mesh, (0, 0, 0), (1, 1, 1)) is None


def test_rooms_laid_by_a_patch_are_the_ones_cleared():
    there = ["tile_-7_-2", "tile_-7_-2_rooms", "tile_-7_-2_rooms_fronts", "tile_-8_-2_rooms", "tile_-7_-2_edges"]
    assert s.folders_of("tile_-7_-2", there) == ["tile_-7_-2_rooms_fronts"]
    assert s.folders_of("tile_-8_-2", there) == ["tile_-8_-2_rooms"]
    assert s.folders_of("tile_-9_-2", there) == []

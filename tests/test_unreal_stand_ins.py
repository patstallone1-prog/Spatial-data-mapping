"""The boxes that stood in for clothes, found by their shape in rooms already imported (tools/unreal/shop_stand_ins.py)."""
import math

import pytest
import shop_stand_ins as s


def block(at, size, turn):
    c, n = math.cos(turn), math.sin(turn)
    out = []
    for i in range(8):
        x, y, z = ((1 if i >> k & 1 else -1) * size[k] / 2 for k in range(3))
        out.append((at[0] + x * c - y * n, at[1] + x * n + y * c, at[2] + z))
    return out


def drum(at, size, sides=14):
    return [(at[0] + math.cos(k * math.tau / sides) * size[0] / 2, at[1] + math.sin(k * math.tau / sides) * size[2] / 2, at[2] + up * size[1] / 2) for k in range(sides) for up in (-1, 1)]


@pytest.mark.parametrize("turn", [0.0, 0.17, 1.4, -2.2])
def test_a_slab_is_known_however_its_shop_stands(turn):
    slab = s.slab_of(block((-170000.0, -29000.0, 860.0), (3, 42, 80), turn))
    assert slab["half"] == pytest.approx([1.5, 21, 40], abs=0.1)
    # (Either way along its thickness is the same slab.)
    assert abs(math.sin(math.radians(slab["turn"]) - turn)) < 5e-3


@pytest.mark.parametrize("size", [(140, 3, 3), (3, 3, 156), (5, 5, 78), (4, 100, 220)])
def test_the_rail_and_the_rest_of_the_room_stay(size):
    assert s.slab_of(block((0, 0, 100), size, 0.3)) is None


def test_a_row_and_a_mannequin_go_and_a_board_alone_stays():
    row = [block((k * 7.0, 0, 115), (3, 42, 70 + k), 0.0) for k in range(8)]
    alone = block((900, 0, 115), (3, 42, 80), 0.0)
    figure = [drum((400, 0, z), size) for z, size in zip((40, 120, 75, 162), s.DRUMS, strict=True)]
    pot = drum((600, 0, 120), s.DRUMS[1])
    found = s.stand_ins([*row, alone, *figure, pot])
    assert len(found) == 9
    assert found[-1]["at"] == pytest.approx([400, 0, 88], abs=0.5)
    assert found[-1]["at"][2] + found[-1]["half"][2] >= 173


def test_rooms_laid_by_a_patch_are_the_ones_cleared():
    there = ["tile_-7_-2", "tile_-7_-2_rooms", "tile_-7_-2_rooms_fronts", "tile_-8_-2_rooms", "tile_-7_-2_edges"]
    assert s.folders_of("tile_-7_-2", there) == ["tile_-7_-2_rooms_fronts"]
    assert s.folders_of("tile_-8_-2", there) == ["tile_-8_-2_rooms"]
    assert s.folders_of("tile_-9_-2", there) == []

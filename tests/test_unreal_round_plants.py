"""The green balls of a finished map's rooms are found by their shape, and nothing else is (tools/unreal/round_plants.py)."""

from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/unreal"))
import round_plants as rp


def sphere(at, wide, high, across=14, up=10):
    """three.js SphereGeometry(.5, across, up), drawn out."""
    def p(i, j):
        u, v = i / across * 2 * math.pi, j / up * math.pi
        return [at[0] - wide / 2 * math.cos(u) * math.sin(v), at[1] + high / 2 * math.cos(v), at[2] + wide / 2 * math.sin(u) * math.sin(v)]
    out = []
    for j in range(up):
        for i in range(across):
            a, b, c, d = p(i + 1, j), p(i, j), p(i, j + 1), p(i + 1, j + 1)
            out += [[a, b, d]] if j else []
            out += [[b, c, d]] if j != up - 1 else []
    return np.array(out)


def pot(at, wide, high, n=20):
    ring = [(math.cos(i / n * 2 * math.pi), math.sin(i / n * 2 * math.pi)) for i in range(n)]
    low = [[at[0] + c * wide * 0.24, at[1], at[2] + s * wide * 0.24] for c, s in ring]
    top = [[at[0] + c * wide * 0.32, at[1] + high * 0.32, at[2] + s * wide * 0.32] for c, s in ring]
    a, b = [at[0], at[1], at[2]], [at[0], at[1] + high * 0.32, at[2]]
    out = []
    for i in range(n):
        k = (i + 1) % n
        out += [[low[i], top[i], top[k]], [low[i], top[k], low[k]], [a, low[i], low[k]], [b, top[i], top[k]]]
    return np.array(out)


def plant(x=0.0, z=0.0, wide=0.5, high=1.4):
    return np.concatenate([sphere((x, 0.62 * high, z), 0.9 * wide, 0.72 * high), pot((x, 0, z), wide, high)])


def found(tris):
    return [got for faces in rp.pieces(tris) if (got := rp.ball(tris[faces]))]


def test_a_ball_on_a_pot_is_found_with_its_size_and_place():
    (got,) = found(plant(3, -2))
    assert got["middle"] == pytest.approx([3, 0.868, -2], abs=1e-3)
    assert (got["wide"], got["high"], got["foot"]) == pytest.approx((0.5, 1.4, 0), abs=2e-3)


def test_a_bulb_a_melon_and_a_box_are_left_alone():
    bulb, melon = sphere((0, 2, 0), 0.11, 0.11), sphere((1, 1, 0), 0.3, 0.3, 10, 8)
    assert not found(np.concatenate([bulb, melon, pot((2, 0, 0), 0.5, 1.4)]))


def test_what_comes_out_is_the_ball_and_the_lid_or_with_the_pot_all_of_it():
    tris, (got,) = plant(), found(plant())
    got["potted"] = True
    assert rp.within(tris, rp.boxes_of(got, False)) == rp.BALL + rp.CAP
    assert rp.within(tris, rp.boxes_of(got, True)) == rp.BALL + rp.POT == len(tris)


def test_a_thing_at_the_balls_shoulder_stays():
    (got,) = found(plant())
    got["potted"] = True
    up, r = got["high"] * rp.TALL / 2, got["wide"] * rp.ACROSS / 2
    tag = np.array([[[0, got["middle"][1] + up * 0.6, r * 0.95], [0.004, got["middle"][1] + up * 0.95, r * 0.95], [0, got["middle"][1] + up * 0.95, r * 0.8]]])
    tris = np.concatenate([plant(), tag])
    assert rp.within(tris, rp.boxes_of(got, False)) == rp.BALL + rp.CAP + 1
    assert rp.within(tris, rp.boxes_of(got, False, close=True)) == rp.BALL + rp.CAP


def test_of_a_row_every_second_or_third_stays_and_what_stands_apart_or_on_a_shelf_does_too():
    row = found(np.concatenate([plant(0.8 * i, 0) for i in range(8)]))
    apart = found(np.concatenate([plant(0, 9), plant(3, 9)]))
    shelf = found(np.concatenate([plant(0.3 * i, 20, 0.17, 0.17) for i in range(4)]))
    rp.thinned([*row, *apart, *shelf])
    kept = sorted(float(p["middle"][0]) for p in row if p["keep"])
    assert kept == pytest.approx([0, 1.6, 3.2, 4.8], abs=0.01) or kept == pytest.approx([0.8, 2.4, 4.0, 5.6], abs=0.01)
    assert all(p["keep"] for p in [*apart, *shelf])


def test_the_leaves_room_ends_at_the_wall():
    (got,) = found(plant())
    wall = np.array([[[0.3, 0, -2], [0.3, 3, -2], [0.3, 0, 2]], [[0.3, 3, -2], [0.3, 3, 2], [0.3, 0, 2]]])
    assert rp.room_round(np.concatenate([plant(), wall]), got) == pytest.approx(0.3, abs=1e-3)
    assert rp.room_round(plant(), got) == 9.0

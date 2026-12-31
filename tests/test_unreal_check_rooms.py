"""check_rooms.py: how tall an exported storey is, and where one can step off a floor's edge."""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/unreal"))
import check_rooms  # noqa: E402

RING = np.array([[0.0, 0.0], [8.0, 0.0], [8.0, 8.0], [0.0, 8.0]])


def quad(a, b, c, d):
    return [[a, b, c], [a, c, d]]


def flat(x0, z0, x1, z1, y):
    return quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1])


def upright(x0, z0, x1, z1, y0, y1):
    return quad([x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0])


def two_storeys(high=3.0, rail=False, flip=False):
    """Two floors, a hole of 2 by 3 m in the upper one, walls on three of its sides."""
    t = flat(0, 0, 8, 8, 0) + flat(0, 0, 8, 8, 2 * high - 0.15) + [q for y in (high, high - 0.15) for box in ((0, 0, 8, 3), (0, 6, 8, 8), (0, 3, 3, 6), (5, 3, 8, 6)) for q in flat(*box, y)]
    for y in (0, high):
        t += upright(0, 0, 8, 0, y, y + high - 0.15) + upright(8, 0, 8, 8, y, y + high - 0.15)
        t += upright(3, 3, 3, 6, y, y + high - 0.15) + upright(3, 6, 5, 6, y, y + high - 0.15) + upright(5, 3, 5, 6, y, y + high - 0.15)
    if rail:
        t += upright(3, 3, 5, 3, high + 0.85, high + 0.95)
    out = np.array(t, float)
    return out[:, ::-1] if flip else out


def test_the_open_side_of_a_stairs_hole_is_a_drop_and_a_railing_closes_it():
    for flip in (False, True):
        got = check_rooms.house(two_storeys(flip=flip), RING)
        assert got["floors"] == [0.0, 3.0]
        assert len(got["drops"]) == 1, got["drops"]
        drop = got["drops"][0]
        assert drop["storey"] == 1 and 1.2 < drop["open_m"] < 2.1 and abs(drop["fall_m"] - 3) < 0.1
        assert len(drop["lines"]) == 1 and all(abs(z - 3) < 0.15 for _, z in drop["lines"][0])
    assert check_rooms.house(two_storeys(rail=True), RING)["drops"] == []


def test_a_storey_is_measured_from_its_floor_to_its_ceiling():
    assert check_rooms.house(two_storeys(3.0), RING)["clear"] == [2.85, 2.85]
    tall = check_rooms.house(two_storeys(4.6), RING)
    assert tall["clear"] == [4.45, 4.45]
    assert check_rooms.told({"a": tall})["tall_storeys"] == 2 and check_rooms.told({"a": check_rooms.house(two_storeys(3.0), RING)})["tall_houses"] == 0


def with_a_flight(blocked):
    """The hole above, with the last three steps of a flight coming up in its right half, and the railing over its left half or all along."""
    t = two_storeys().tolist()
    for k in range(3):
        t += flat(4, 3 + 0.27 * k, 5, 3.27 + 0.27 * k, 3 - 0.18 * (k + 1))
    return np.array(t + upright(3, 2.97, 5 if blocked else 4, 2.97, 3.85, 3.95), float)


def test_the_way_on_to_a_flight_is_measured_with_what_stands_in_it():
    free, shut = (check_rooms.house(with_a_flight(b), RING) for b in (False, True))
    assert free["drops"] == [] and len(free["ways"]) == 1 and 0.8 <= free["ways"][0]["way_m"] <= 1.0
    assert shut["ways"][0]["way_m"] < 0.1
    assert check_rooms.told({"a": shut})["narrow_ways"] == 1

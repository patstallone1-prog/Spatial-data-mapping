"""What changed hands between two sets of ground shapes (tools/dev/ground_moved.py, docs/184)."""
import numpy as np

from tools.dev import corner_audit as A
from tools.dev.ground_moved import changed, lane_test, patches


def test_a_mouth_closed_is_found_and_a_kerb_moved_by_a_hand_is_not():
    was = np.full((360, 360), A.WALK)
    was[:, 100:180] = A.ROAD
    now = was.copy()
    now[100:200, 100:180] = A.WALK          # five metres of a lane four metres wide
    now[300:, 176:180] = A.WALK             # twenty centimetres
    got = patches(was, now)
    assert [k for k, *_ in got] == ["walk on road"] and abs(got[0][1] - 20.0) < 0.2
    assert abs(got[0][2] - 7.0) < 0.1 and abs(got[0][3] - 7.5) < 0.1
    assert [k for k, *_ in patches(now, was)] == ["road for walk"]


def test_a_lane_and_a_junctions_middle_are_told_from_open_ground():
    on = lane_test({"lanes": [[0, 0, 10, 0, 2, 2, 2]], "boxes": [[[20, 20], [30, 20], [30, 30], [20, 30]]]})
    assert on(5, 1.5) and on(25, 25)
    assert not on(5, 3) and not on(31, 25)


def test_only_places_whose_ground_changed_are_visited():
    was = (np.zeros((2, 3, 3), np.float32), np.array([0, 0], np.int8))
    was[0][1] += [10, 0, 20]
    now = (was[0][::-1].copy(), was[1])
    assert len(changed(was, now)) == 0                      # (the same ground in another order)
    now[0][0] += [1, 0, 0]
    assert sorted(changed(was, now)[:, 0].tolist()) == [10, 11]

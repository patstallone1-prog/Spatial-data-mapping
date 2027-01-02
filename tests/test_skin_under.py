"""The skin under a passer-by's clothes lies deeper, and what is seen stays where it is (flecks of skin on shirts, 2 January 2027)."""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/people"))
from under import DEEP, WAY, sunk


def sheet(size, height):
    """Points of a level square of ``size`` (m) at ``height``, a centimetre and a half apart, and its triangles."""
    k = round(size / .015) + 1
    x, z = np.meshgrid(np.linspace(-size / 2, size / 2, k), np.linspace(-size / 2, size / 2, k))
    p = np.stack([x.ravel(), np.full(k * k, height), z.ravel()], 1)
    a = (np.arange(k - 1)[:, None] * k + np.arange(k - 1)[None]).ravel()
    return p, np.concatenate([np.stack([a, a + 1, a + k], 1), np.stack([a + 1, a + k + 1, a + k], 1)])


def test_covered_skin_lies_deeper_and_bare_skin_stays():
    skin, _ = sheet(.6, 0)
    cloth, tri = sheet(.36, .004)
    new = sunk(skin, np.tile([0., 1, 0], (len(skin), 1)), cloth[tri])
    out = np.abs(skin[:, [0, 2]]).max(1)
    assert np.allclose(new[out > .18], skin[out > .18])
    assert np.allclose(new[out < .18 - WAY - .05][:, 1], -DEEP)
    assert (new[:, 1] <= 1e-9).all() and np.allclose(new[:, [0, 2]], skin[:, [0, 2]])


def test_skin_that_already_pokes_out_goes_in_too():
    skin, _ = sheet(.3, .006)
    cloth, tri = sheet(.5, 0)
    skin = np.concatenate([skin, [[1., 0, 1.]]])
    new = sunk(skin, np.tile([0., 1, 0], (len(skin), 1)), cloth[tri])
    assert np.allclose(new[:-1, 1], .006 - DEEP) and np.allclose(new[-1], skin[-1])


def test_points_at_one_place_stay_together():
    skin, _ = sheet(.3, 0)
    cloth, tri = sheet(.6, .004)
    two = np.concatenate([skin, skin, [[1., 0, 1.]]])
    n = np.concatenate([np.tile([.1, .99, 0], (len(skin), 1)), np.tile([-.1, .99, 0], (len(skin), 1)), [[0, 1., 0]]])
    new = sunk(two, n, cloth[tri])
    assert np.allclose(new[:len(skin)], new[len(skin):-1])

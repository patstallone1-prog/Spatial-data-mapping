"""The skin under a passer-by's clothes lies deeper, and what is seen stays where it is (flecks of skin on shirts, 2 January 2027)."""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/people"))
from under import DEEP, WAIST, WAY, sunk, waist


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


def tube(radius, low, high, step=.01, many=72):
    """A standing tube (m): its points, the way out at each, its triangles."""
    a, y = np.meshgrid(np.arange(many) / many * 2 * np.pi, np.arange(low, high + 1e-9, step))
    out = np.stack([np.sin(a).ravel(), np.zeros(a.size), np.cos(a).ravel()], 1)
    k = (np.arange(len(y) - 1)[:, None] * many + np.arange(many)[None]).ravel()
    r = (np.arange(len(y) - 1)[:, None] * many + (np.arange(many)[None] + 1) % many).ravel()
    return out * radius + np.stack([0 * a.ravel(), y.ravel(), 0 * a.ravel()], 1), out, np.concatenate([np.stack([k, r, k + many], 1), np.stack([r, r + many, k + many], 1)])


def test_a_players_waist_goes_in_under_what_is_tucked_in():
    """The shirt lay where the skin lies, 2 January 2027: a belt of skin over the trousers as the player was taken hold of."""
    body, n, _ = tube(.14, .7, 1.5)
    shirt, _, t = tube(.14, .99, 1.45)
    jeans, _, j = tube(.146, .3, 1.05)
    new = waist(body, n, [shirt[t]], [jeans[j]])
    far = np.hypot(new[:, 0], new[:, 2])
    at = np.abs(body[:, 1] - 1.05) < .03
    assert np.allclose(far[at], .14 - WAIST, atol=1e-4)
    assert np.allclose(new[:, 1], body[:, 1])
    assert np.allclose(far[(body[:, 1] < .80) | (body[:, 1] > 1.11)], .14)


def test_a_bare_belly_stays_where_it_is():
    """One short top is enough: what one of them leaves bare is never let in."""
    body, n, _ = tube(.14, .7, 1.5)
    long, _, t = tube(.143, .99, 1.45)
    short, _, s = tube(.143, 1.2, 1.45)
    jeans, _, j = tube(.146, .3, 1.05)
    new = waist(body, n, [long[t], short[s]], [jeans[j]])
    bare = (body[:, 1] > 1.06) & (body[:, 1] < 1.19)
    assert np.allclose(new[bare], body[bare])


def test_a_dress_counts_by_itself():
    """Four points of the waist were seen in the summer dress, which has nothing under it."""
    body, n, _ = tube(.14, .7, 1.5)
    shirt, _, t = tube(.143, .99, 1.45)
    jeans, _, j = tube(.146, .3, 1.05)
    dress, _, d = tube(.146, .3, 1.0)
    new = waist(body, n, [shirt[t]], [jeans[j]], [dress[d]])
    assert np.allclose(new[body[:, 1] > 1.01], body[body[:, 1] > 1.01])
    assert np.hypot(new[:, 0], new[:, 2]).min() < .14 - .9 * WAIST

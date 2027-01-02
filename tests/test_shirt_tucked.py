"""A shirt tucked in lies inside the trousers from just over their edge, and off the skin above it (tools/people/player_tailor.py)."""
import sys
from pathlib import Path

import numpy as np
import pytest

pytest.importorskip("scipy")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/people"))
tailor = pytest.importorskip("player_tailor")


class Round:
    """A body as round as a pipe of 15 cm."""
    def hips(self, p):
        r = np.hypot(p[:, 0], p[:, 2])
        out = np.c_[p[:, 0] / r, 0 * r, p[:, 2] / r]
        return p - out * (r - .15)[:, None], out, r - .15


def tube(r, low, high, step=.01):
    a, y = np.meshgrid(np.linspace(-np.pi, np.pi, 96, endpoint=False), np.arange(low, high + 1e-9, step))
    return np.c_[r * np.sin(a).ravel(), y.ravel(), r * np.cos(a).ravel()]


def test_it_is_inside_the_band_from_just_over_it():
    shirt, trousers, band = tube(.158, .9, 1.2), tube(.157, .8, 1.0), 1.0
    q = tailor.inside(Round(), shirt, [trousers], np.full(len(shirt), band))
    r, y = np.hypot(q[:, 0], q[:, 2]), shirt[:, 1]
    assert r[y < band].max() < .157 - .003
    assert r[(y > band) & (y < band + .012)].max() < .157          # (the corner above the edge goes in too, or it carries the cloth out over it)
    assert np.abs(r[y > band + .04] - .158).max() < 1e-9


def test_over_the_band_it_stays_off_the_skin():
    shirt, trousers = tube(.1555, .9, 1.2), tube(.152, .8, 1.0)
    q = tailor.inside(Round(), shirt, [trousers], np.full(len(shirt), 1.0))
    r, y = np.hypot(q[:, 0], q[:, 2]), shirt[:, 1]
    assert r[y > 1.0].min() >= .15 + .001 - 1e-9
    side = np.abs(q[:, 0]) > .115
    assert r[(y > 1.023) & side].min() >= .15 + .0049
    assert r[y < 1.0].min() >= .15 - .0036

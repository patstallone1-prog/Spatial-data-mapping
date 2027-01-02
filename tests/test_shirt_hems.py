"""A shirt that ends over the trousers comes down to them, evenly and outside of them (tools/people/hems.py)."""
import sys
from pathlib import Path

import numpy as np
import pytest

pytest.importorskip("scipy")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/people"))
import hems


def tube(r, low, high, seed=0, step=0.012):
    a, y = np.meshgrid(np.linspace(-np.pi, np.pi, 90, endpoint=False), np.arange(low, high + 1e-9, step))
    return np.c_[r * np.sin(a).ravel(), y.ravel(), r * np.cos(a).ravel()]


def test_the_belly_is_covered_and_the_trousers_are_under_it():
    skin, legs, shirt = tube(.15, .8, 1.3), tube(.162, .8, 1.0), tube(.155, 1.05, 1.4)
    p, share = hems.lower(shirt, legs, skin, np.zeros(2))
    hem = p[shirt[:, 1] < 1.0501]
    assert hem[:, 1].max() < 1.0 - .01 and np.ptp(hem[:, 1]) < .004
    assert np.hypot(hem[:, 0], hem[:, 2]).min() > .162 + .004          # (over the trousers)
    assert np.abs(p[shirt[:, 1] > 1.25] - shirt[shirt[:, 1] > 1.25]).max() == 0 and share.max() == 1
    assert np.diff(np.sort(np.unique(p[:, 1].round(4)))).min() >= 0


def test_one_stray_thread_draws_no_spike():
    skin, legs, shirt = tube(.15, .8, 1.3), tube(.162, .8, 1.0), np.r_[tube(.155, 1.05, 1.4), [[0, .93, .155]]]
    p, _ = hems.lower(shirt, legs, skin, np.zeros(2))
    hem = p[:-1][shirt[:-1, 1] < 1.0501]
    assert np.ptp(hem[:, 1]) < .012


def test_one_that_reaches_them_is_left_alone():
    assert hems.lower(tube(.17, .97, 1.4), tube(.162, .8, 1.0), tube(.15, .8, 1.3), np.zeros(2)) is None

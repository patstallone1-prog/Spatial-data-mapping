"""Whether a surveyed kerb ring is a raised island (smc.islands.confirm, docs/111): the lidar's
step over the road's plane, a median tree on it, a centre line through it."""

from __future__ import annotations

from pathlib import Path

import numpy as np

from smc.islands.confirm import LidarStep, centre_line_through, judge, lidar_step, trees_on

ROOT = Path(__file__).resolve().parents[1]
CONFIRM_SCRIPT = ROOT / "scripts/confirm_survey_islands.py"
RING = [(-2.0, -6.0), (2.0, -6.0), (2.0, 6.0), (-2.0, 6.0)]


def ground(raise_m: float, tilt: float = 0.02, seed: int = 1):
    rng = np.random.default_rng(seed)
    x, y = rng.uniform(-7, 7, 4000), rng.uniform(-11, 11, 4000)
    z = 10.0 + tilt * x + 0.005 * rng.standard_normal(x.size)
    inside = (np.abs(x) < 2.0) & (np.abs(y) < 6.0)
    return x, y, np.where(inside, z + raise_m, z)


def test_a_kerbed_island_stands_over_a_sloping_road():
    step = lidar_step(*ground(0.15), RING)
    assert step.median_m is not None and abs(step.median_m - 0.15) < 0.02 and step.raised_share > 0.9
    assert judge(step, 0, False) == ("confirmed", "lidar_raised")


def test_a_painted_ring_is_flat_with_the_road():
    step = lidar_step(*ground(0.0), RING)
    assert abs(step.median_m) < 0.02
    assert judge(step, 0, False) == ("rejected", "lidar_flat")


def test_too_few_returns_say_nothing():
    x, y, z = ground(0.15)
    keep = np.abs(x) > 2.5
    step = lidar_step(x[keep], y[keep], z[keep], RING)
    assert step.median_m is None
    assert judge(step, 0, False) == ("unknown", "no_evidence")


def test_a_median_tree_confirms_unless_the_lidar_finds_it_flat():
    assert trees_on([(0.0, 0.0), (2.5, 0.0), (9.0, 0.0)], RING) == 2
    assert judge(None, 1, False) == ("confirmed", "median_trees")
    # (A tree on a ring the lidar finds flat with the road is evidence against itself: unknown.)
    assert judge(LidarStep(0.0, 0.0, 50, 50), 1, False)[0] == "unknown"


def test_a_centre_line_down_the_middle_is_a_road_but_not_over_a_raised_island():
    through = [[(0.0, -20.0), (0.0, 20.0)]]
    beside = [[(1.8, -20.0), (1.8, 20.0)]]
    assert centre_line_through(through, RING) and not centre_line_through(beside, RING)
    assert judge(None, 0, True) == ("rejected", "centre_line_through")
    assert judge(LidarStep(0.12, 0.8, 50, 50), 0, True) == ("confirmed", "lidar_raised")


def test_the_script_judges_in_metres_about_each_ring():
    import importlib.util

    import smc.islands

    assert smc.islands.__doc__
    spec = importlib.util.spec_from_file_location("confirm_survey_islands", CONFIRM_SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    # A ring's own frame: east and north metres about its middle.
    e, n = mod.enu(-122.4359, 37.8031, -122.4360, 37.8030)
    assert 8.0 < e < 9.5 and 11.0 < n < 11.3

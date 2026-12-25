"""A top over what is worn below it (tools/people/garment_fit.py)."""
import numpy as np
import pytest

pytest.importorskip("scipy")
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/people"))
import garment_fit as F  # noqa: E402


def tube(radius, low, high, around=24, up=6, inwards=False):
    a, y = np.meshgrid(np.linspace(0, 2 * np.pi, around, endpoint=False), np.linspace(low, high, up))
    way = np.stack([np.cos(a), np.zeros_like(a), np.sin(a)], -1).reshape(-1, 3)
    points = way * radius + np.stack([0 * y, y, 0 * y], -1).reshape(-1, 3)
    tris = [t for r in range(up - 1) for k in range(around) for n in [(k + 1) % around]
            for t in ((r * around + k, r * around + n, (r + 1) * around + k), (r * around + n, (r + 1) * around + n, (r + 1) * around + k))]
    return points, (-way if inwards else way), np.array(tris)


def test_a_shirt_goes_over_a_waistband_and_not_by_its_inside():
    skin, faces, _ = tube(0.150, 0.6, 1.4, 60, 60)
    band, out, tris = tube(0.165, 0.7, 1.0)
    lining, back, _ = tube(0.160, 0.7, 1.0, inwards=True)
    seen, way = F.outside_of(np.r_[band, lining], np.r_[out, back], np.r_[tris, tris + len(band)], skin, faces)
    assert len(seen) == len(tris) * 10
    shirt, _, cloth = tube(0.160, 0.85, 1.35, 24, 12)
    worn = F.let_out(shirt, cloth, seen, way, F.CLEAR_OVER)
    low = np.hypot(worn[:, 0], worn[:, 2])[worn[:, 1] < 0.95]
    assert low.min() > 0.167
    high = np.hypot(worn[:, 0], worn[:, 2])[worn[:, 1] > 1.2]
    assert np.allclose(high, 0.160, atol=1e-3), "nothing to go over up there"

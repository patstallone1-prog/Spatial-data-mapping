"""Whether a surveyed kerb ring is a raised island, from evidence the photograph did not use.

The islands file (``scripts/build_ortho_islands.py``) keeps a ring the city's curb survey closed
but the aerial photograph could not see raised as ``survey_unconfirmed``, and the page draws it
only where a light, a signal, a sign post or a crossing lands on it (module 15). Here three other
sources judge each such ring (docs/111):

- **Lidar** (USGS 3DEP, ground returns): a kerbed island stands a kerb above the road round it.
  A plane is fitted through the ground in a band just outside the ring (the road, with its camber
  and slope) and the ground inside is measured against it.
- **The city's street trees** (DataSF Street Tree List): a tree the survey records as standing in
  a median, inside the ring or within a metre of it.
- **The streets' centre lines** (OpenStreetMap): a carriageway's centre line running through the
  middle of the ring is a road, not an island -- cars drive there.

Pure: numpy only, no network.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from itertools import pairwise

import numpy as np

#: The band outside the ring the road's plane is fitted in (m from the kerb).
ROAD_BAND = (0.6, 3.0)
#: Inside points at least this far in from the kerb (the kerb face and its returns are left out).
INSET_M = 0.4
#: A raised island: the inside's median this far over the road's plane, and this share of its
#: points more than RAISED_POINT_M over it.
RAISED_M = 0.07
RAISED_SHARE = 0.5
RAISED_POINT_M = 0.05
#: Flat: the inside's median within this of the road's plane.
FLAT_M = 0.03
#: Too few ground returns to say.
MIN_POINTS = 12
#: A median tree this close to the ring stands on it.
TREE_REACH_M = 1.0
#: A centre line runs through a ring when this share of its length inside lies more than
#: CENTRE_INSET_M in from the kerb.
CENTRE_INSET_M = 1.0
CENTRE_SHARE = 0.6


def _inside(x: np.ndarray, y: np.ndarray, ring: Sequence[tuple[float, float]]) -> np.ndarray:
    """Even-odd point-in-polygon for arrays of points."""
    r = np.asarray(ring, dtype=float)
    inside = np.zeros(x.shape, dtype=bool)
    n = len(r)
    for i in range(n):
        x1, y1 = r[i]
        x2, y2 = r[(i + 1) % n]
        cond = (y1 > y) != (y2 > y)
        with np.errstate(divide="ignore", invalid="ignore"):
            xi = (x2 - x1) * (y - y1) / (y2 - y1) + x1
        inside ^= cond & (x < xi)
    return inside


def _edge_dist(x: np.ndarray, y: np.ndarray, ring: Sequence[tuple[float, float]]) -> np.ndarray:
    """Distance from each point to the ring's nearest edge."""
    r = np.asarray(ring, dtype=float)
    best = np.full(x.shape, np.inf)
    n = len(r)
    for i in range(n):
        ax, ay = r[i]
        bx, by = r[(i + 1) % n]
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy
        t = np.clip(((x - ax) * dx + (y - ay) * dy) / L2, 0, 1) if L2 > 0 else np.zeros_like(x)
        d = np.hypot(x - (ax + t * dx), y - (ay + t * dy))
        best = np.minimum(best, d)
    return best


@dataclass
class LidarStep:
    """The inside's ground over the road's plane: median, the share raised, and the counts."""

    median_m: float | None
    raised_share: float
    inside_n: int
    road_n: int


def lidar_step(east: np.ndarray, north: np.ndarray, up: np.ndarray, ring: Sequence[tuple[float, float]]) -> LidarStep:
    """Ground returns (local metres) against ``ring`` (local metres): how far the inside stands
    over a plane fitted to the road band just outside it."""
    east, north, up = (np.asarray(a, dtype=float) for a in (east, north, up))
    inside = _inside(east, north, ring)
    dist = _edge_dist(east, north, ring)
    road = (~inside) & (dist >= ROAD_BAND[0]) & (dist <= ROAD_BAND[1])
    core = inside & (dist >= INSET_M)
    if core.sum() < MIN_POINTS:  # a narrow island: its whole inside, kerb face aside
        core = inside & (dist >= 0.15)
    if road.sum() < MIN_POINTS or core.sum() < MIN_POINTS:
        return LidarStep(None, 0.0, int(core.sum()), int(road.sum()))
    # The road's plane, robustly: a least-squares fit, then again without its worst tenth
    # (a parked car's roof is not ground, but a wet patch or a pothole can be).
    A = np.column_stack((east[road], north[road], np.ones(int(road.sum()))))
    z = up[road]
    coef, *_ = np.linalg.lstsq(A, z, rcond=None)
    res = np.abs(A @ coef - z)
    keep = res <= np.quantile(res, 0.9)
    if keep.sum() >= MIN_POINTS:
        coef, *_ = np.linalg.lstsq(A[keep], z[keep], rcond=None)
    over = up[core] - (coef[0] * east[core] + coef[1] * north[core] + coef[2])
    return LidarStep(float(np.median(over)), float(np.mean(over > RAISED_POINT_M)), int(core.sum()), int(road.sum()))


def trees_on(trees: Sequence[tuple[float, float]], ring: Sequence[tuple[float, float]]) -> int:
    """How many median trees (local metres) stand in the ring or within TREE_REACH_M of it."""
    if not trees:
        return 0
    t = np.asarray(trees, dtype=float)
    x, y = t[:, 0], t[:, 1]
    return int(np.sum(_inside(x, y, ring) | (_edge_dist(x, y, ring) <= TREE_REACH_M)))


def centre_line_through(lines: Sequence[Sequence[tuple[float, float]]], ring: Sequence[tuple[float, float]], step_m: float = 0.5) -> bool:
    """Whether a carriageway's centre line runs through the ring's middle: of its length inside
    the ring, CENTRE_SHARE or more lies CENTRE_INSET_M or further from the kerb, and that length
    is at least a car's (4 m)."""
    for line in lines:
        pts = []
        for (ax, ay), (bx, by) in pairwise(line):
            L = float(np.hypot(bx - ax, by - ay))
            k = max(1, int(L / step_m))
            pts.extend((ax + (bx - ax) * i / k, ay + (by - ay) * i / k) for i in range(k))
        if not pts:
            continue
        p = np.asarray(pts, dtype=float)
        ins = _inside(p[:, 0], p[:, 1], ring)
        if ins.sum() * step_m < 4.0:
            continue
        deep = _edge_dist(p[ins, 0], p[ins, 1], ring) >= CENTRE_INSET_M
        if deep.mean() >= CENTRE_SHARE:
            return True
    return False


def judge(step: LidarStep | None, median_trees: int, road_through: bool) -> tuple[str, str]:
    """('confirmed' | 'rejected' | 'unknown', why). A median tree or a raised inside confirms; a
    centre line through it, or an inside flat with the road, rejects. A ring the lidar finds
    raised is confirmed even with a centre line through it (a median the line was drawn over)."""
    raised = step is not None and step.median_m is not None and step.median_m >= RAISED_M and step.raised_share >= RAISED_SHARE
    flat = step is not None and step.median_m is not None and abs(step.median_m) < FLAT_M
    if raised:
        return "confirmed", "lidar_raised"
    if median_trees > 0 and not flat:
        return "confirmed", "median_trees"
    if road_through:
        return "rejected", "centre_line_through"
    if flat and median_trees == 0:
        return "rejected", "lidar_flat"
    return "unknown", "no_evidence" if step is None or step.median_m is None else "lidar_unclear"

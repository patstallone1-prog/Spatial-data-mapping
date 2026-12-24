"""Where every roof lies on each photograph, agreed between neighbours, and where the sun stood.

One building's own match (colour.lean) is right to a quarter of a metre about seven times in eight, and
badly wrong otherwise: a street of equal houses looks the same one house along. But the lean of a mapping
photograph is simple: a fixed error of the mosaic plus the roof's height times a slowly changing
direction. So the neighbours are fitted with that rule, the outliers fall out, and each building is
matched again within 1.5 m of what the rule says.
"""

from __future__ import annotations

import math

import numpy as np

NEAR = 45
REACH = 260.0


def expected_lean(rows: list[dict], flight: str, at: tuple[float, float], height: float) -> tuple[np.ndarray, float] | None:
    """The lean (east, north; metres) the buildings round ``at`` agree on for a roof ``height`` metres up, and
    the share of them that agree. ``rows``: {"at": [e, n], "height", flight: {"e", "n", "clear"}}."""
    pick = [r for r in rows if flight in r]
    if len(pick) < 6:
        return None
    pos = np.array([r["at"] for r in pick], float) - at
    far = np.hypot(*pos.T)
    order = np.argsort(far)[:NEAR]
    order = order[far[order] < REACH]
    if len(order) < 6:
        return None
    pos, far = pos[order], far[order]
    h = np.array([pick[i]["height"] for i in order], float)
    got = np.array([[pick[i][flight]["e"], pick[i][flight]["n"]] for i in order], float)
    trust = np.array([max(pick[i][flight]["clear"], 0.005) for i in order])
    a = np.column_stack([np.ones_like(h), h / 10, h / 10 * pos[:, 0] / 200, h / 10 * pos[:, 1] / 200])
    ridge = np.diag([0.02, 0.05, 0.4, 0.4]) * trust.sum()
    base = trust * np.exp(-((far / 150) ** 2))
    # start from the middle of the matches, not their mean: the wrong ones are metres off
    middle = np.array([_weighted_median(got[:, k], base) for k in (0, 1)])
    w = base * (np.hypot(*(got - middle).T) < 2.0 + 0.15 * np.abs(h - np.median(h)))
    k = np.zeros((4, 2))
    off = np.hypot(*(got - middle).T)
    for _ in range(8):
        if w.sum() <= 0:
            return None
        k = np.linalg.solve(a.T @ (a * w[:, None]) + ridge, a.T @ ((got - middle) * w[:, None]))
        off = np.hypot(*(got - middle - a @ k).T)
        w = base / (1 + (off / 0.4) ** 2) ** 2
    agree = float((off < 0.8).mean())
    return middle + np.array([1, height / 10, 0, 0]) @ k, agree


def _weighted_median(v: np.ndarray, w: np.ndarray) -> float:
    order = np.argsort(v)
    total = np.cumsum(w[order])
    return float(v[order][np.searchsorted(total, total[-1] / 2)])


def expected_hour(rows: list[dict], flight: str, at: tuple[float, float]) -> tuple[float, float] | None:
    """The hour (UTC) of the photograph over ``at`` that the neighbours' shadows agree on, and their spread."""
    pick = [r for r in rows if r.get(flight, {}).get("sun") and r[flight]["sun"][1] > 0.4]
    if len(pick) < 6:
        return None
    far = np.array([math.hypot(r["at"][0] - at[0], r["at"][1] - at[1]) for r in pick])
    order = np.argsort(far)[:25]
    hour = np.array([pick[i][flight]["sun"][0] for i in order])
    w = np.array([pick[i][flight]["sun"][1] for i in order]) ** 2 * np.exp(-((far[order] / 200) ** 2))
    mid = _weighted_median(hour, w + 1e-9)
    return mid, float(np.median(np.abs(hour - mid)))

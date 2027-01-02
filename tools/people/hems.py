"""A shirt that ends over the trousers is let down to them.

``python hems.py <folder of bodies> <out folder>``, after wear_human.py and before patches.py.

Humanoit's long-sleeved shirt is a short one: everybody in it, two officers and two paramedics among them, had a hand of bare
belly over the trousers (docs/232-body.md). The lowest stretch of it is drawn down all round till it ends a little under the
trousers' own edge, outside of them and of the skin, and moves with what it lies on by then. Written: only the bodies it was done to.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from patches import numbers, read, write
from scipy.ndimage import gaussian_filter1d, median_filter
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

#: How far over the trousers it ends, how much of it is drawn down, how far off what is under it it lies, and the least gap that is mended (m).
OVER, DRAWN, OFF, LEAST = 0.024, 0.14, 0.008, 0.004
TURN = np.linspace(-np.pi, np.pi, 73)


def smooth(k):
    k = np.clip(k, 0, 1)
    return k * k * (3 - 2 * k)


def parts(p: np.ndarray, tri: np.ndarray) -> np.ndarray:
    """Which joined piece each point is of (points in one place are one)."""
    _, one = np.unique(np.round(p / 0.0002).astype(np.int64), axis=0, return_inverse=True)
    one = one.ravel()
    e = one[np.concatenate([tri[:, :2], tri[:, 1:]])]
    return connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (one.max() + 1,) * 2), directed=False)[1][one]


def way(p, mid):
    return np.arctan2(p[:, 0] - mid[0], p[:, 2] - mid[1])


def edge(p: np.ndarray, mid: np.ndarray, top: bool) -> np.ndarray:
    """The height of a garment's edge all round: its highest points, or its lowest."""
    a, out = way(p, mid), np.full(len(TURN), np.nan)
    for i, t in enumerate(TURN):
        y = p[np.abs((a - t + np.pi) % (2 * np.pi) - np.pi) < 0.14, 1]
        if len(y):
            out[i] = y.max() if top else y.min()
    good = ~np.isnan(out)
    out = np.interp(TURN, TURN[good], out[good])[:-1]
    # (Evenly round: one stray point, a loop or a thread, drew a spike down with it.)
    out = median_filter(out, 13, mode="wrap")
    return np.r_[v := gaussian_filter1d(out, 2.5, mode="wrap"), v[0]]


def lower(top: np.ndarray, below: np.ndarray, skin: np.ndarray, mid: np.ndarray) -> tuple[np.ndarray, np.ndarray] | None:
    """(the shirt's points let down, how far each has come to what it lies on), or None where it reaches the trousers already."""
    hem, band = edge(top, mid, False), edge(below, mid, True)
    if np.median(hem - band) < LEAST:
        return None
    a = way(top, mid)
    down, ends = np.interp(a, TURN, np.maximum(hem - band + OVER, 0)), np.interp(a, TURN, hem)
    share = smooth((ends + DRAWN - top[:, 1]) / DRAWN)
    p = top.copy()
    p[:, 1] -= down * share
    # Off whatever is under it there: the furthest out of it within a couple of centimetres.
    under = np.concatenate([below, skin])
    under = under[(under[:, 1] > band.min() - 0.06) & (under[:, 1] < hem.max() + DRAWN)]
    r, ru = np.hypot(p[:, 0] - mid[0], p[:, 2] - mid[1]), np.hypot(under[:, 0] - mid[0], under[:, 2] - mid[1])
    au = way(under, mid)
    at = np.c_[np.sin(a) * 0.15, np.cos(a) * 0.15, p[:, 1]]
    near = cKDTree(np.c_[np.sin(au) * 0.15, np.cos(au) * 0.15, under[:, 1]]).query_ball_point(at, 0.030)
    least = np.array([ru[i].max() + OFF if i else 0 for i in near])
    out = np.where(share > 0, np.maximum(r, r + (least - r) * smooth(share * 2)), r)
    p[:, [0, 2]] = mid + (p[:, [0, 2]] - mid) * (out / np.maximum(r, 1e-6))[:, None]
    return p, share


def mixed(j0, w0, j1, w1, k):
    """Two sets of joints and weights, ``k`` of the second: the four that count most."""
    j = np.concatenate([j0, j1], 1).astype(int)
    w = np.concatenate([w0 * (1 - k[:, None]), w1 * k[:, None]], 1)
    all_ = np.zeros((len(j), j.max() + 1))
    for c in range(j.shape[1]):
        np.add.at(all_, (np.arange(len(j)), j[:, c]), w[:, c])
    best = np.argsort(-all_, 1)[:, :4]
    take = np.take_along_axis(all_, best, 1)
    return best, take / take.sum(1, keepdims=True)


def let_down(j: dict, blob: bytes) -> tuple[bytes, float] | None:
    part = {j["materials"][q["material"]]["name"]: q for m in j["meshes"] for q in m["primitives"]}
    if "human_cloth" not in part or "human_wear" in part:
        return None
    a = part["human_cloth"]["attributes"]
    p, tri = numbers(j, blob, a["POSITION"]).astype(float), numbers(j, blob, part["human_cloth"]["indices"]).reshape(-1, 3).astype(int)
    s = part["human_skin"]["attributes"]
    skin = numbers(j, blob, s["POSITION"]).astype(float)
    tall = skin[:, 1].max() - p[:, 1].min()
    floor, of = p[:, 1].min(), parts(p, tri)
    chest = np.abs(p[:, 1] - floor - 0.72 * tall) < 0.03
    main = np.bincount(of[chest]).argmax()
    shirt = p[of == main]
    if shirt[:, 1].min() < floor + 0.45 * tall:            # (a dress)
        return None
    low = np.quantile(shirt[np.abs(shirt[:, 0]) < 0.10, 1], 0.02)
    heart = np.array([p[of == k, 1].mean() for k in range(of.max() + 1)])[of]
    top, trunk = heart > low - 0.01, np.abs(p[:, 0]) < 0.24
    legs = ~top & (p[:, 1] > floor + 0.35 * tall)
    if not legs.any():
        return None
    mid = np.array([np.median(p[legs, 0]), (p[legs, 2].min() + p[legs, 2].max()) / 2])
    mine = top & trunk & (p[:, 1] < low + DRAWN + 0.06)
    # (The arms hang further out than any of it.)
    mine &= np.hypot(p[:, 0] - mid[0], p[:, 2] - mid[1]) < 0.30
    band = p[legs & (p[:, 1] > p[legs, 1].max() - 0.16)]
    done = lower(p[mine], band, skin[(np.abs(skin[:, 0]) < 0.22) & (np.abs(skin[:, 1] - low) < 0.25)], mid)
    if done is None:
        return None
    was = p[mine]
    p[mine], share = done
    ji, wi = numbers(j, blob, a["JOINTS_0"]), numbers(j, blob, a["WEIGHTS_0"]).astype(float)
    k = cKDTree(p[legs]).query(p[mine])[1]
    nj, nw = ji.astype(int).copy(), wi.copy()
    nj[mine], nw[mine] = mixed(ji[mine], wi[mine], ji[legs][k], wi[legs][k], smooth(share * 1.4 - 0.4))
    body = bytearray(blob)
    for key, new in (("POSITION", p), ("JOINTS_0", nj), ("WEIGHTS_0", nw)):
        acc = j["accessors"][a[key]]
        view = j["bufferViews"][acc["bufferView"]]
        data = new.astype({5126: "<f4", 5123: "<u2", 5121: "u1"}[acc["componentType"]])
        if view.get("byteStride", data.itemsize * data.shape[1]) != data.itemsize * data.shape[1]:
            raise SystemExit("its points are among other numbers")
        at = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
        body[at:at + data.nbytes] = data.tobytes()
        for end, v in (("min", data.min(0)), ("max", data.max(0))):
            if end in acc:
                acc[end] = [float(q) for q in v]
    return bytes(body), float(np.abs(p[mine] - was)[:, 1].max())


def main(folder: str, out: str) -> None:
    Path(out).mkdir(parents=True, exist_ok=True)
    for f in sorted(Path(folder).glob("*.glb")):
        j, blob = read(f)
        done = let_down(j, blob)
        if done:
            write(Path(out) / f.name, j, done[0])
            print(f"{f.stem}: let down {100 * done[1]:.1f} cm")


if __name__ == "__main__":
    main(*sys.argv[1:3])

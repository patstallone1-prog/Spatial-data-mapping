"""Basketball shoes (hoops_shoes.py) and socks put on one of the people, in place of the shoes they came in.

The shoe takes the old one's place: its heel, its length, the way it points and how high it stands them. Where the
ankle or the sock is wider than the collar the shoe gives, laces and all. It bends at the ball of the foot, and
a high collar goes some of the way with the shin.
"""
from __future__ import annotations

import os
from pathlib import Path

import numpy as np

SHOES = Path(os.environ.get("KERBSIDE_HOOPS_SHOES", "/Volumes/HP P700 1/Kerbside/hoops-1226/shoes"))
#: How far up the shin a sock comes: share of the way from the ankle to the knee.
SOCKS = {"ankle": 0.17, "quarter": 0.27, "crew": 0.46, "calf": 0.66}
_book: dict = {}


def smooth(x, a, b):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def shoe(design: str) -> dict:
    if not _book:
        _book.update(np.load(SHOES / "shoes.npz"))
    return {k: _book[f"{design}.{k}"] for k in ("p", "uv", "tri", "n", "kind")}


def place(b, side: str) -> dict:
    """Where the old shoe stood: its heel on the ground, the way it points, how long it is."""
    sign = 1 if side == "Left" else -1
    old = b.shoes[b.shoes[:, 0] * sign > 0]
    foot, toe = b.at[side + "Foot"], b.at[side + "ToeBase"]
    ahead = (toe - foot) * [1, 0, 1]
    ahead /= np.linalg.norm(ahead)
    outer = np.array([ahead[2], 0, -ahead[0]]) * sign       # (to the outer side of either foot)
    low = old[old[:, 1] < old[:, 1].min() + 0.05]
    along, wide = (low - foot) @ ahead, (low - foot) @ outer
    mid = (np.percentile(wide, 1) + np.percentile(wide, 99)) / 2
    size = float(np.clip((along.max() - along.min()) / 0.300, 0.72, 1.06))
    heel = foot + ahead * along.min() + outer * (mid - 0.0035 * size)
    heel[1] = old[:, 1].min()
    return {"heel": heel, "ahead": ahead, "outer": outer, "size": size, "sign": sign}


def lay_sock(c, b, side: str, high: str, flag: int = 2) -> np.ndarray:
    """A ribbed sock from inside the shoe up the shin; returns its rings (for the shoe to go round)."""
    from fabrics import spot_of
    from tailor import around, eased, filled
    foot, knee = b.at[side + "Foot"], b.at[side + "Leg"]
    top = foot[1] + (knee[1] - foot[1]) * SOCKS[high]
    leg = b.p[b.leg[side] > 0.5]
    fore, left = np.array([0, 0, 1.0]), np.array([1.0, 0, 0])
    n, rings = 20, []
    ys = np.r_[foot[1] - 0.022, np.arange(foot[1] + 0.004, top - 0.012, 0.024), top - 0.008, top]
    t = np.arange(n) * 2 * np.pi / n
    for y in ys:
        g = (y - foot[1]) / (knee[1] - foot[1])
        o = foot + (knee - foot) * max(g, 0)
        o = np.array([o[0], y, o[2]])
        r = eased(filled(around(leg, o, fore, left, n, 0.010), 0.04), 1)
        r = np.minimum(r, 0.058 + 0.05 * max(g, 0))          # (the shin's, not out along the foot)
        r = r + 0.0032 + 0.0012 * np.sin(y * 260 + np.cos(t) * 2) * np.exp(-((y - foot[1] - 0.05) / 0.04) ** 2)
        rings.append(o + np.outer(np.cos(t) * r, fore) + np.outer(np.sin(t) * r, left))
    rings = np.array(rings)
    k = len(ys)
    v = (ys - ys[0]) / 0.16
    u = np.linspace(0, 1, n + 1)
    # (Ribs run up it: the sheet's trim, its ribs across, wound round; and a cuff turned in.)
    c.tube(rings[::-1], np.tile(u, (k, 1)), np.tile(np.clip(1 - v[::-1] % 1.0, 0.04, 0.96)[:, None], (1, n + 1)), spot_of("tee", "trim"), flag,
           np.minimum(ys[-1] - ys[::-1], 0.2)[:, None] * np.ones((1, n)), out=True, pin=0.0)
    o = rings[-1].mean(0)
    lip = np.stack([rings[-1], o + (rings[-1] - o) * 0.965 + [0, 0.0022, 0], o + (rings[-1] - o) * 0.90 - [0, 0.004, 0]])
    c.tube(lip[::-1], np.tile(u, (3, 1)), np.tile(np.array([0.05, 0.07, 0.1])[:, None], (1, n + 1)), spot_of("tee", "trim"), flag, np.zeros((3, n)), out=True, pin=0.0)
    return rings


def lay_shoe(b, side: str, design: str, sock: np.ndarray) -> dict:
    """One shoe on: points, normals, uvs, triangles, joints (names' numbers in ``b.joints``) and weights."""
    m, at = shoe(design), place(b, side)
    p = m["p"] * at["size"]
    # Room for the leg: how far the sock reaches from its middle each way, at each height, in the shoe's own directions.
    mids = sock.mean(1)
    local = lambda q: np.stack([(q - at["heel"]) @ at["outer"], (q - at["heel"])[..., 1], (q - at["heel"]) @ at["ahead"]], -1)  # noqa: E731
    lm, ls = local(mids), local(sock)
    ang = np.arctan2(ls[..., 0] - lm[:, None, 0], ls[..., 2] - lm[:, None, 2])
    reach = np.hypot(ls[..., 0] - lm[:, None, 0], ls[..., 2] - lm[:, None, 2])
    way = np.linspace(-np.pi, np.pi, 49)
    table = np.array([np.interp(way, a[(k := np.argsort(a))], r[k], period=2 * np.pi) for a, r in zip(ang, reach)])
    high = p[:, 1]
    cx, cz = np.interp(high, lm[:, 1], lm[:, 0]), np.interp(high, lm[:, 1], lm[:, 2])
    dx, dz = p[:, 0] - cx, p[:, 2] - cz
    a, r = np.arctan2(dx, dz), np.hypot(dx, dz)
    f = np.clip(np.interp(high, lm[:, 1], np.arange(len(lm))), 0, len(lm) - 1.001)
    g = (a + np.pi) / (2 * np.pi) * 48
    i, j = f.astype(int), np.clip(g.astype(int), 0, 47)
    fi, gj = f - i, g - j
    need = (table[i, j] * (1 - gj) + table[i, j + 1] * gj) * (1 - fi) + (table[np.minimum(i + 1, len(lm) - 1), j] * (1 - gj) + table[np.minimum(i + 1, len(lm) - 1), j + 1] * gj) * fi
    # (The upper and what lies on it stay clear by their thickness; the lining only by a hair.)
    clear = np.where(m["kind"] == 1, 0.0016, 0.0042)
    push = np.maximum(need + clear - r, 0) * smooth(high, 0.030, 0.050)

    k = 1 + np.where(r > 1e-4, push / np.maximum(r, 1e-4), 0)
    p = np.stack([cx + dx * k, p[:, 1], cz + dz * k], 1)
    turn = np.stack([at["outer"], [0, 1, 0], at["ahead"]])
    world, n = at["heel"] + p @ turn, m["n"] @ turn
    tri = m["tri"] if at["sign"] < 0 else m["tri"][:, ::-1]  # (modelled as a right one; the left is its mirror)
    ball = float((b.at[side + "ToeBase"] - at["heel"]) @ at["ahead"])
    toe = smooth(p[:, 2], ball - 0.020, ball + 0.030)
    shin = 0.60 * smooth(p[:, 1], 0.085, 0.165) * (1 - smooth(p[:, 2], 0.11, 0.16))
    w = np.zeros((len(p), 4))
    w[:, 0], w[:, 1], w[:, 2] = (1 - toe) * (1 - shin), toe, (1 - toe) * shin
    joints = np.tile([b.joints.index(side + q) for q in ("Foot", "ToeBase", "Leg", "Foot")], (len(p), 1))
    return {"p": world, "n": n, "uv": m["uv"], "tri": tri, "j": joints, "w": w / w.sum(1, keepdims=True)}


def lay_shoes(c, b, design: str, high: str) -> dict:
    """Both, and their socks (sewn with the clothes)."""
    both = [lay_shoe(b, side, design, lay_sock(c, b, side, high)) for side in ("Right", "Left")]
    n = len(both[0]["p"])
    out = {k: np.concatenate([s[k] for s in both]) for k in ("p", "n", "uv", "j", "w")}
    out["tri"] = np.concatenate([both[0]["tri"], both[1]["tri"] + n])
    return out

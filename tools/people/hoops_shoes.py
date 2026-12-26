"""Basketball shoes for Unreal's players (docs/181): eight designs, each built as a shoe is -- a midsole and outsole,
an upper drawn round the last from the sole's edge to the collar and the lacing's throat, a padded collar, a
tongue, eyelets and laces tied in a bow -- with its panels, stitches, perforations and weave in its pictures.

``hoops_shoes.py <out folder> [design ...]``: ``<design>_c.png`` (red, green, blue: how much of the shoe's first,
second and third colour is there, the rest its sole's; alpha: light and dark), ``<design>_n.png`` (relief),
``<design>_m.png`` (shade, roughness, how much of it is lit through), and ``shoes.npz`` with every design's mesh.

A shoe here is a right one, 0.305 m long: x to its outer side, y up from the ground, z from the heel to the toe.
The designs are our own; no maker's mark is on any of them.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.interpolate import CubicSpline, PchipInterpolator
from scipy.ndimage import gaussian_filter, zoom

LONG = 0.305
SIZE = 2048
#: Where each part is on the picture (u0, v0, u1, v1; v down): the upper, the sole's wall, its bottom, the tongue, the collar, laces.
ROOM = {"upper": (0.0, 0.0, 1.0, 0.47), "wall": (0.0, 0.475, 1.0, 0.615), "under": (0.0, 0.62, 0.62, 0.86), "tongue": (0.63, 0.62, 0.86, 1.0),
        "collar": (0.0, 0.865, 0.62, 0.935), "lace": (0.0, 0.94, 0.62, 1.0), "strap": (0.87, 0.62, 1.0, 1.0)}
ROUND, TALL = 72, 15                       # (points round the upper, and up it)

LATERAL = [(0, 0), (.010, .017), (.024, .0265), (.05, .0335), (.09, .0362), (.13, .0392), (.17, .0452), (.205, .0502), (.232, .0502), (.258, .0445), (.280, .0325), (.297, .0150), (.305, -.005)]
MEDIAL = [(0, 0), (.010, -.017), (.024, -.0260), (.05, -.0318), (.09, -.0305), (.13, -.0312), (.17, -.0382), (.205, -.0468), (.232, -.0478), (.258, -.0440), (.280, -.0355), (.297, -.0215), (.305, -.005)]

smooth = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))  # noqa: E731


def half(side: list) -> CubicSpline:
    """One side of the sole's outline, by the share of its length: 0 the heel, 1 the toe."""
    p = np.array([(x, z) for z, x in side])
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    c = CubicSpline(s / s[-1], p, bc_type=((1, (np.sign(p[1, 0]) * s[-1], 0.0)), (1, (-np.sign(p[1, 0]) * s[-1], 0.0))))
    t = np.linspace(0, 1, 600)
    q = c(t)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]
    return CubicSpline(d / d[-1], q)


OUT, IN = half(LATERAL), half(MEDIAL)


def outline(u: np.ndarray) -> np.ndarray:
    """(x, z) round the sole's edge: ``u`` 0 the heel, up the outer side, 0.5 the toe, back by the inner side."""
    u = np.mod(np.asarray(u, float), 1.0 + 1e-12)
    return np.where((u <= 0.5)[..., None], OUT(np.clip(u * 2, 0, 1)), IN(np.clip(2 - u * 2, 0, 1)))


def outward(u: np.ndarray) -> np.ndarray:
    e = 1e-3
    d = outline(np.clip(u + e, 0, 1)) - outline(np.clip(u - e, 0, 1))
    n = np.stack([d[..., 1], -d[..., 0]], -1)
    return n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)


# ---- what each design is -------------------------------------------------------------------------------
#: heel, fore: the sole's height there; back, side, front: the collar's height behind, at the ankle, and where the laces
#: start; flare: how far the sole stands out past the upper; rows: eyelets a side; wall: the look of the sole's side.
DESIGNS = {
    "court_high": dict(heel=.031, fore=0.0235, back=.150, side=.152, front=.166, flare=.0042, rows=8, wall="cup", toe=0.050, pad=.0055),
    "canvas_high": dict(heel=.029, fore=0.0240, back=.150, side=.152, front=.160, flare=.0030, rows=8, wall="foxing", toe=0.049, pad=.0025),
    "flight_mid": dict(heel=.040, fore=0.0260, back=.128, side=.118, front=.138, flare=.0070, rows=6, wall="wave", toe=0.053, pad=.0070),
    "knit_low": dict(heel=.042, fore=0.0270, back=.098, side=.073, front=.106, flare=.0085, rows=5, wall="foam", toe=0.050, pad=.0070),
    "strap_high": dict(heel=.038, fore=0.0265, back=.146, side=.140, front=.152, flare=.0065, rows=7, wall="window", toe=0.054, pad=.0075, strap=True),
    "scale_low": dict(heel=.035, fore=0.0235, back=.090, side=.066, front=.100, flare=.0060, rows=6, wall="drop", toe=0.047, pad=.0055),
    "cage_mid": dict(heel=.043, fore=0.0280, back=.124, side=.108, front=.132, flare=.0090, rows=6, wall="plate", toe=0.051, pad=.0080),
    "gum_low": dict(heel=.033, fore=0.0245, back=.084, side=.070, front=.098, flare=.0040, rows=6, wall="cup", toe=0.051, pad=.0060),
}
#: Colours a design is seen in: first, second, third, the sole's (and the laces': 1, 2, 3 or 4 of them).
WAYS = {
    "court_high": [["#f3f1ea", "#a3161c", "#16171a", "#efece2"], ["#f3f1ea", "#1c3f86", "#16171a", "#efece2"], ["#1a1b1e", "#c8a23a", "#f1efe8", "#1a1b1e"], ["#efe9da", "#1f5a3c", "#efe9da", "#e9dfc6"], ["#c9ccd0", "#54307c", "#17181b", "#f1efe8"]],
    "canvas_high": [["#17181b", "#17181b", "#b3202a", "#f1eee3"], ["#f0ede2", "#f0ede2", "#24407e", "#f1eee3"], ["#8f1b22", "#8f1b22", "#f1eee3", "#f1eee3"], ["#22335c", "#22335c", "#f1eee3", "#f1eee3"], ["#3f5b3f", "#3f5b3f", "#d79a2b", "#ece2c8"]],
    "flight_mid": [["#f4f3ef", "#121316", "#b51e27", "#f4f3ef"], ["#15161a", "#0d0e10", "#d9b64a", "#f1efe8"], ["#f4f3ef", "#1c3a7a", "#8fc2e6", "#f4f3ef"], ["#b9bcc1", "#4a4e55", "#e8632a", "#f4f3ef"]],
    "knit_low": [["#d8462c", "#17181b", "#f3c23c", "#f5f3ee"], ["#2c7fc0", "#132a55", "#f5f3ee", "#cfe9f2"], ["#17181b", "#3b3e45", "#59d66b", "#17181b"], ["#f3f2ee", "#b9bec6", "#e2573a", "#f5f3ee"], ["#7a4bb0", "#23143d", "#f0a93a", "#efe7f7"]],
    "strap_high": [["#17181b", "#8f1b22", "#f2f0e9", "#17181b"], ["#f3f1ea", "#123c8c", "#d2322d", "#f3f1ea"], ["#f3f1ea", "#0f6d6a", "#6b3f97", "#f3f1ea"], ["#2b2d33", "#e07a2b", "#efece3", "#efece3"]],
    "scale_low": [["#4b2a86", "#f1c232", "#141518", "#f1c232"], ["#16361f", "#96b83d", "#e23b2e", "#c7d86a"], ["#f1efe8", "#9aa0a8", "#1c1d21", "#dfe3e6"], ["#131417", "#c0272d", "#d9d9d6", "#131417"]],
    "cage_mid": [["#f2f1ec", "#2a4fa0", "#f0502e", "#eef3f7"], ["#17181b", "#5b5f68", "#36c3c9", "#e9ecef"], ["#b7202b", "#20060a", "#f4f1ea", "#f4f1ea"], ["#e9c9d3", "#6c5d8a", "#33d0a8", "#f5f3ee"], ["#d9e04a", "#1b1c20", "#1b1c20", "#f5f3ee"]],
    "gum_low": [["#f3f0e7", "#f3f0e7", "#1e5a3f", "#b87b45"], ["#17181b", "#17181b", "#f1efe8", "#b87b45"], ["#20345e", "#e8e2d2", "#e8e2d2", "#b87b45"], ["#a9291f", "#f2efe6", "#17181b", "#f2efe6"], ["#c9b28c", "#8b6b45", "#f1ece0", "#a86c3a"]],
}


def curves(D: dict):
    """Where the upper's top edge is, ``t`` from the heel (0) to the foot of the throat (1), for one side: (x reach, y, z)."""
    H, S, F = D["back"], D["side"], D["front"]
    low = F < 0.115
    t = [0, .07, .17, .27, .35, .42, .55, .70, .85, .95, 1.0]
    z = [.017, .021, .044, .076, .100, .110, .131, .155, .179, .195, .203] if not low else [.012, .017, .042, .074, .098, .111, .133, .157, .181, .197, .205]
    lean = 0.0 if low else .006
    y = [H, H - .002, (H + S) / 2, S, (S + F) / 2 + .004, F, *np.interp([.131, .155, .179, .195, .203], [.110, .131, .155, .179, .203], [F, min(F - .012, .126), .106, .0925, .0800])]
    y[6] = max(y[6], .1125 if not low else .098)
    x = [0, .015, .0285, .0315, .0285, .0235, .0195, .0180, .0165, .0110, 0]
    z = np.array(z) + lean * np.clip((np.array(y) - .1) / .05, 0, 1) * (np.array(t) < .5)
    return PchipInterpolator(t, x), PchipInterpolator(t, y), PchipInterpolator(t, z)


def sole_top(D: dict, z):
    return np.interp(z, [0, .06, .13, .21, .27, .305], [D["heel"], D["heel"], (D["heel"] + D["fore"]) / 2, D["fore"], D["fore"] + .001, D["fore"] + .007])


def ground(z):
    """The bottom of the sole: the toe springs up, the heel is bevelled."""
    z = np.asarray(z, float)
    return .013 * np.clip((z - .225) / .08, 0, 1) ** 1.9 + .006 * np.clip((.026 - z) / .026, 0, 1) ** 2


def upper(D: dict, u: np.ndarray, v: np.ndarray, off: float = 0.0) -> np.ndarray:
    """Points of the upper: ``u`` round it (outline), ``v`` 0 at the sole to 1 at its top edge."""
    u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
    side = np.where(u <= .5, 1.0, -1.0)
    t = np.where(u <= .5, u * 2, 2 - u * 2)
    ox, oy, oz = curves(D)
    e, n = outline(u), outward(u)
    base = np.stack([e[..., 0] * .985, sole_top(D, e[..., 1]) - .003, e[..., 1]], -1) - np.stack([n[..., 0], 0 * u, n[..., 1]], -1) * .0025
    # (The throat leans to the inner side, as a foot's instep does.)
    mid = -.0025 * smooth(t, .3, 1.0)
    top = np.stack([side * ox(t) + mid, oy(t), oz(t)], -1)
    high = top[..., 1] - base[..., 1]
    fore = smooth(t, .52, .92)[..., None]
    out3 = np.stack([n[..., 0], 0 * u, n[..., 1]], -1)
    # Behind: up the heel, out over its cup and in at the tendon. Before: up over the toes, then back along the instep.
    a1 = base + np.stack([0 * u, high * .42, 0 * u], -1) + out3 * .0065
    b1 = top - np.stack([0 * u, high * .36, 0 * u], -1) + out3 * np.where(t < .16, .001, .0075)[..., None]
    toe = D["toe"]
    a2 = base + np.stack([0 * u, toe * (.80 + .18 * smooth(t, .75, 1)), 0 * u], -1) + out3 * .0040
    b2 = top + (base - top) * np.array([.52, 0, .52]) + np.stack([0 * u, .0045 + 0 * u, 0 * u], -1)
    a, b = a1 * (1 - fore) + a2 * fore, b1 * (1 - fore) + b2 * fore
    w = v[..., None]
    p = base * (1 - w) ** 3 + 3 * a * w * (1 - w) ** 2 + 3 * b * w ** 2 * (1 - w) + top * w ** 3
    return p + off * out3 if off else p


def wall(D: dict, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """The sole's side: ``v`` 0 where the upper goes in, 1 at the ground."""
    u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
    e, n = outline(u), outward(u)
    z = e[..., 1]
    hi, lo = sole_top(D, z), ground(z)
    kind, F = D["wall"], D["flare"]
    heel, toe = smooth(-z, -.09, -.01), smooth(z, .22, .30)
    if kind in ("cup", "foxing"):
        reach = F * np.interp(v, [0, .06, .16, .9, 1], [-.6, .72, 1, 1, .55])
        lip = np.interp(v, [0, .06, .16], [.0008, .0012, 0])
    elif kind == "wave":
        reach = F * (np.interp(v, [0, .08, .3, .62, .9, 1], [-.5, .35, .55, 1, .92, .45]) + heel * .35 * np.sin(v * np.pi))
        lip = .0085 * np.exp(-((z - .150) / .045) ** 2) * (1 - v) + .010 * heel * (1 - v)
    elif kind == "foam":
        reach = F * (np.interp(v, [0, .08, .28, .55, .85, 1], [-.4, .40, .70, 1.05, .95, .30]) + heel * .55 * np.sin(v * np.pi * .9))
        lip = (.013 * heel + .0055 * toe) * (1 - v) ** 1.4
    elif kind == "window":
        reach = F * np.interp(v, [0, .07, .25, .6, .92, 1], [-.5, .65, .9, 1, .95, .5])
        lip = .006 * heel * (1 - v)
    elif kind == "drop":
        reach = F * (np.interp(v, [0, .1, .4, .8, 1], [-.3, .3, .75, 1, .4]))
        lip = (.010 * np.exp(-((z - .06) / .05) ** 2) + .006 * np.exp(-((z - .24) / .05) ** 2)) * (1 - v)
    else:                                               # a plate between two foams
        reach = F * (np.interp(v, [0, .07, .22, .46, .52, .58, .9, 1], [-.4, .5, .85, .92, .45, .86, 1.05, .35]) + heel * .5 * np.sin(v * np.pi))
        lip = (.012 * heel + .004 * toe) * (1 - v) ** 1.3
    y = hi + lip + (lo - hi - lip) * v
    return np.stack([e[..., 0] + n[..., 0] * reach, y, z + n[..., 1] * reach], -1)


# ---- its mesh ------------------------------------------------------------------------------------------
class Mesh:
    def __init__(self):
        self.p, self.uv, self.tri, self.kind, self.n = [], [], [], [], 0

    def add(self, p, uv, tri, kind):
        p = np.asarray(p, float).reshape(-1, 3)
        self.p.append(p), self.uv.append(np.asarray(uv, float).reshape(-1, 2)), self.tri.append(np.asarray(tri, int).reshape(-1, 3) + self.n)
        self.kind.append(np.full(len(p), kind)), setattr(self, "n", self.n + len(p))

    def sheet(self, p: np.ndarray, uv: np.ndarray, kind: int, flip: bool = False):
        a, b = p.shape[:2]
        i = (np.arange(a - 1)[:, None] * b + np.arange(b - 1)[None]).ravel()
        t = np.concatenate([np.c_[i, i + 1, i + b], np.c_[i + 1, i + b + 1, i + b]])
        self.add(p, uv, t[:, ::-1] if flip else t, kind)

    def out(self) -> dict:
        p, uv, tri, kind = (np.concatenate(x) for x in (self.p, self.uv, self.tri, self.kind))
        area = np.linalg.norm(np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]]), axis=1)
        tri = tri[area > 1e-10]
        _, same = np.unique(np.c_[(p * 20000).round(), kind], axis=0, return_inverse=True)
        same = same.ravel()
        f = np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]])
        n = np.zeros((same.max() + 1, 3))
        for k in range(3):
            np.add.at(n, same[tri[:, k]], f)
        n = n[same]
        return {"p": p, "uv": uv, "tri": tri, "n": n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12), "kind": kind}


def room(name: str, u, v) -> np.ndarray:
    a, b, c, d = ROOM[name]
    e = 3 / SIZE
    u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
    return np.stack([a + e + (c - a - 2 * e) * u, b + e + (d - b - 2 * e) * v], -1)


def frame(path: np.ndarray, up: np.ndarray):
    """Along, across and up at each point of a path."""
    d = np.gradient(path, axis=0)
    d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    s = np.cross(up, d)
    s /= np.maximum(np.linalg.norm(s, axis=1, keepdims=True), 1e-9)
    return d, s, np.cross(d, s)


def ribbon(M: Mesh, path: np.ndarray, up: np.ndarray, wide: float, thick: float, v0: float, taper=None, kind: int = 5):
    """A flat lace along a path: a rounded strip."""
    _, s, h = frame(path, up)
    a = np.array([0, .6, 1.57, 2.54, 3.14, 3.74, 4.71, 5.68, 6.283])
    x, y = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** .6 * wide / 2, np.sin(a) * thick / 2
    k = np.ones(len(path)) if taper is None else taper
    p = path[:, None] + s[:, None] * (x[None, :, None] * k[:, None, None]) + h[:, None] * (y[None, :, None] * k[:, None, None])
    long = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))] / .30
    M.sheet(p, room("lace", (v0 + long[:, None]) % 1.0 if long[-1] + v0 % 1 < 1 else np.clip(long[:, None], 0, 1), np.linspace(0, 1, len(a))[None]), kind, flip=True)


def spline(points, n: int) -> np.ndarray:
    p = np.array(points, float)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    return CubicSpline(s / s[-1], p)(np.linspace(0, 1, n))


def eyelet_at(D: dict, k: int, side: int, off: float = .0008):
    """The ``k``-th eyelet from the toe: where, and the upper's normal there."""
    t = np.linspace(.945, .445 if D["front"] > .115 else .47, D["rows"])[k]
    u = t / 2 if side > 0 else 1 - t / 2
    v = .925 if t < .9 else .90
    e = 2e-3
    p = upper(D, u, v)
    du, dv = upper(D, u + e, v) - upper(D, u - e, v), upper(D, u, v + e) - upper(D, u, v - e)
    n = np.cross(dv, du)
    n /= np.linalg.norm(n)
    return p + n * off, n, u, v


def build(name: str) -> dict:
    D, M = DESIGNS[name], Mesh()
    # Closer together at the toe and the heel, where it turns fastest.
    q = np.linspace(0, 1, ROUND + 1)
    u = q - .055 * np.sin(4 * np.pi * q) / (4 * np.pi) * 3
    v = np.linspace(0, 1, TALL) ** .92
    M.sheet(upper(D, u[None], v[:, None]), room("upper", u[None], 1 - v[:, None]), 0)
    # The collar and the edge of the throat turn over their padding and go down inside.
    top, n = upper(D, u, 1.0), outward(u)
    t = np.where(u <= .5, u * 2, 2 - u * 2)
    pad = (D["pad"] * (1 - smooth(t, .36, .48)) + .0016)[:, None]
    inward = -np.stack([n[:, 0], 0 * u, n[:, 1]], 1)
    back = 1 - smooth(t, .40, .56)[:, None]
    inward = inward * back + np.stack([-np.where(u <= .5, 1, -1) * (1 - smooth(t, .93, 1)), 0 * u, smooth(t, .9, 1)], 1) * (1 - back)
    inward /= np.maximum(np.linalg.norm(inward, axis=1, keepdims=True), 1e-9)
    up = np.array([0, 1.0, 0])
    rows = [top]
    for a in (.35, .75, 1.2, 1.7, 2.3, 2.9):
        rows.append(top + inward * pad * (1 - np.cos(a)) * .95 + up * pad * np.sin(a) * .85)
    rows.append(rows[-1] - up * (.030 * back + .004) + inward * .001)
    rows = np.array(rows)
    M.sheet(rows, room("collar", u[None], np.linspace(0, 1, len(rows))[:, None]), 1)
    # The sole: its side, then its bottom from the edge to the middle.
    w = np.array([0, .05, .11, .2, .32, .44, .5, .56, .7, .85, .95, 1.0])
    M.sheet(wall(D, u[None], w[:, None]), room("wall", u[None], w[:, None]), 2, flip=True)
    edge = wall(D, u, 1.0)
    axis = np.interp(edge[:, 2], [0, .1, .2, .305], [0, .002, .0015, -.005])
    fill = []
    for k in (0, .06, .35, 1.0):
        x = edge[:, 0] * (1 - k) + axis * k
        zc = edge[:, 2] * (1 - k * .0)
        fill.append(np.stack([x, np.where(k > 0, ground(edge[:, 2]) - .0, edge[:, 1]), zc], 1))
    fill = np.array(fill)
    M.sheet(fill, room("under", (fill[..., 2] + .012) / (LONG + .024), (fill[..., 0] + .062) / .124), 3, flip=True)
    # The tongue: out of the foot of the throat, up under the laces, past the collar.
    _, oy, oz = curves(D)
    F = D["front"]
    s = np.linspace(0, 1, 13)
    under = np.array([.985, .88, .74, .60, .50, .42])
    line = [(oz(k), oy(k) - .0045 - .003 * (k > .9)) for k in under]
    tall = .024 if F > .115 else .020
    line += [(oz(.42) - .0035, F + tall * .45), (oz(.42) - .0015, F + tall)]
    line = spline(line, len(s))
    wide = np.interp(s, [0, .1, .4, .75, .95, 1], [.012, .0185, .0225, .0265, .0255, .0215])
    a = np.linspace(-1, 1, 11)
    d = np.gradient(line, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    nz, ny = d[:, 1], -d[:, 0]                          # (up out of the instep: turned from the way the tongue runs)
    sign = np.where(ny * 1 + nz * .6 < 0, -1, 1)
    nz, ny = nz * sign, ny * sign
    crown = np.interp(s, [0, .5, 1], [.004, .0055, .0085])
    face = np.stack([wide[:, None] * np.sin(a * 1.15)[None] / np.sin(1.15) - .0025, line[:, 1][:, None] + ny[:, None] * crown[:, None] * (np.cos(a * 1.3)[None] - .55), line[:, 0][:, None] + nz[:, None] * crown[:, None] * (np.cos(a * 1.3)[None] - .55)], -1)
    thick = np.interp(s, [0, .5, .9, 1], [.002, .0045, .0075, .0055]) * (1.0 if D["pad"] > .004 else .45)
    inner = face - np.stack([0 * s, ny, nz], 1)[:, None] * thick[:, None, None]
    M.sheet(face, room("tongue", (a[None] + 1) / 2, .22 + .78 * (1 - s[:, None])), 4, flip=True)
    M.sheet(inner, room("tongue", (a[None] + 1) / 2, .12 + .05 * (1 - s[:, None])), 4)
    rim = np.concatenate([face[:, 0], face[-1, 1:], face[::-1, -1][1:]]), np.concatenate([inner[:, 0], inner[-1, 1:], inner[::-1, -1][1:]])
    mid = (rim[0] + rim[1]) / 2
    middle = mid.mean(0)
    mid = mid + (mid - middle) / np.linalg.norm(mid - middle, axis=1, keepdims=True) * .0014
    k = len(mid)
    M.sheet(np.array([rim[0], mid, rim[1]]), room("tongue", np.linspace(0, 1, k)[None], np.array([.09, .06, .03])[:, None]), 4)
    # Laces: bars across at the toe and the top, crosses between, over the tongue; then the bow.
    eyes = {s_: [eyelet_at(D, k, s_) for k in range(D["rows"])] for s_ in (1, -1)}
    flat = name not in ("knit_low", "scale_low", "cage_mid")
    W, T = (.0072, .0019) if flat else (.0046, .0030)
    instep = lambda q: np.array([0, 1, .55]) * 0 + (eyes[1][q][1] + eyes[-1][q][1])  # noqa: E731

    def across(a_, b_, lift, v0, n=9):
        p, q = a_[0], b_[0]
        nm = (a_[1] + b_[1]) / 2
        nm = nm / np.linalg.norm(nm)
        m = (p + q) / 2 + nm * lift
        path = spline([p - a_[1] * .0022, p + a_[1] * .0016 + (m - p) * .10, p * .52 + q * .48 * 0 + (p + (m - p) * .55) * .48 + nm * .0008, m, (q + (m - q) * .55) * .48 + q * .52 + nm * .0008, q + b_[1] * .0016 + (m - q) * .10, q - b_[1] * .0022], n)
        ribbon(M, path, np.tile(nm, (n, 1)), W, T, v0)
    across(eyes[1][0], eyes[-1][0], .0052, .02)
    for r in range(D["rows"] - 1):
        across(eyes[1][r], eyes[-1][r + 1], .0060 + .0002 * r, .05 + .07 * r)
        across(eyes[-1][r], eyes[1][r + 1], .0078 + .0002 * r, .09 + .07 * r)
    e1, e2 = eyes[1][-1], eyes[-1][-1]
    nm = (e1[1] + e2[1]) / 2
    nm /= np.linalg.norm(nm)
    knot = (e1[0] + e2[0]) / 2 + nm * .0095
    fwd = np.array([0, -.55, .83])
    fwd = fwd - nm * (fwd @ nm)
    fwd /= np.linalg.norm(fwd)
    for s_, e in ((1, e1), (-1, e2)):
        right = np.array([s_, 0, 0.0])
        ribbon(M, spline([e[0] - e[1] * .002, e[0] + e[1] * .003 - right * .003, knot + right * .004, knot - right * .001], 7), np.tile(nm, (7, 1)), W, T, .3)
        # A loop, lying down the side of the foot, and a loose end with its tip.
        a_, b_ = knot + right * .002, knot + right * .003 - fwd * .002
        loop = spline([a_, a_ + right * .014 + nm * .007 + fwd * .003, a_ + right * .034 - nm * .004 + fwd * .010, a_ + right * .046 - nm * .019 + fwd * .012, a_ + right * .041 - nm * .021 + fwd * .003, a_ + right * .028 - nm * .005 - fwd * .003, b_ + right * .010 + nm * .004 - fwd * .002, b_], 17)
        ribbon(M, loop, np.tile(nm * .8 + right * .5, (17, 1)), W, T, .1)
        end = spline([knot, knot + right * .008 + nm * .005 + fwd * .008, knot + right * .020 - nm * .003 + fwd * .022, knot + right * .031 - nm * .016 + fwd * .034, knot + right * .036 - nm * .024 + fwd * .043], 11)
        ribbon(M, end, np.tile(nm + right * .4, (11, 1)), W, T, .55, taper=np.r_[np.ones(8), .8, .6, .5])
    ball = np.linspace(0, 1, 7)
    ring = [knot + (fwd * np.cos(b) + nm * np.sin(b)) * .0046 * np.sin(np.pi * np.clip(k_, .06, .94)) ** .5 + np.array([1, 0, 0]) * (k_ - .5) * .011 for k_ in ball for b in np.linspace(0, 2 * np.pi, 9)]
    M.sheet(np.array(ring).reshape(7, 9, 3), room("lace", ball[:, None] * .05 + .4, np.linspace(0, 1, 9)[None]), 5, flip=True)
    # A strap across the ankle, standing off the upper, that ends on the outer side.
    if D.get("strap"):
        su = np.linspace(-.17, .185, 25)
        sv = np.linspace(-.5, .5, 5)
        mid_v = np.interp(su, [-.17, 0, .185], [.72, .76, .72])
        wide_v = .115 * np.interp(su, [-.17, -.15, .15, .185], [.92, 1, 1, .85])
        p = upper(D, np.mod(su, 1.0)[None], (mid_v[None] + sv[:, None] * wide_v[None] * 2))
        nn = outward(np.mod(su, 1.0))
        o3 = np.stack([nn[:, 0], 0 * su, nn[:, 1]], 1)
        lift = np.array([.0004, .0030, .0036, .0030, .0004])
        M.sheet(p + o3[None] * lift[:, None, None], room("strap", (sv[:, None] + .5), ((su + .17) / .355)[None]), 6)
    _ = instep
    return M.out()


# ---- its pictures --------------------------------------------------------------------------------------
class Sheet:
    """One part being drawn: height (m), whose colour, light and dark, roughness, shade; and metres a pixel each way."""
    def __init__(self, name: str, du: np.ndarray, dv: np.ndarray):
        a, b, c, d = ROOM[name]
        self.h, self.w = int(round((d - b) * SIZE)), int(round((c - a) * SIZE))
        self.at = (int(round(b * SIZE)), int(round(a * SIZE)))
        self.u, self.v = np.meshgrid((np.arange(self.w) + .5) / self.w, (np.arange(self.h) + .5) / self.h)
        self.du, self.dv = du, dv                      # (metres across the whole part, here)
        self.high = np.zeros((self.h, self.w))
        self.own = np.zeros((self.h, self.w, 3))
        self.light, self.rough, self.shade, self.clear = (np.full((self.h, self.w), x) for x in (1.0, .6, 1.0, 0.0))

    def paint(self, mask, own=None, rough=None, light=None, high=0.0, clear=None):
        m = np.clip(mask, 0, 1)
        if own is not None:
            c = np.eye(4)[own][:3]
            self.own = self.own * (1 - m[..., None]) + c * m[..., None]
        for key, x in (("rough", rough), ("light", light), ("clear", clear)):
            if x is not None:
                setattr(self, key, getattr(self, key) * (1 - m) + x * m)
        self.high += m * high


def noise(shape, cell, seed, octaves=1):
    rng = np.random.default_rng(seed)
    out = np.zeros(shape)
    for o in range(octaves):
        c = max(cell / 2 ** o, 1.0)
        g = rng.standard_normal((int(shape[0] / c) + 4, int(shape[1] / c) + 4))
        z = zoom(g, (shape[0] / (g.shape[0] - 3), shape[1] / (g.shape[1] - 3)), order=3 if c > 2 else 1)[:shape[0], :shape[1]]
        out += z / 2 ** o
    return out / out.std()


def cells(x, y, seed=0, jitter=.9):
    """Distances to the nearest and next points of a jittered grid (one a unit square)."""
    ix, iy = np.floor(x), np.floor(y)
    a, b = np.full(x.shape, 9.0), np.full(x.shape, 9.0)
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            cx, cy = ix + i, iy + j
            h1 = np.modf(np.abs(np.sin(cx * 127.1 + cy * 311.7 + seed) * 43758.5453))[0]
            h2 = np.modf(np.abs(np.sin(cx * 269.5 + cy * 183.3 + seed) * 43758.5453))[0]
            d = np.hypot(cx + .5 + (h1 - .5) * jitter - x, cy + .5 + (h2 - .5) * jitter - y)
            b = np.where(d < a, a, np.minimum(b, d))
            a = np.minimum(a, d)
    return a, b


def leather(s: Sheet, m, seed=1, size=.0011, deep=.00009):
    a, b = cells(s.u * s.du / size, s.v * s.dv / size, seed)
    s.high += m * deep * smooth(b - a, .02, .28)
    s.light *= 1 - m * .05 * (1 - smooth(b - a, .02, .25))
    s.rough += m * .05 * noise(s.high.shape, 90, seed + 5)


def suede(s: Sheet, m, seed=2):
    n = noise(s.high.shape, 2, seed, 1)
    s.high += m * .000035 * n
    s.light *= 1 + m * (.045 * noise(s.high.shape, 40, seed + 1, 3) + .03 * n)


def weave(s: Sheet, m, size=.0011, deep=.00016):
    x, y = s.u * s.du / size, s.v * s.dv / size
    over = np.mod(np.floor(x) + np.floor(y), 2)
    t = np.where(over > .5, np.cos((np.modf(x)[0] - .5) * np.pi), np.cos((np.modf(y)[0] - .5) * np.pi))
    s.high += m * deep * t
    s.light *= 1 - m * .16 * (1 - t)


def knit(s: Sheet, m, size=.0021, deep=.00030, holes=None):
    """Little Vs in columns; ``holes``: where it is open work."""
    x, y = s.u * s.du / size, s.v * s.dv / (size * .78)
    fx = np.modf(x)[0]
    fy = np.modf(y + np.abs(fx - .5) * 1.5)[0]
    leg = np.cos((np.abs(fx - .5) * 4 - 1) * np.pi / 2) ** .7 * np.sin(np.pi * fy) ** .6
    s.high += m * deep * leg
    s.light *= 1 - m * .30 * (1 - leg)
    if holes is not None:
        cx, cy = np.modf(x / 2 + .5 * np.mod(np.floor(y / 2), 2))[0] - .5, np.modf(y / 2)[0] - .5
        o = (1 - smooth(np.hypot(cx, cy * .8), .16, .30)) * holes * m
        s.high -= o * .0007
        s.light *= 1 - .72 * o


def mesh_net(s: Sheet, m, size=.0030):
    x, y = s.u * s.du / size, s.v * s.dv / size * 1.15
    x = x + .5 * np.mod(np.floor(y), 2)
    d = np.hypot((np.modf(x)[0] - .5) * .95, np.modf(y)[0] - .5)
    o = 1 - smooth(d, .25, .38)
    s.high += m * .0005 * (1 - o)
    s.light *= 1 - m * .55 * o
    s.rough = np.maximum(s.rough, m * .8)


class Draw:
    """Shapes on a part, in its own shares (u, v): each as a distance inside its edge, in metres."""
    def __init__(self, s: Sheet):
        self.s = s
        self.mu, self.mv = float(np.median(s.du)), float(np.median(s.dv))
        self.x, self.y = s.u * self.mu, s.v * self.mv

    def inside(self, points, around: bool = True) -> np.ndarray:
        """How far inside a smooth closed line (points in shares), negative outside."""
        p = np.array([*points, points[0]], float) * [self.mu, self.mv]
        k = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
        q = CubicSpline(k / k[-1], p, bc_type="periodic")(np.linspace(0, 1, 40 * len(points) + 1)) if around else p
        best, odd = np.full(self.x.shape, 1e9), np.zeros(self.x.shape, bool)
        x0, x1, y0, y1 = q[:, 0].min() - .02, q[:, 0].max() + .02, q[:, 1].min() - .02, q[:, 1].max() + .02
        c = (slice(*np.clip(((np.array([y0, y1]) / self.mv) * self.s.h).astype(int), 0, self.s.h)), slice(*np.clip(((np.array([x0, x1]) / self.mu) * self.s.w).astype(int), 0, self.s.w)))
        X, Y, B, O = self.x[c], self.y[c], best[c], odd[c]
        for (ax, ay), (bx, by) in zip(q[:-1], q[1:]):
            ex, ey = bx - ax, by - ay
            t = np.clip(((X - ax) * ex + (Y - ay) * ey) / max(ex * ex + ey * ey, 1e-14), 0, 1)
            B[:] = np.minimum(B, np.hypot(X - ax - ex * t, Y - ay - ey * t))
            if ay != by:
                O ^= ((ay > Y) != (by > Y)) & (X < ex * (Y - ay) / (by - ay) + ax)
        return np.where(odd, np.minimum(best, .05), -np.minimum(best, .05))

    def line(self, points) -> np.ndarray:
        """How far from a smooth open line."""
        p = np.array(points, float) * [self.mu, self.mv]
        k = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
        n = 24 * (len(points) - 1) + 1
        q = CubicSpline(k / k[-1], p)(np.linspace(0, 1, n)) if len(p) > 2 else np.linspace(p[0], p[1], 12)
        best = np.full(self.x.shape, .05)
        along = np.zeros(self.x.shape)
        done = 0.0
        for a, b in zip(q[:-1], q[1:]):
            e, L = b - a, np.linalg.norm(b - a)
            c = (slice(max(0, int((min(a[1], b[1]) - .012) / self.mv * self.s.h)), max(0, int((max(a[1], b[1]) + .012) / self.mv * self.s.h) + 1)), slice(max(0, int((min(a[0], b[0]) - .012) / self.mu * self.s.w)), max(0, int((max(a[0], b[0]) + .012) / self.mu * self.s.w) + 1)))
            X, Y = self.x[c], self.y[c]
            if X.size:
                t = np.clip(((X - a[0]) * e[0] + (Y - a[1]) * e[1]) / max(L * L, 1e-14), 0, 1)
                d = np.hypot(X - a[0] - e[0] * t, Y - a[1] - e[1] * t)
                near = d < best[c]
                best[c] = np.where(near, d, best[c])
                along[c] = np.where(near, done + t * L, along[c])
            done += L
        self.along = along
        return best

    def panel(self, d, own, rough, thick=.0011, stitch=(.0022,), light=1.0, seam=None, thread=None):
        """A piece laid on: its cut edge, and rows of stitches that far inside it. Returns where it is."""
        s, px = self.s, self.mu / self.s.w
        m = smooth(d, -px * .8, px * .8)
        s.paint(m, own, rough, light)
        s.high += thick * smooth(d, 0, .0012) + .00025 * np.exp(-((d - .0012) / .0008) ** 2) * m
        s.shade *= 1 - .45 * np.exp(-((np.minimum(d, 0) - 0) / .0013) ** 2) * (d <= 0)
        s.light *= 1 - .28 * np.exp(-(d / .0006) ** 2)
        for at in stitch:
            self.stitch(d - at, m, thread)
        _ = seam
        return m

    def stitch(self, off, m=1.0, thread=None, gap=.0026, wide=.00042):
        """Thread along where ``off`` is nought: a groove, and in it stitches."""
        s = self.s
        g0, g1 = np.gradient(off, self.mv / s.h, self.mu / s.w)
        k = np.arctan2(g0, g1)
        run = self.x * -np.sin(k) + self.y * np.cos(k)
        # (Counted along the way the edge runs, a direction at a time, so that each stitch is as long as the next.)
        ways = np.round(k / (np.pi / 10)) * (np.pi / 10)
        run = self.x * -np.sin(ways) + self.y * np.cos(ways)
        on = smooth(np.abs(np.modf(np.abs(run) / gap)[0] - .5), .06, .16)
        line, groove = np.exp(-(off / wide) ** 2), np.exp(-(off / (wide * 2.3)) ** 2)
        s.high += m * (-.00030 * groove + .00050 * line * on)
        s.light *= 1 + m * (-.22 * groove + .30 * line * on)
        if thread is not None:
            s.paint(m * line * on, thread, .7)

    def dots(self, m, gap=.0048, r=.00085, own=None):
        x, y = self.x / gap, self.y / gap * 1.1547
        x = x + .5 * np.mod(np.floor(y), 2)
        d = np.hypot(np.modf(x)[0] - .5, (np.modf(y)[0] - .5) / 1.1547) * gap
        o = (1 - smooth(d, r * .75, r * 1.2)) * (m > .5)
        self.s.high -= o * .0008
        self.s.light *= 1 - .78 * o
        self.s.shade *= 1 - .5 * o
        if own is not None:
            self.s.paint(o * 0, own)

    def ridge(self, d, wide, high, own=None, rough=None, light=None):
        m = 1 - smooth(np.abs(d), wide * .7, wide)
        self.s.high += high * m
        self.s.shade *= 1 - .25 * (np.exp(-((np.abs(d) - wide) / .0008) ** 2))
        if own is not None or rough is not None or light is not None:
            self.s.paint(m, own, rough, light)


def both(points):
    """A shape on the outer side, and its likeness on the inner."""
    return points, [(1 - u, v) for u, v in points]


def upper_sheet(name: str) -> Sheet:
    """The upper laid flat: u 0 the heel's back, .25 the outer ball, .5 the toe, .75 the inner side; v 0 its top edge, 1 the sole."""
    D = DESIGNS[name]
    gu, gv = np.meshgrid(np.linspace(0, 1, 257), np.linspace(0, 1, 65))
    p = upper(D, gu, 1 - gv)
    du = np.linalg.norm(np.gradient(p, axis=1), axis=-1) * 256
    dv = np.linalg.norm(np.gradient(p, axis=0), axis=-1) * 64
    a, b, c, d = ROOM["upper"]
    h, w = int(round((d - b) * SIZE)), int(round((c - a) * SIZE))
    grow = lambda g: gaussian_filter(np.array(Image.fromarray(g.astype(np.float32)).resize((w, h), Image.BICUBIC)), 6)  # noqa: E731
    s = Sheet("upper", np.maximum(grow(du), .05), np.maximum(grow(dv), .02))
    q = Draw(s)
    U, V = s.u, s.v
    low = D["front"] < .115
    full = np.ones_like(U)
    t = np.where(U <= .5, U * 2, 2 - U * 2)
    toe = lambda edge, sag: (U - .5) ** 2 / edge ** 2 + (1 - V) ** 2 / sag ** 2  # noqa: E731
    #: From the top edge in: the eyestay's inner line, all the way round the throat.
    stay = lambda a: smooth(t, .36, .40)[...] * (a - V * 1.0)  # noqa: E731
    _ = stay

    def eyestay(wide, own, rough, stitches=(.0022,), thick=.0011, front=.40):
        """The strip the eyelets are in, down both sides of the throat."""
        e = [(front / 2, -.03), (front / 2 + .004, wide * .7), (.27, wide), (.36, wide * .98), (.44, wide * .95), (.5, wide * .92)]
        shape = e + [(1 - u_, v_) for u_, v_ in reversed(e[:-1])]
        return q.panel(q.inside([(u_, v_) for u_, v_ in shape], around=False) if False else np.minimum(np.interp(U, *zip(*sorted(shape)), left=-1, right=-1) - V, .4) * q.mv, own, rough, thick=thick, stitch=stitches)
    if name in ("court_high", "gum_low"):
        s.paint(full, 0, .52)
        leather(s, full, 3)
        # The toe box, its vents, the wing round the toe, the side with its mark, the heel, the collar.
        vamp = toe(.105, .78) < 1
        q.dots(vamp & (toe(.072, .56) < 1) & (V > .52) & (V < np.interp(np.abs(U - .5), [0, .08], [.97, .74])), gap=.0056, r=.0008)
        ring = (np.sqrt(toe(.150, .60)) - 1)
        wing = np.where(np.abs(U - .5) < .235, np.minimum(ring, 1.0), -1) * .040
        lower = (V - np.interp(np.abs(U - .5), [0, .08, .13, .19, .235, .26], [1.05, .80, .60, .66, .74, 1.2])) * q.mv
        q.panel(np.where(np.abs(U - .5) < .262, np.minimum(lower, .04), -.04), 1, .50, stitch=(.0021, .0043))
        leather(s, (lower > 0) * (np.abs(U - .5) < .262), 4)
        # (Our own mark: a bolt.)
        for shape in both([(.160, .88), (.199, .56), (.180, .56), (.236, .24), (.217, .47), (.240, .47), (.181, .88)]):
            q.panel(q.inside(shape, around=False), 2 if name == "gum_low" else 1, .46, thick=.0009, stitch=(.0014,))
        cup = (V - np.interp(np.minimum(U, 1 - U), [0, .05, .09, .13, .16], [.34, .37, .50, .78, 1.3])) * q.mv
        leather(s, q.panel(cup, 1 if name == "court_high" else 2, .48, stitch=(.0021, .0043)), 8)
        if not low:
            for a0, a1 in ((.03, .30),):
                band = np.minimum(V - .10, np.interp(np.minimum(U, 1 - U), [0, .10, .17, .21], [.27, .27, .24, .16]) - V) * q.mv
                leather(s, q.panel(np.where(np.minimum(U, 1 - U) < .19, band, -.04), 1, .48, stitch=(.0021,)), 9)
            _ = (a0, a1)
        leather(s, eyestay(.215, 1 if name == "court_high" else 0, .50, (.0021, .0043), front=.38), 10)
        rim = (.055 - V) * q.mv
        q.panel(np.where(t < .38, rim, -.04), 2 if name == "court_high" else 0, .58, thick=.0005, stitch=(.0018,))
    elif name == "canvas_high":
        s.paint(full, 0, .88)
        weave(s, full, .0010)
        s.light *= 1 + .05 * noise(s.high.shape, 160, 7, 3)
        cap = (1 - np.sqrt((U - .5) ** 2 / .092 ** 2 + (1 - V) ** 2 / .50 ** 2)) * .030
        s.high -= smooth(cap, -.001, .001) * .00016
        q.panel(cap, 3, .42, thick=.0016, stitch=())
        s.light = np.where(cap > .0005, s.light * 0 + 1.0, s.light)
        # The rubber toe guard with its small diamonds.
        guard = np.where(np.abs(U - .5) < .15, V - (.80 + .9 * (U - .5) ** 2 * 6), -1) * q.mv
        g = q.panel(guard, 3, .5, thick=.0012, stitch=())
        x, y = q.x / .0042, q.y / .0042
        dia = np.maximum(np.abs(np.modf(x + y)[0] - .5), np.abs(np.modf(np.abs(x - y))[0] - .5))
        s.high += g * .0007 * (1 - smooth(dia, .30, .46)) * smooth(guard, .001, .003)
        stay_ = eyestay(.17, 0, .86, (.0020, .0042), front=.36)
        weave(s, stay_, .0010, .00005)
        for e in (-.0014, .0014, .0060, .0088):
            q.stitch(np.where(V < .97, np.minimum(np.abs(U), np.abs(1 - U)) * q.mu - .0085 - e, .05))
        strip = (.0085 - np.minimum(U, 1 - U) * q.mu)
        q.panel(strip, 2, .8, thick=.0008, stitch=(.0014,))
        for e in ((.150, .98), (.33, .30)):
            _ = e
        for sgn in (0, 1):
            f = (lambda u_: 1 - u_) if sgn else (lambda u_: u_)
            q.stitch(q.line([(f(.215), .985), (f(.225), .70), (f(.262), .44), (f(.30), .19)]) - .0010)
        # The ankle's patch, on the inner side: a ring, a hill and a sun.
        for uu in (.885, .115):
            r = np.hypot((U - uu) * q.mu, (V - .30) * q.mv)
            if uu > .5 or True:
                q.panel(.0225 - r, 3, .55, thick=.0009, stitch=(.0014,))
                q.ridge(r - .0178, .0007, .0003, 2, .5)
                hill = np.minimum(.0140 - r, ((V - .315) * q.mv + .35 * np.abs((U - uu) * q.mu) - .001))
                s.paint(smooth(hill, 0, .0004), 2, .5)
                s.paint(smooth(.0042 - np.hypot((U - uu) * q.mu, (V - .262) * q.mv), 0, .0004), 1 if uu > .5 else 2, .5)
    elif name == "flight_mid":
        s.paint(full, 0, .78)
        weave(s, full, .0016, .00026)
        # Shiny leather all round the foot, higher at the toe and the heel.
        rand = (V - np.interp(np.minimum(U, 1 - U), [0, .04, .10, .18, .27, .36, .43, .5], [.46, .48, .62, .74, .70, .52, .36, .30])) * q.mv
        m = q.panel(rand, 1, .10, thick=.0016, stitch=(.0024,))
        s.light = np.where(rand > .0032, 1.0, s.light)
        q.ridge(rand - .0075, .0006, -.0005)
        stay_ = eyestay(.24, 0, .50, (.0020, .0044), front=.37)
        leather(s, stay_, 12)
        for k in range(D["rows"]):                      # (loops of webbing instead of eyelets)
            tt = np.linspace(.945, .445, D["rows"])[k]
            for c in (tt / 2, 1 - tt / 2):
                w_ = np.minimum(.0042 - np.abs((U - c) * q.mu), np.minimum(V - .015, .21 - V) * q.mv)
                q.panel(w_, 2 if k % 2 else 0, .75, thick=.0009, stitch=(.0011,))
        tab = np.where(np.minimum(U, 1 - U) < .075, np.minimum(V + .02, .43 - V), -1) * q.mv
        leather(s, q.panel(np.minimum(tab, (.072 - np.minimum(U, 1 - U)) * q.mu), 0, .5, stitch=(.0020,)), 13)
        for uu, up_ in ((.0, 0),):
            _ = (uu, up_)
        wing = np.minimum(U, 1 - U)
        for k in range(3):                              # (our mark behind: three chevrons)
            q.ridge(np.where(wing < .035, (V - .16 - k * .075) * q.mv + wing * q.mu * .55, .05), .0016, .0006, 2, .4)
        rib = np.where((np.minimum(U, 1 - U) > .085) & (np.minimum(U, 1 - U) < .185) & (V < .46), 1.0, 0.0)
        s.high += gaussian_filter(rib, 6) * .0009 * np.abs(np.sin(V * 34 + np.minimum(U, 1 - U) * 25)) ** .6
    elif name == "knit_low":
        s.paint(full, 0, .82)
        open_ = smooth(noise(s.high.shape, 1, 1) * 0 + np.cos((np.minimum(U, 1 - U) - .36) * 16), .2, .9) * smooth(V, .16, .36) * (1 - smooth(V, .78, .90))
        knit(s, full, .0020, .00030, holes=open_)
        # Bands of the second colour, knitted in, that run from the sole up to the laces.
        wv = np.sin((V * 1.9 + np.minimum(U, 1 - U) * 9.0) * np.pi * 2 + 1.2 * np.sin(np.minimum(U, 1 - U) * 22))
        s.paint(smooth(wv, .55, .72) * smooth(np.minimum(U, 1 - U), .12, .2) * (1 - smooth(np.abs(.5 - U), .02, .0)), 1, .82)
        # A clear film round the toe, and a moulded cup at the heel with ribs.
        film = (V - np.interp(np.abs(U - .5), [0, .06, .12, .17, .2], [.62, .66, .80, .93, 1.2])) * q.mv
        q.panel(film, 1, .30, thick=.0006, stitch=())
        cup = (V - np.interp(np.minimum(U, 1 - U), [0, .03, .07, .11, .15, .17], [.24, .26, .42, .62, .84, 1.3])) * q.mv
        q.panel(cup, 2, .32, thick=.0022, stitch=())
        for k in range(1, 5):
            q.ridge(np.where(cup > .002, cup - .0045 * k - .0015, .05), .0010, -.0009, light=.86)
        for sgn in (0, 1):                              # (cords from the sole to each eyelet)
            f = (lambda u_, g=sgn: 1 - u_ if g else u_)
            for k in range(4):
                a0 = .19 + .034 * k
                q.ridge(q.line([(f(a0 + .022), 1.0), (f(a0 + .020 + .006 * k), .62), (f(.262 + .043 * k), .12)]), .0013, .0011, 1, .55)
        eyestay(.13, 1, .45, (), thick=.0009, front=.44)
    elif name == "strap_high":
        s.paint(full, 0, .54)
        leather(s, full, 21)
        for shape in both([(.250, .28), (.330, .30), (.392, .55), (.372, .86), (.300, .93), (.262, .70)]):
            q.dots(q.inside(shape) > .002, gap=.0062, r=.0011)
        mud = (V - np.interp(np.abs(U - .5), [0, .07, .12, .20, .28, .33], [.55, .60, .76, .84, .90, 1.2])) * q.mv
        q.panel(mud, 1, .82, stitch=(.0021, .0043))
        suede(s, (mud > 0) * 1.0, 22)
        for shape in both([(.0, .52), (.05, .50), (.115, .62), (.185, .74), (.215, 1.05), (.0, 1.05)]):
            m = q.panel(q.inside(shape, around=False), 1, .82, stitch=(.0021, .0043))
            suede(s, m, 23)
        for shape in both([(.215, .30), (.244, .24), (.300, .62), (.310, .90), (.275, .92), (.238, .66)]):
            q.panel(q.inside(shape), 2, .45, stitch=(.0019,))
        for shape in both([(.02, .075), (.10, .065), (.165, .10), (.160, .175), (.09, .16), (.02, .17)]):
            d = q.inside(shape)
            q.panel(d, 2, .5, thick=.0030, stitch=())     # (padding at the ankle)
        leather(s, eyestay(.20, 0, .5, (.0021, .0043), front=.38), 24)
    elif name == "scale_low":
        s.paint(full, 0, .40)
        # Scales, small at the toe and larger at the ankle, laid over a thin film.
        big = np.interp(t, [0, .5, 1], [.0085, .0066, .0048])
        x, y = q.x / big, q.y / big * 1.25
        x = q.x / np.median(big) if False else np.cumsum(1 / big, axis=1) * q.mu / s.w
        y = np.cumsum(1.25 / big, axis=0) * q.mv / s.h
        best, hi = np.zeros_like(U), np.zeros_like(U)
        for j in (1, 0):
            row = np.floor(y) + j
            cx = np.modf(np.abs(x + .5 * np.mod(row, 2)))[0] - .5
            cy = y - row
            d = np.hypot(cx * 1.02, np.minimum(cy, 0) * .92 + np.maximum(cy, 0))
            on = d < .56
            h = (1 - smooth(d, .40, .56)) * (.4 + .6 * np.clip(-cy + .5, 0, 1))
            hi = np.where(on, h, hi)
            best = np.where(on, d, best)
        s.high += .0010 * hi
        s.light *= .80 + .28 * hi
        s.paint(smooth(best, .44, .50) * .55 * (hi > 0), 2, .4)
        s.paint(smooth(np.sin(np.minimum(U, 1 - U) * 13 + V * 2.4), .72, .95) * .75, 1, .36)
        cup = (V - np.interp(np.minimum(U, 1 - U), [0, .03, .075, .12, .15], [.16, .20, .50, .82, 1.3])) * q.mv
        q.panel(cup, 2, .22, thick=.0020, stitch=())
        q.ridge(np.where(cup > 0, cup - .006, .05), .0010, .0008, 1, .3)
        film = (V - np.interp(np.abs(U - .5), [0, .08, .14, .19, .22], [.70, .74, .84, .93, 1.2])) * q.mv
        q.panel(film, 2, .45, thick=.0010, stitch=(.0020,))
        # (Our mark at the side: a leaf of two strokes.)
        for shape in both([(.170, .80), (.205, .60), (.262, .42), (.300, .36), (.262, .56), (.215, .74)]):
            q.panel(q.inside(shape), 1, .25, thick=.0009, stitch=())
        eyestay(.13, 2, .40, (.0018,), thick=.0009, front=.44)
    else:                                               # cage_mid
        s.paint(full, 0, .8)
        mesh_net(s, full, .0032)
        sock = np.where(t < .40, (np.interp(t, [0, .2, .4], [.38, .42, .16]) - V) * q.mv, -.04)
        k_ = q.panel(sock, 1, .85, thick=.0008, stitch=())
        s.high += k_ * .0007 * np.abs(np.sin(V * 95)) ** .5
        s.light *= 1 - k_ * .2 * (1 - np.abs(np.sin(V * 95)))
        # The cage: moulded ribs that branch from the sole to the laces.
        cage = np.full_like(U, .05)
        for sgn in (0, 1):
            f = (lambda u_, g=sgn: 1 - u_ if g else u_)
            for pts in ([(.115, 1.0), (.150, .66), (.205, .40), (.232, .12)], [(.175, 1.0), (.200, .68), (.262, .36), (.284, .12)], [(.245, 1.0), (.262, .72), (.318, .36), (.336, .12)], [(.315, 1.0), (.330, .74), (.368, .38), (.388, .12)],
                        [(.150, .66), (.200, .68), (.262, .72), (.330, .74)], [(.02, .60), (.07, .62), (.115, .74), (.150, .66)]):
                cage = np.minimum(cage, q.line([(f(a), b) for a, b in pts]))
        m = 1 - smooth(cage, .0030, .0034)
        s.high = s.high * (1 - m)
        s.light = s.light * (1 - m) + m
        s.high += .0021 * (1 - smooth(cage, .0012, .0036))
        s.shade *= 1 - .5 * np.exp(-((np.maximum(cage, .0034) - .0034) / .0012) ** 2) * (1 - m)
        s.paint(m, 1, .34)
        q.ridge(np.where(m > .5, cage, .05), .0007, .0004, 2, .3)
        mud = (V - np.interp(np.abs(U - .5), [0, .07, .13, .18, .21], [.60, .66, .82, .95, 1.3])) * q.mv
        q.panel(mud, 1, .60, thick=.0012, stitch=())
        q.dots(mud > .003, gap=.0040, r=.0007)
        cup = (V - np.interp(np.minimum(U, 1 - U), [0, .04, .08, .11, .13], [.44, .48, .66, .90, 1.3])) * q.mv
        q.panel(cup, 2, .28, thick=.0024, stitch=())
        eyestay(.13, 1, .40, (), thick=.0010, front=.42)
    # Eyelets: a punched hole with a metal ring on the old ones.
    metal = name in ("canvas_high", "court_high", "strap_high", "gum_low")
    if name != "flight_mid":
        for k in range(D["rows"]):
            for s_ in (1, -1):
                _, _, uu, vv = eyelet_at(D, k, s_)
                r = np.hypot((U - uu) * s.du, (V - (1 - vv)) * s.dv)
                if metal and name in ("canvas_high", "strap_high"):
                    q.ridge(r - .0033, .0013, .0007, 3, .28, 1.0)
                hole = 1 - smooth(r, .0019, .0025)
                s.high -= .0012 * hole
                s.light *= 1 - .9 * hole
                s.shade *= 1 - .6 * (1 - smooth(r, .0022, .0050))
    # Creases where the foot bends, dirt and scuffs low down, and the shade in the join with the sole.
    bend = np.exp(-((t - .70) / .055) ** 2) * smooth(V, .15, .5) * (1 - smooth(V, .82, .98))
    s.high -= bend * .00055 * np.maximum(0, np.sin(t * 190 + V * 6 + 1.5 * noise(s.high.shape, 120, 31))) ** 2
    s.shade *= 1 - .42 * smooth(V, .955, 1.0)
    s.light *= 1 - .10 * smooth(V, .80, 1.0) * smooth(noise(s.high.shape, 60, 32, 3), -.6, 1.6)
    return s


def wall_sheet(name: str) -> Sheet:
    """The sole's side: u as the upper's, v 0 where the upper goes in, 1 the ground."""
    D = DESIGNS[name]
    s = Sheet("wall", np.full((1, 1), .74), np.full((1, 1), (D["heel"] + D["fore"]) / 2))
    s.du, s.dv = np.broadcast_to(s.du, s.u.shape), np.broadcast_to(s.dv, s.u.shape)
    q = Draw(s)
    U, V = s.u, s.v
    b = np.minimum(U, 1 - U)                            # (0 the heel, .5 the toe)
    s.paint(np.ones_like(U), 3, .55)
    fine = noise(s.high.shape, 2, 41)
    kind = D["wall"]
    tread = V > .87
    if kind == "cup":
        s.high += .00004 * fine
        q.stitch((V - .20) * q.mv, 1.0, gap=.0044, wide=.0007)       # (the row that holds a cup sole on)
        for at in (.36, .80):
            q.ridge((V - at) * q.mv, .0006, -.0006, light=.90)
        band = smooth(V, .40, .43) * (1 - smooth(V, .73, .76))
        toe_ = smooth(b, .335, .345)
        s.high += band * (toe_ + smooth(-b, -.075, -.070)) * .0007 * (np.modf(U * 190)[0] > .5)
        x, y = q.x / .0011, q.y / .0011
        s.high += band * (1 - toe_) * .00012 * np.sin(x * np.pi) * np.sin(y * np.pi)
        s.paint(tread * 1.0, 3 if name == "court_high" else 3, .62)
        s.light *= 1 - .06 * tread
    elif kind == "foxing":
        s.high += .00003 * fine
        for at, own in ((.24, 2), (.36, 2)):
            q.ridge((V - at) * q.mv, .0009, .0002, own, .45)
        q.ridge((V - .80) * q.mv, .0004, -.0005, light=.88)
        guard = smooth(b, .345, .352)
        x, y = q.x / .0036, q.y / .0036
        s.high += guard * smooth(V, .42, .46) * (V < .78) * .0009 * (1 - smooth(np.maximum(np.abs(np.modf(x + y)[0] - .5), np.abs(np.modf(np.abs(x - y))[0] - .5)), .28, .46))
        plate = np.where(b < .035, np.minimum(np.minimum(V - .30, .86 - V) * q.mv, (.033 - b) * q.mu), -.05)
        q.panel(plate, 2, .4, thick=.0008, stitch=())
        for k in range(3):
            q.ridge(np.where(plate > .002, (V - .45 - .13 * k) * q.mv, .05), .0007, .0004, 3, .45)
    elif kind == "wave":
        s.high += .00005 * fine
        w = .52 + .16 * np.sin(b * 26 - .6)
        s.paint(smooth((V - w) * q.mv, 0, .0006), 1, .5)
        q.ridge((V - w) * q.mv, .0009, .0009, 2, .4)
        for k in range(4):
            q.ridge(np.where((b > .10) & (b < .24), (V - .12 - .075 * k - .10 * np.sin(b * 26 - .6)) * q.mv, .05), .0006, -.0008, light=.85)
        window(q, U, V, b, .062, .044, .30, .72)
        s.paint(tread * 1.0, 3, .35)
        s.clear = np.where(tread, .5, s.clear)
    elif kind == "foam":
        a, c = cells(q.x / .0017, q.y / .0017, 5)
        s.high -= .00016 * (1 - smooth(a, .10, .42))        # (blown foam: its small cells)
        s.light *= 1 - .05 * (1 - smooth(a, .1, .4))
        for k in range(5):                              # (long scoops, deeper at the heel)
            line = .20 + .13 * k + .10 * np.sin(b * 9 + k * .55) * (1 - k * .12)
            dp = np.interp(b, [0, .18, .32, .5], [1.0, .9, .45, .15])
            s.high -= .0016 * dp * np.exp(-(((V - line) * q.mv) / .0011) ** 2)
            s.shade *= 1 - .35 * dp * np.exp(-(((V - line) * q.mv) / .0011) ** 2)
        s.paint(smooth(V - (.72 + .10 * np.sin(b * 12 + 1)), 0, .012), 2, .42)
        s.clear = np.where(tread, .35, s.clear)
    elif kind == "window":
        s.high += .00005 * fine
        s.paint(smooth((V - np.interp(b, [0, .16, .23, .34, .5], [.70, .70, .42, .55, .62])) * q.mv, 0, .0006), 1, .5)
        for k in range(9):
            q.ridge(np.where((V > .10) & (V < .66), (b - .175 - k * .0085) * q.mu + (V - .4) * q.mv * .5, .05), .0011, -.0012, light=.82)
        window(q, U, V, b, .070, .056, .22, .70)
        q.stitch((V - .10) * q.mv, smooth(b, .26, .28), gap=.0040, wide=.0006)
    elif kind == "drop":
        a, c = cells(q.x / .0021, q.y / .0013, 9)
        s.high += .00018 * smooth(c - a, .03, .3)
        for k in range(7):
            q.ridge((V - .16 - .11 * k) * q.mv, .00045, -.0005, light=.90)
        s.paint(smooth(V - (.62 + .16 * np.cos(b * 14)), 0, .012), 1, .5)
        s.paint(tread * 1.0, 2, .5)
    else:
        a, c = cells(q.x / .0019, q.y / .0019, 5)
        s.high -= .00016 * (1 - smooth(a, .10, .42))
        plate = np.minimum(V - .46, .57 - V) * q.mv
        m = smooth(plate, 0, .0004)
        s.paint(m, 1, .25)                              # (a carbon plate's edge, in its twill)
        s.light *= 1 - .35 * m * (np.modf((q.x + q.y * 2) / .0016)[0] > .5)
        for k in range(12):
            q.ridge(np.where(V < .40, (b - .02 - k * .020) * q.mu - (V - .2) * q.mv * .7, .05), .0014, -.0011, light=.88)
        s.paint(smooth(V - .58, 0, .01) * smooth(b, .02, .20) * (1 - tread), 3, .55)
        s.paint(smooth(V - (.86 + .05 * np.sin(b * 60)), 0, .01), 2, .5)
        s.clear = np.where(tread, .3, s.clear)
    # The edge of the tread: notches, and what the court has left on it.
    s.high += (V > .90) * .0008 * (np.modf(U * 130)[0] > .5)
    s.shade *= 1 - .45 * (1 - smooth(V, 0, .06))
    grime = smooth(noise(s.high.shape, 26, 43, 3), -.4, 1.7)
    s.light *= 1 - .22 * grime * smooth(V, .35, 1.0) - .05 * smooth(noise(s.high.shape, 200, 44, 2), 0, 1.5)
    s.rough = np.clip(s.rough + .08 * grime, 0, 1)
    return s


def window(q: Draw, U, V, b, at, half_, top, low):
    """A clear bag of air let into the heel's side, with posts in it."""
    s = q.s
    d = .5 * (1 - np.sqrt(((b - at) / half_) ** 4 + ((V - (top + low) / 2) / ((low - top) / 2)) ** 4)) * .020
    q.ridge(d, .0012, .0010, 2, .35)
    m = smooth(d, .0008, .0016)
    s.paint(m, 2, .06, .55)
    s.clear = s.clear * (1 - m) + .8 * m
    post = np.exp(-((np.modf(b / .0135)[0] - .5) / .17) ** 2)
    s.light *= 1 + m * (.75 * post - .15)
    s.high += m * (.0010 * smooth(d, .001, .005) - .0004)
    s.high -= .0014 * np.exp(-((d - .0002) / .0006) ** 2)


def under_sheet(name: str) -> Sheet:
    """The bottom: herringbone for the court, a circle to pivot on, grooves where it bends."""
    s = Sheet("under", np.full((1, 1), LONG + .024), np.full((1, 1), .124))
    s.du, s.dv = np.broadcast_to(s.du, s.u.shape), np.broadcast_to(s.dv, s.u.shape)
    q = Draw(s)
    x, z = (s.v - .5) * .124, s.u * (LONG + .024) - .012
    s.paint(np.ones_like(x), 3 if name not in ("knit_low", "cage_mid", "scale_low") else 2, .62)
    gap = .0072
    zig = np.abs(np.modf(np.abs(x / .0135 + 40))[0] - .5) * 2
    bone = np.modf(np.abs(z / gap + zig * .95 + 40))[0]
    s.high += .0016 * smooth(np.abs(bone - .5), .16, .24)
    if name in ("canvas_high", "gum_low"):
        s.high *= 0
        g = np.maximum(np.abs(np.modf(np.abs((x + z) / .0062) + 40)[0] - .5), np.abs(np.modf(np.abs((x - z) / .0062) + 40)[0] - .5))
        s.high += .0014 * (1 - smooth(g, .30, .42))
    r = np.hypot(x + .008, z - .212)
    rings = np.where(r < .027, .0016 * smooth(np.abs(np.modf(r / .0045)[0] - .5), .15, .25), 0)
    s.high = np.where(r < .027, rings, s.high)
    s.paint(smooth(.0275 - r, 0, .0005) - smooth(.0262 - r, 0, .0005), 1, .5)
    for at in (.165, .185, .240, .262):
        q.ridge(z - at - .10 * x, .0011, -.0020, light=.8)
    shank = smooth(z, .092, .098) * (1 - smooth(z, .146, .152)) * (np.abs(x + .001) < .024)
    s.high *= 1 - shank
    s.paint(shank, 1, .3)
    s.light *= .90 - .16 * smooth(noise(s.high.shape, 50, 51, 3), -.5, 1.5) * (1 - shank)
    s.shade *= .75 + .25 * smooth(s.high, 0, .0012)
    return s


def tongue_sheet(name: str) -> Sheet:
    s = Sheet("tongue", np.full((1, 1), .062), np.full((1, 1), .165))
    s.du, s.dv = np.broadcast_to(s.du, s.u.shape), np.broadcast_to(s.dv, s.u.shape)
    q = Draw(s)
    D = DESIGNS[name]
    v = (s.v - .22) / .78                               # (0 its top, 1 its foot)
    s.paint(np.ones_like(v), 0, .82)
    full = np.ones_like(v)
    if name in ("canvas_high",):
        weave(s, full, .0010)
    elif name in ("knit_low", "cage_mid"):
        knit(s, full, .0019)
    elif name in ("court_high", "gum_low"):
        s.paint(full, 0 if name == "gum_low" else 2, .8)
        mesh_net(s, full, .0022)
    else:
        mesh_net(s, full, .0028)
    if D["pad"] > .004 and name not in ("knit_low", "cage_mid"):
        edge = np.minimum(np.minimum(s.u, 1 - s.u) * q.mu, np.abs(v) * .13)
        leather(s, q.panel(np.where(v > -.01, .0085 - edge, -.05), 0, .55, thick=.0007, stitch=(.0018,)), 61)
    # The label: a woven patch with our mark, the same way round on either foot.
    d = np.minimum((.31 - np.abs(s.u - .5)) * q.mu, np.minimum(v - .045, .215 - v) * .13)
    q.panel(d, 1 if name != "canvas_high" else 3, .6, thick=.0010, stitch=(.0013,), thread=2)
    for k in range(2):
        h = .010 - .0026 * k
        q.ridge(np.where(np.abs(s.u - .5) * q.mu < h, (v - .175 + .040 * k) * .13 + np.abs(s.u - .5) * q.mu * .35, .05), .0010, .0005, 2, .45)
    for k in range(2):                                  # (loops the lace runs through)
        loop = np.minimum((.16 - np.abs(s.u - .5)) * q.mu, (.030 - np.abs(v - .36 - .30 * k)) * .13)
        q.panel(loop, 1, .7, thick=.0012, stitch=())
    s.shade *= 1 - .45 * smooth(v, .35, 1.0)            # (it lies in the shade of the laces)
    s.high = np.where(s.v < .20, 0, s.high)             # (its lining and rim, plain)
    s.light = np.where(s.v < .20, .96, s.light)
    s.paint((s.v < .20) * 1.0, 0, .85)
    return s


def collar_sheet(name: str) -> Sheet:
    s = Sheet("collar", np.full((1, 1), .40), np.full((1, 1), .05))
    s.du, s.dv = np.broadcast_to(s.du, s.u.shape), np.broadcast_to(s.dv, s.u.shape)
    t = np.minimum(s.u, 1 - s.u) * 2
    s.paint(np.ones_like(t), {"court_high": 2, "canvas_high": 3, "flight_mid": 0, "knit_low": 0, "strap_high": 1, "scale_low": 2, "cage_mid": 1, "gum_low": 0}[name], .84)
    if name in ("knit_low", "cage_mid"):
        knit(s, np.ones_like(t), .0018)
    else:
        mesh_net(s, np.ones_like(t) * (s.v > .12), .0020)
        s.light *= 1 + .02 * noise(s.high.shape, 2, 71)
    s.shade *= 1 - .62 * smooth(s.v, .55, 1.0)
    s.paint(smooth(t, .40, .44) * 1.0, 1 if name in ("court_high", "cage_mid") else 0, .6)
    return s


def lace_sheet(name: str) -> Sheet:
    s = Sheet("lace", np.full((1, 1), .30), np.full((1, 1), .017))
    s.du, s.dv = np.broadcast_to(s.du, s.u.shape), np.broadcast_to(s.dv, s.u.shape)
    s.paint(np.ones_like(s.u), {"court_high": 0, "canvas_high": 3, "flight_mid": 0, "knit_low": 2, "strap_high": 2, "scale_low": 1, "cage_mid": 2, "gum_low": 0}[name], .85)
    x, y = s.u * .30 / .0021, s.v * .017 / .0021
    a, b = np.sin((x + y) * np.pi), np.sin((x - y) * np.pi)
    t = np.maximum(np.abs(a) ** .7 * (np.sin(x * np.pi) > 0), np.abs(b) ** .7 * (np.sin(x * np.pi) <= 0))
    s.high += .00030 * t
    s.light *= .80 + .22 * t
    s.shade *= .94
    return s


def strap_sheet(name: str) -> Sheet:
    s = Sheet("strap", np.full((1, 1), .040), np.full((1, 1), .20))
    s.du, s.dv = np.broadcast_to(s.du, s.u.shape), np.broadcast_to(s.dv, s.u.shape)
    q = Draw(s)
    s.paint(np.ones_like(s.u), 0, .52)
    leather(s, np.ones_like(s.u), 81)
    e = np.minimum(np.minimum(s.u, 1 - s.u) * q.mu, np.minimum(s.v, 1 - s.v) * q.mv)
    q.stitch(e - .0045)
    q.stitch(e - .0068)
    q.panel(np.minimum((.30 - np.abs(s.u - .5)) * q.mu, np.minimum(s.v - .74, .93 - s.v) * q.mv), 2, .4, thick=.0012, stitch=(.0016,))
    for k in range(3):
        q.ridge(np.where(np.abs(s.u - .5) < .22, (s.v - .79 - .045 * k) * q.mv - np.abs(s.u - .5) * q.mu * .4, .05), .0014, .0006, 1, .4)
    s.shade *= 1 - .3 * np.exp(-(e / .0012) ** 2)
    return s


def pictures(name: str) -> dict[str, Image.Image]:
    own, light, rough, shade, clear = np.zeros((SIZE, SIZE, 3)), np.ones((SIZE, SIZE)), np.full((SIZE, SIZE), .7), np.ones((SIZE, SIZE)), np.zeros((SIZE, SIZE))
    nrm = np.zeros((SIZE, SIZE, 3))
    nrm[..., 2] = 1
    for make in (upper_sheet, wall_sheet, under_sheet, tongue_sheet, collar_sheet, lace_sheet, *((strap_sheet,) if DESIGNS[name].get("strap") else ())):
        s = make(name)
        y, x = s.at
        box = (slice(y, min(y + s.h, SIZE)), slice(x, min(x + s.w, SIZE)))
        cut = lambda a, b=box: a[:b[0].stop - b[0].start, :b[1].stop - b[1].start]  # noqa: E731
        high = gaussian_filter(s.high, .6)
        gy, gx = np.gradient(high)
        gx, gy = gx * s.w / np.maximum(s.du, 1e-4), gy * s.h / np.maximum(s.dv, 1e-4)
        n = np.stack([-gx * .9, gy * .9, np.ones_like(gx)], -1)      # (glTF's way: green up the picture)
        nrm[box] = cut(n / np.linalg.norm(n, axis=-1, keepdims=True))
        # (Hollows hold shade, and what stands out has caught the light and the wear.)
        hollow = np.clip((gaussian_filter(high, 7) - high) / .0009, -1, 1)
        own[box], light[box], rough[box], clear[box] = cut(s.own), cut(s.light * (1 - .10 * np.clip(hollow, 0, 1) + .04 * np.clip(-hollow, 0, 1))), cut(s.rough), cut(s.clear)
        shade[box] = cut(s.shade * (1 - .30 * np.clip(hollow, 0, 1)))
    b8 = lambda a: (np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)  # noqa: E731
    return {"c": Image.fromarray(np.dstack([b8(own), b8(light / 1.35)]), "RGBA"), "n": Image.fromarray(b8(nrm * .5 + .5)), "m": Image.fromarray(np.dstack([b8(shade), b8(rough), b8(clear)]))}


def main(out: Path, names: list[str]) -> None:
    out.mkdir(parents=True, exist_ok=True)
    held = dict(np.load(out / "shoes.npz")) if (out / "shoes.npz").is_file() else {}
    for name in names:
        m = build(name)
        held.update({f"{name}.{k}": v for k, v in m.items()})
        if "--mesh" not in sys.argv:
            for k, im in pictures(name).items():
                im.save(out / f"{name}_{k}.png")
        print(name, len(m["tri"]), "triangles", len(m["p"]), "points", np.round(m["p"].min(0), 3), np.round(m["p"].max(0), 3), flush=True)
    np.savez_compressed(out / "shoes.npz", **held)
    (out / "ways.json").write_text(json.dumps(WAYS))


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    main(Path(args[0]), args[1:] or list(DESIGNS))

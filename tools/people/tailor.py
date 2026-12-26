"""Clothes cut to a body: any of humans.json's people in any outfit of wardrobe.json, in a second or two.

``tailor.py <outfit> [...]``. Humanoit's own clothes take a minute and a half each and are one picture an
outfit; these are drawn round the same body as a tailor would -- a tube for the chest, two for the arms, two
for the legs, each as far off the body as its cut asks, hanging from the widest place above -- and all of
them, on everybody, wear one sheet of cloths (fabrics.py) in colours given to them in the game. The body is
the person's plainly dressed one (bases.json); of its clothes only the shoes are kept.
"""
from __future__ import annotations

import json
import os
import shutil
import struct
import sys
from pathlib import Path

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

sys.path.insert(0, str(Path(__file__).parent))
import wear_human as W  # noqa: E402
from fabrics import BOTTOMS, PLAIN, TOPS, spot_of  # noqa: E402

HUMANOIT = Path(os.environ.get("KERBSIDE_HUMANOIT", "/Volumes/HP P700 1/Kerbside/humanoit-1223"))
#: How a cut stands on the body (metres): ease all round, how fast it may draw in below the widest place
#: (metres a metre), where its hem is below the hips' joint, its sleeve (share of the arm) and the arm's ease.
CUTS = {
    "tee": dict(ease=0.012, draw=0.16, hem=0.075, sleeve=0.40, arm=0.016, neck=0.020),
    "jersey": dict(ease=0.020, draw=0.07, hem=0.105, sleeve=0.37, arm=0.013, neck=0.020),
    "fitted": dict(ease=0.007, draw=0.34, hem=0.055, sleeve=0.36, arm=0.008, neck=0.028),
    "long": dict(ease=0.012, draw=0.18, hem=0.075, sleeve=0.97, arm=0.012, neck=0.016),
    "shirt": dict(ease=0.015, draw=0.15, hem=0.105, sleeve=0.98, arm=0.017, neck=0.008),
    "rolled": dict(ease=0.015, draw=0.15, hem=0.105, sleeve=0.60, arm=0.019, neck=0.008),
    "polo": dict(ease=0.013, draw=0.16, hem=0.075, sleeve=0.38, arm=0.016, neck=0.008),
    "knit": dict(ease=0.021, draw=0.12, hem=0.070, sleeve=0.99, arm=0.020, neck=0.012),
    "hoodie": dict(ease=0.026, draw=0.09, hem=0.075, sleeve=0.99, arm=0.023, neck=0.014),
    "jacket": dict(ease=0.034, draw=0.10, hem=0.070, sleeve=0.99, arm=0.026, neck=0.012),
    "puffer": dict(ease=0.050, draw=0.06, hem=0.080, sleeve=0.98, arm=0.040, neck=0.012),
    "blazer": dict(ease=0.030, draw=0.20, hem=0.175, sleeve=0.98, arm=0.022, neck=0.012),
    "coat": dict(ease=0.036, draw=0.06, hem=0.430, sleeve=0.99, arm=0.028, neck=0.012),
}
#: Legs: the ease at the thigh, the knee and the hem; how far down the leg (1 is the ankle).
LEGS = {
    "slim": (0.008, 0.009, 0.010, 1.0), "straight": (0.012, 0.024, 0.030, 1.03), "loose": (0.020, 0.040, 0.046, 1.04),
    "wide": (0.020, 0.052, 0.082, 1.05), "jogger": (0.018, 0.028, 0.010, 0.96), "shorts": (0.026, 0.030, 0.034, 0.46), "ballshorts": (0.036, 0.056, 0.066, 0.53), "crop": (0.012, 0.022, 0.026, 0.90),
}
ROUND, ARM_ROUND, LEG_ROUND = 32, 12, 20
#: Basketball players (hoops_players.json) with a woman's shoulders.
SLIGHT = ("hoops_06_b",)


class Body:
    """The whole undressed body under a person's clothes, and where its joints are."""
    def __init__(self, name: str):
        g = W.Glb(HUMANOIT / f"raw/{name}.glb")
        nodes = g.j["nodes"]
        world, _ = W.worlds(g.j)
        self.at = {W.bare(n["name"]): world[i][:3, 3] for i, n in enumerate(nodes) if "name" in n}
        self.joints = [W.bare(nodes[i]["name"]) for i in g.j["skins"][0]["joints"]]
        whole = next(n for n in nodes if n.get("name", "").startswith("Fitted body") and "mesh" in n)
        prims = g.j["meshes"][whole["mesh"]]["primitives"]
        a = prims[0]["attributes"]
        self.p = g.read(a["POSITION"]).astype(float)
        self.w = np.zeros((len(self.p), len(self.joints)), np.float32)
        np.add.at(self.w, (np.arange(len(self.p))[:, None], g.read(a["JOINTS_0"]).astype(int)), g.read(a["WEIGHTS_0"]).astype(np.float32))
        self.w /= np.maximum(self.w.sum(1, keepdims=True), 1e-6)
        self.arm = {s: self.share(*(j for j in self.joints if j.startswith(s) and ("Arm" in j or "Hand" in j))) for s in ("Left", "Right")}
        self.leg = {s: self.share(*(j for j in self.joints if j.startswith(s) and any(k in j for k in ("Leg", "Foot", "Toe")))) for s in ("Left", "Right")}
        self.head = self.share("Head", *(j for j in self.joints if "Jaw" in j or "Eye" in j))
        self.tree, self.wide = cKDTree(self.p), name.startswith(("male", "hoops")) and name not in SLIGHT
        shoes = [n for n in nodes if any(k in n.get("name", "").lower() for k in ("boot", "high-top", "shoe")) and "mesh" in n]
        self.shoes = np.concatenate([g.read(q["attributes"]["POSITION"]).astype(float) for n in shoes for q in g.j["meshes"][n["mesh"]]["primitives"][:1]]) if shoes else np.zeros((0, 3))

    def share(self, *names: str) -> np.ndarray:
        return self.w[:, [self.joints.index(n) for n in names if n in self.joints]].sum(1) if names else np.zeros(len(self.p))


def around(points: np.ndarray, centre, first, second, n: int, slab: float, normal=None) -> np.ndarray:
    """How far the body reaches in ``n`` directions round ``centre``, in the plane of ``first`` and ``second``
    (a slab that thick); no answer where there is nothing."""
    d = points - centre
    normal = np.cross(first, second) if normal is None else normal
    d = d[np.abs(d @ normal) < slab]
    out = np.full(n, np.nan)
    if len(d) < 8:
        return out
    x, y = d @ first, d @ second
    k = np.round(np.arctan2(y, x) / (2 * np.pi) * n).astype(int) % n
    r = np.hypot(x, y)
    for shift in (-1, 0, 1):
        top = np.full(n, -1.0)
        np.maximum.at(top, (k + shift) % n, r * np.cos(np.arctan2(y, x) - ((k + shift) % n) * 2 * np.pi / n))
        out = np.fmax(out, np.where(top > 0, top, np.nan))
    return out


def filled(r: np.ndarray, spare: float) -> np.ndarray:
    ok = np.isfinite(r)
    if not ok.any():
        return np.full_like(r, spare)
    k = np.arange(len(r))
    return np.where(ok, r, np.interp(k, np.r_[k[ok] - len(r), k[ok], k[ok] + len(r)], np.tile(r[ok], 3)))


def bridged(r: np.ndarray, how: float = 1.0) -> np.ndarray:
    """Cloth goes straight across a hollow: a ring of reaches made (that much) convex."""
    n = len(r)
    t = np.arange(n) * 2 * np.pi / n
    p = np.c_[np.cos(t), np.sin(t)] * r[:, None]
    out = r.copy()
    for i in range(n):
        for a in range(1, n // 2):
            for b in (a, a - 1, a + 1):
                if not 0 < b < n // 2:
                    continue
                q, s = p[(i - a) % n], p[(i + b) % n]
                e = s - q
                den = np.cos(t[i]) * e[1] - np.sin(t[i]) * e[0]
                if abs(den) > 1e-9:
                    out[i] = max(out[i], (q[0] * e[1] - q[1] * e[0]) / den)
    return r + (out - r) * how


def eased(r: np.ndarray, times: int = 1) -> np.ndarray:
    for _ in range(times):
        r = 0.25 * np.roll(r, 1) + 0.5 * r + 0.25 * np.roll(r, -1)
    return r


class Cloth:
    """Points, triangles and where on the sheet of cloths each is, as garments are added."""
    def __init__(self, seed: int):
        self.p, self.uv, self.flag, self.edge, self.tri, self.pin, self.n = [], [], [], [], [], [], 0
        self.rng = np.random.default_rng(seed)

    def add(self, p, uv, tri, flag, edge, pin=0.55) -> int:
        """``pin``: how much of the arm's pull on each point is the shoulder's instead (a seam sits on the shoulder)."""
        at = self.n
        p = np.asarray(p, float).reshape(-1, 3)
        self.p.append(p), self.uv.append(np.asarray(uv, float).reshape(-1, 2)), self.edge.append(np.broadcast_to(np.asarray(edge, float).ravel() if np.ndim(edge) else edge, (len(p),)).copy())
        self.flag.append(np.tile(np.eye(3)[flag], (len(p), 1))), self.tri.append(np.asarray(tri).reshape(-1, 3) + at)
        self.pin.append(np.broadcast_to(np.asarray(pin, float).ravel() if np.ndim(pin) else pin, (len(p),)).copy())
        self.n += len(p)
        return at

    def tube(self, rings: np.ndarray, u: np.ndarray, v: np.ndarray, place, flag: int, edge: np.ndarray, closed: bool = True, out: bool = True, pin=0.55) -> int:
        """Rings (ring, round, 3); ``u`` and ``v`` (0..1) of each point in its cloth's place on the sheet."""
        k, n = rings.shape[:2]
        if closed:
            rings, edge = np.concatenate([rings, rings[:, :1]], 1), np.concatenate([edge, edge[:, :1]], 1)
            n += 1
        if np.ndim(pin):
            pin = np.asarray(pin)[:, None] * np.ones((1, n))
        a = (np.arange(k - 1)[:, None] * n + np.arange(n - 1)[None]).ravel()
        tri = np.concatenate([np.c_[a, a + n, a + 1], np.c_[a + 1, a + n, a + n + 1]])
        if not out:
            tri = tri[:, ::-1]
        return self.add(rings, place(u, v), tri, flag, edge, pin)


def lay_top(c: Cloth, b: Body, cut: str, cloth: str, flag: int = 0, opening: float = 0.0, over: float = 0.0, sleeves: bool = True) -> dict:
    """A top: ``opening`` is how far (radians, each side) its front stands open; ``over`` lies it over another."""
    q = CUTS[cut]
    at, y_arm = b.at, min(b.at["LeftArm"][1], b.at["RightArm"][1])
    arms, trunk = b.arm["Left"] + b.arm["Right"], None
    trunk = b.p[(arms < 0.35) & (b.head < 0.5)]
    pit, hem = y_arm - 0.115, at["Hips"][1] - q["hem"]
    fore, left = np.array([0, 0, 1.0]), np.array([1.0, 0, 0])
    n = ROUND
    t = np.arange(n) * 2 * np.pi / n                        # (0 is the front, a quarter is their left)
    middle = lambda y: np.median(trunk[np.abs(trunk[:, 1] - y) < 0.02][:, 2]) if (np.abs(trunk[:, 1] - y) < 0.02).sum() > 8 else 0.0  # noqa: E731
    down = np.linspace(pit, hem, max(6, int((pit - hem) / 0.055)))
    zs = np.array([middle(y) for y in down])
    zs = np.convolve(np.pad(zs, 2, mode="edge"), np.ones(5) / 5, "valid")
    rings, last = [], None
    under = np.concatenate([p for p, f in zip(c.p, c.flag) if f[0, 1] or (over and f[0, 2])] or [np.zeros((0, 3))])     # (it goes over what is worn below)
    for k, (y, z) in enumerate(zip(down, zs)):
        r = bridged(eased(filled(around(trunk, np.array([0, y, z]), fore, left, n, 0.014), 0.16)), 0.85) + q["ease"] + over
        if last is not None:
            r = np.maximum(r, last - q["draw"] * (down[k - 1] - y))
        r = np.fmax(r, bridged(filled(around(under, np.array([0, y, z]), fore, left, n, 0.05), 0.0)) + 0.011 + over * 0.5)
        last = r
        rings.append((np.array([0, y, z]), r))
    # Over the shoulders to the neck: the reach along rays that climb from the chest to its opening.
    heart = np.array([0, pit, zs[0]])
    neck = at["Neck"] + [0, 0.012 - q["neck"] * 0.9 + over * 0.4, 0.004]
    throat = b.p[(np.abs(b.p[:, 1] - neck[1] - 0.012) < 0.012) & (np.hypot(b.p[:, 0], b.p[:, 2] - neck[2]) < 0.11)]
    nr = eased(filled(around(np.c_[throat[:, 0], np.full(len(throat), neck[1]), throat[:, 2]], neck, fore, left, n, 0.02), 0.062), 2) + 0.004 + q["neck"] * (0.55 + 0.45 * np.cos(t)) + over * 0.3
    mouth = neck + np.outer(np.cos(t) * nr, fore) + np.outer(np.sin(t) * nr, left)
    mouth[:, 1] -= np.clip(np.cos(t), 0, 1) ** 2 * (0.022 + q["neck"] * 1.1) - 0.008 * np.clip(-np.cos(t), 0, 1)
    body_ring = np.array([o + np.outer(np.cos(t) * r, fore) + np.outer(np.sin(t) * r, left) for o, r in rings])
    upper = trunk[trunk[:, 1] > pit - 0.03] - heart
    far = np.linalg.norm(upper, axis=1)
    rays = cKDTree(upper / far[:, None])
    limit = abs(at["LeftArm"][0]) - 0.002
    climbs, first = [], body_ring[0] - heart
    steps = np.array([0.18, 0.36, 0.54, 0.70, 0.84, 0.94])
    for s in steps:
        a, z = first / np.linalg.norm(first, axis=1, keepdims=True), mouth - heart
        z = z / np.linalg.norm(z, axis=1, keepdims=True)
        d = a * (1 - s) + z * s
        d /= np.linalg.norm(d, axis=1, keepdims=True)
        near = rays.query_ball_point(d, 0.085)
        reach = np.array([np.percentile(far[i], 92) if len(i) > 3 else np.nan for i in near])
        reach = eased(filled(reach, 0.17), 1) + q["ease"] * (1 - 0.65 * s) + over
        reach += 0.010 * np.clip(np.abs(d[:, 0]) - 0.45, 0, 0.4) / 0.4
        reach = np.minimum(reach, (limit + q["ease"] * 0.6 + over) / np.maximum(np.abs(d[:, 0]), 0.05))
        climbs.append(heart + d * reach[:, None])
    p = np.concatenate([mouth[None], np.array(climbs[::-1]), body_ring])
    p[1:len(steps) + 2, :] = 0.25 * p[:len(steps) + 1] + 0.5 * p[1:len(steps) + 2] + 0.25 * p[2:len(steps) + 3]
    # What cloth does of itself: shallow hangs that grow to the hem.
    drop = np.clip((pit - p[..., 1]) / max(pit - hem, 0.1), 0, 1)
    wave = sum(c.rng.uniform(0.4, 1) * np.sin(t[None] * f + c.rng.uniform(0, 6.3) + drop * c.rng.uniform(-1.5, 1.5)) for f in (3, 5, 7)) / 3
    p += (np.outer(np.cos(t), fore) + np.outer(np.sin(t), left))[None] * (wave * drop * (0.007 if cut != "puffer" else 0.003))[..., None]
    if cut in ("knit", "hoodie", "puffer", "jacket"):       # (a band at the hem draws it in)
        p[-1] += (p[-1] - [0, p[-1, 0, 1], zs[-1]]) * [-0.025, 0, -0.025]
    place = spot_of(cloth, "body")
    along = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=2).mean(1))]
    v = along / along[-1]
    edge = np.minimum(along, along[-1] - along)[:, None] * np.ones((1, n))
    if opening:
        # The front stands open, wider below: the ring runs from one edge to the other round the back.
        gap = opening * (0.55 + 0.75 * v)
        out = []
        for k in range(len(p)):
            want = np.linspace(gap[k], 2 * np.pi - gap[k], n + 1)
            ring = np.concatenate([p[k], p[k, :1]])
            out.append(np.stack([np.interp(want, np.r_[t, 2 * np.pi], ring[:, i]) for i in range(3)], 1))
        p = np.array(out)
        p[:, [0, -1], 2] += 0.004
        u = np.linspace(0, 1, n + 1)[None] * np.ones((len(p), 1))
        c.tube(p, u, v[:, None] * np.ones((1, n + 1)), place, flag, np.concatenate([edge, edge[:, :1]], 1) * (np.minimum(u, 1 - u) > 0.06), closed=False)
        # (and its edges have a thickness: a strip turned in)
        for e, sign in ((0, 1), (-1, -1)):
            strip = np.stack([p[:, e], p[:, e] + [sign * 0.016, 0, -0.022]], 1)
            c.tube(strip, np.array([[0.0, 0.02]] * len(p)) if e == 0 else np.array([[1.0, 0.98]] * len(p)), v[:, None] * np.ones((1, 2)), place, flag, np.zeros((len(p), 2)), closed=False, out=e != 0)
    else:
        u = np.linspace(0, 1, n + 1)[None] * np.ones((len(p), 1))
        c.tube(p, u, v[:, None] * np.ones((1, n + 1)), place, flag, edge)
    if sleeves:
        for side, sign in (("Left", 1), ("Right", -1)):
            sleeve(c, b, side, sign, q, cloth, flag, over, cut)
    return {"mouth": mouth, "neck": neck, "t": t, "opening": opening, "front": p[:, 0], "hem": hem}


def sleeve(c: Cloth, b: Body, side: str, sign: int, q: dict, cloth: str, flag: int, over: float, cut: str) -> None:
    arm = b.p[(b.arm[side] > 0.25) | ((b.share(side + "Shoulder") > 0.3) & (np.abs(b.p[:, 0]) > abs(b.at[side + "Arm"][0]) - 0.05))]
    s, e, h = (b.at[side + k] for k in ("Arm", "ForeArm", "Hand"))
    length = [np.linalg.norm(e - s), np.linalg.norm(h - e)]
    whole = sum(length)
    stop = q["sleeve"] * whole
    # (It begins inside the body of the garment, drawn in: ending level with it, one looked into the armhole.)
    marks = np.r_[-0.068, -0.035, 0.0, np.linspace(0.05, stop, max(4, int(stop / 0.052)))]
    n = ARM_ROUND
    rings, last = [], None
    for m in marks:
        o = s + (e - s) * m / length[0] if m < length[0] else e + (h - e) * (m - length[0]) / length[1]
        bend = np.clip((m - length[0]) / 0.10 + 0.5, 0, 1)
        way = (e - s) / length[0] * (1 - bend) + (h - e) / length[1] * bend
        lean = np.clip((m + 0.035) / 0.10, 0, 1)            # (the armhole stands upright; the sleeve goes with the arm)
        way = way * lean + np.array([sign, -0.35, 0.0]) * (1 - lean)
        way /= np.linalg.norm(way)
        up = np.array([0, 1.0, 0]) - way[1] * way
        up /= np.linalg.norm(up)
        fore = np.cross(up, way) * sign
        r = filled(around(arm, o, up, fore, n, 0.016, way), 0.05)
        cap = np.interp(m, [-0.035, 0.0, 0.05, 0.12, 0.25], [0.044, 0.053, 0.060, 0.064, 0.072]) * (1.0 if b.wide else 0.93)
        cap = cap * (1 - 0.22 * np.clip(np.cos(np.arange(n) * 2 * np.pi / n), 0, 1) * np.clip(1 - m / 0.12, 0, 1))     # (its top lies along the shoulder)
        r = np.minimum(eased(bridged(r, 0.7), 1), cap) + q["arm"] * (1 - 0.45 * np.clip(m / whole, 0, 1)) + over * (0.3 if m < 0.05 else 0.8)
        if m < -0.035:
            r = r * 0.62
        if last is not None:
            r = np.maximum(r, last - (0.42 if m < 0.10 else 0.34 if cut != 'puffer' else 0.16) * (m - was))
        last, was = r, m
        crease = 0.0035 * np.sin(m * 95 + np.arange(n) * 1.3) * np.exp(-((m - length[0]) / 0.06) ** 2)
        a = np.arange(n) * 2 * np.pi / n
        rings.append(o + np.outer(np.cos(a) * (r + crease), up) + np.outer(np.sin(a) * (r + crease), fore))
    p = np.array(rings)
    if cut in ("knit", "hoodie", "puffer", "jacket") and q["sleeve"] > 0.9:
        o = p[-1].mean(0)
        p[-1] = o + (p[-1] - o) * 0.80
    along = np.maximum(marks + 0.035, 0)
    whole += 0.035
    held = np.interp(marks, [-0.035, 0.0, 0.05, 0.10, 0.15], [1.0, 0.85, 0.45, 0.15, 0.0])
    edge = np.minimum(stop - marks, 0.2)[:, None] * np.ones((1, n))
    c.tube(p, (np.clip(along / max(whole * 0.99, 0.1), 0, 1))[:, None] * np.ones((1, n + 1)), np.linspace(0, 1, n + 1)[None] * np.ones((len(p), 1)), spot_of(cloth, "arm"), flag, edge, out=sign < 0, pin=held)
    # The cuff is turned in, so that no one looks up a sleeve and sees through it.
    o = p[-1].mean(0)
    lip = np.stack([p[-1], o + (p[-1] - o) * 0.86 + (p[-2].mean(0) - o) * 0.25])
    c.tube(lip, np.full((2, n + 1), 0.985 * (stop + 0.035) / whole), np.linspace(0, 1, n + 1)[None] * np.ones((2, 1)), spot_of(cloth, "arm"), flag, np.zeros((2, n)), out=sign < 0, pin=0.0)


def lay_collar(c: Cloth, top: dict, kind: str, cloth: str, flag: int = 0) -> None:
    """What stands at the neck: a shirt's turned collar, a jacket's band, a hood lying on the back, lapels."""
    t, mouth, neck = top["t"], top["mouth"], top["neck"]
    outwards = np.c_[np.sin(t), np.zeros(len(t)), np.cos(t)]
    plain = spot_of(cloth, "trim")
    order = np.r_[np.arange(len(t)), 0]
    u = np.linspace(0, 1, len(order))
    ajar = max(top["opening"] * 0.55, 0.10 if kind in ("collar", "polo") else 0.0)
    ang = np.linspace(ajar, 2 * np.pi - ajar, len(order))
    ring = np.stack([np.interp(ang, np.r_[t, 2 * np.pi], mouth[order][:, i]) for i in range(3)], 1)
    out = np.c_[np.sin(ang), np.zeros(len(ang)), np.cos(ang)]
    front = np.clip(np.cos(ang), 0, 1)
    if kind in ("collar", "polo"):
        high, wide = (0.030, 0.052) if kind == "collar" else (0.024, 0.042)
        rows = [ring - [0, 0.004, 0], ring + [0, high, 0] + out * -0.002, ring + [0, high + 0.003, 0] + out * 0.006,
                ring + [0, high * 0.45, 0] + out * 0.016, ring + [0, high - wide * 0.92, 0] + out * (0.022 + 0.012 * front[:, None]) - [0, 1, 0] * (front ** 6)[:, None] * 0.022]
    elif kind == "band":
        rows = [ring - [0, 0.004, 0], ring + [0, 0.030, 0] + out * 0.004, ring + [0, 0.046, 0] + out * 0.004, ring + [0, 0.043, 0] - out * 0.004, ring + [0, 0.012, 0] - out * 0.006]
    elif kind == "puff":
        rows = [ring - [0, 0.006, 0] + out * 0.004, ring + [0, 0.020, 0] + out * 0.024, ring + [0, 0.052, 0] + out * 0.020, ring + [0, 0.058, 0], ring + [0, 0.020, 0] - out * 0.004]
    elif kind == "hood":
        back = np.clip(0.5 - 0.62 * np.cos(ang), 0.12, 1)[:, None]
        rows = [ring + [0, -0.004, 0], ring + [0, 0.030, 0] * back + out * 0.008, ring + [0, 0.042, 0] * back + out * (0.012 + 0.030 * back), ring + [0, 0.018, 0] * back + out * (0.016 + 0.060 * back),
                ring - [0, 0.040, 0] * back + out * (0.014 + 0.066 * back), ring - [0, 0.090, 0] * back ** 2 + out * (0.010 + 0.040 * back), ring - [0, 0.105, 0] * back ** 2 + out * 0.004]
    elif kind == "lapel":
        # A notch either side of a front that falls open, lying on the coat's own edge.
        stand = [ring - [0, 0.004, 0], ring + [0, 0.026, 0] + out * 0.001, ring + [0, 0.028, 0] + out * 0.007, ring + [0, 0.0, 0] + out * 0.022, ring - [0, 0.016, 0] + out * 0.030]
        rows = stand
        edge = top["front"]
        k = len(edge) // 2 + 2
        for e, sign in ((top["left_edge"], 1), (top["right_edge"], -1)):
            line = e[:k]
            wide = np.interp(np.linspace(0, 1, k), [0, 0.22, 0.26, 0.62, 1], [0.050, 0.062, 0.078, 0.052, 0.006])
            lap = np.stack([line + [0, 0, 0.004], line + np.c_[sign * wide, np.zeros(k), np.full(k, 0.010) - np.linspace(0.006, 0, k)]], 1)
            c.tube(lap, np.array([[0.1, 0.4]] * k), np.linspace(0, 1, k)[:, None] * np.ones((1, 2)), plain, flag, np.zeros((k, 2)), closed=False, out=sign < 0)
    else:                                                   # a crew neck's rib
        rows = [ring + out * 0.001, ring + [0, 0.010, 0] - out * 0.004, ring + [0, 0.013, 0] - out * 0.009, ring + [0, 0.004, 0] - out * 0.012]
    rows = np.array(rows)
    closed = kind not in ("collar", "polo", "band", "puff", "lapel")
    if kind in ("band", "puff") and not top["opening"]:
        closed = False
    c.tube(rows[::-1], u[None] * np.ones((len(rows), 1)), np.linspace(1, 0, len(rows))[:, None] * np.ones((1, len(u))), plain, flag, np.zeros(rows.shape[:2]), closed=False)


def lay_legs(c: Cloth, b: Body, cut: str, cloth: str, flag: int = 1) -> None:
    thigh, knee, foot, far = LEGS[cut]
    at = b.at
    waist, split = at["Hips"][1] + 0.085, at["LeftUpLeg"][1] - 0.085
    fore, left = np.array([0, 0, 1.0]), np.array([1.0, 0, 0])
    trunk = b.p[(b.arm["Left"] + b.arm["Right"] < 0.3)]
    n = 24
    t = np.arange(n) * 2 * np.pi / n
    rows, last = [], None
    levels = np.linspace(waist, split + 0.02, 6)
    zs = np.array([np.median(trunk[np.abs(trunk[:, 1] - y) < 0.02][:, 2]) for y in levels])
    zs = np.convolve(np.pad(zs, 1, mode="edge"), np.ones(3) / 3, "valid")
    for k, (y, z) in enumerate(zip(levels, zs)):
        o = np.array([0, y, z])
        r = bridged(eased(filled(around(trunk, o, fore, left, n, 0.014), 0.15)), 0.7) + 0.005 + (thigh - 0.003) * k / 5
        if last is not None:
            r = np.maximum(r, last - 0.012)
        last = r
        rows.append(o + np.outer(np.cos(t) * r, fore) + np.outer(np.sin(t) * r, left))
    rows = np.array(rows)
    for side, sign in (("Left", 1), ("Right", -1)):
        # Its own half of the hips, then the leg, whose inner side starts at the fork.
        half = rows[:, [(sign * k) % n for k in range(n // 2 + 1)]]
        inner = 8
        m = n // 2 + 1 + inner - 1
        hip, kn, an = at[side + "UpLeg"], at[side + "Leg"], at[side + "Foot"]
        stop = hip[1] + (an[1] - hip[1]) * far - (0.03 if far > 1 else 0)
        leg = b.p[(b.leg[side] > 0.35) & (b.p[:, 0] * sign > -0.004)]
        if far > 0.95:
            shoe = b.shoes[(b.shoes[:, 0] * sign > 0) & (b.shoes[:, 1] > 0.075)]
            leg = np.concatenate([leg, shoe[shoe[:, 2] < an[2] + 0.075]])
        angle = np.r_[np.linspace(0, np.pi, n // 2 + 1), np.linspace(np.pi, 2 * np.pi, inner + 1)[1:-1]]
        f, bk = half[-1, 0], half[-1, -1]
        s = np.linspace(0, 1, inner + 1)[1:-1, None]
        fork = bk * (1 - s) + f * s - np.array([0, 1, 0]) * (np.sin(s * np.pi) ** 0.6) * 0.055
        fork[:, 0] = sign * 0.002
        rings, prev = [np.concatenate([half[-1], fork])], None
        ys = np.r_[split - 0.045, np.linspace(split - 0.10, stop, max(4, int((split - 0.10 - stop) / 0.062)))]
        for y in ys:
            o = hip + (kn - hip) * (hip[1] - y) / (hip[1] - kn[1]) if y > kn[1] else kn + (an - kn) * (kn[1] - y) / (kn[1] - an[1])
            o = np.array([o[0], y, o[2]])
            g = (hip[1] - y) / (hip[1] - an[1])
            ease = float(np.interp(g, [0.1, 0.5, 0.75, 1.0], [thigh, knee, (knee + foot) / 2, foot]))
            fine = around(leg, o, fore, sign * left, 24, 0.014)
            r = np.interp(angle, np.linspace(0, 2 * np.pi, 25), np.r_[(q := np.minimum(eased(bridged(filled(fine, 0.07), 0.8), 1), 0.125)), q[0]]) + ease
            if y < an[1] + 0.16:                            # (over the shoe's neck, not out to its toe)
                r = np.minimum(r, 0.060 + ease + 0.018 * np.clip(np.cos(angle), 0, 1))
            if prev is not None:
                r = np.maximum(r, prev[1] - {"slim": 0.32, "jogger": 0.24}.get(cut, 0.13) * (prev[0] - y))
            prev = (y, r)
            fold = 0.0
            if far > 0.95:                                  # it breaks over the shoe, and behind the knee
                fold = 0.005 * np.sin((y - stop) * 120 + np.cos(angle) * 1.5) * np.exp(-((y - stop - 0.05) / 0.06) ** 2)
            fold = fold + 0.0035 * np.sin(y * 105 + angle * 2) * np.exp(-((y - kn[1]) / 0.07) ** 2)
            x = np.outer(np.cos(angle) * (r + fold), fore) + np.outer(np.sin(angle) * (r + fold), sign * left)
            ring = o + x
            ring[:, 0] = sign * np.maximum(ring[:, 0] * sign, 0.003 if y > split - 0.12 else 0.008)
            rings.append(ring)
        if cut == "jogger":
            o = rings[-1].mean(0)
            rings[-1] = o + (rings[-1] - o) * [0.86, 1, 0.86]
        rings = np.array(rings)
        rings[1] = 0.25 * rings[0] + 0.5 * rings[1] + 0.25 * rings[2]
        place = spot_of(cloth, "leg")
        along = np.r_[levels[0] - levels, levels[0] - rings[1:, :, 1].mean(1)]
        whole = levels[0] - (hip[1] + (an[1] - hip[1]) * 1.05 - 0.03)
        lu = np.clip(along / whole, 0, 1)
        k0 = len(levels)
        c.tube(half, lu[:k0, None] * np.ones((1, n // 2 + 1)), (angle[:n // 2 + 1] / (2 * np.pi))[None] * np.ones((k0, 1)), place, flag, np.minimum(along[:k0], 0.2)[:, None] * np.ones((1, n // 2 + 1)), closed=False, out=sign > 0)
        c.tube(rings, np.r_[lu[k0 - 1], lu[k0:]][:, None] * np.ones((1, m + 1)), np.r_[angle / (2 * np.pi), 1.0][None] * np.ones((len(rings), 1)), place, flag,
               np.minimum(rings[:, :, 1].mean(1) - stop, 0.2)[:, None] * np.ones((1, m)), out=sign > 0)
        o = rings[-1].mean(0)
        lip = np.stack([rings[-1], o + (rings[-1] - o) * 0.88 + [0, 0.02, 0]])
        c.tube(lip, np.full((2, m + 1), lu[-1] - 0.004), np.r_[angle / (2 * np.pi), 1.0][None] * np.ones((2, 1)), place, flag, np.zeros((2, m)), out=sign > 0)


def lay_skirt(c: Cloth, b: Body, length: float, flare: float, cloth: str, flag: int = 1) -> None:
    at, n = b.at, ROUND
    waist = at["Hips"][1] + 0.095
    stop = waist - length * (at["Hips"][1] - at["LeftFoot"][1])
    fore, left = np.array([0, 0, 1.0]), np.array([1.0, 0, 0])
    trunk = b.p[(b.arm["Left"] + b.arm["Right"] < 0.3)]
    t = np.arange(n) * 2 * np.pi / n
    levels = np.r_[waist, np.linspace(waist - 0.04, stop, max(5, int((waist - stop) / 0.055)))]
    rows, last = [], None
    z0 = np.median(trunk[np.abs(trunk[:, 1] - waist) < 0.02][:, 2])
    for k, y in enumerate(levels):
        o = np.array([0, y, z0])
        r = bridged(eased(filled(around(trunk, o, fore, left, n, 0.014), 0.15)), 1.0) + 0.006
        if last is not None:
            r = np.maximum(r, last + flare * (levels[k - 1] - y))
        last = r
        g = (waist - y) / (waist - stop)
        wave = 0.012 * flare * 4 * g * np.sin(t * 8 + 0.6)
        rows.append(o + np.outer(np.cos(t) * (r + wave), fore) + np.outer(np.sin(t) * (r + wave), left))
    along = waist - levels
    c.tube(np.array(rows), (along / 0.75)[:, None].clip(0, 1) * np.ones((1, n + 1)), np.linspace(0, 1, n + 1)[None] * np.ones((len(rows), 1)), spot_of(cloth, "leg"), flag,
           np.minimum(along, along[-1] - along)[:, None] * np.ones((1, n)))


def sew(c: Cloth, b: Body) -> dict:
    """All of it as one part: points, normals, places on the sheet, whose colour, joints and weights."""
    p, uv, flag, edge, tri = np.concatenate(c.p), np.concatenate(c.uv), np.concatenate(c.flag), np.concatenate(c.edge), np.concatenate(c.tri)
    area = np.linalg.norm(np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]]), axis=1)
    tri = tri[area > 1e-9]
    _, same = np.unique((p * 4000).round().astype(int), axis=0, return_inverse=True)
    same = same.ravel()
    face = np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]])
    # (Two layers may touch: only what faces the same way is smoothed together.)
    nrm = np.zeros((same.max() + 1, 3))
    for k in range(3):
        np.add.at(nrm, same[tri[:, k]], face)
    nrm = nrm[same]
    nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
    d, i = b.tree.query(p, k=8)
    k = 1 / (d + 0.004)
    w = (b.w[i] * (k / k.sum(1, keepdims=True))[..., None]).sum(1)
    for j, name in enumerate(b.joints):                     # (a cuff goes with the forearm, a hem with the shin)
        for part, to in (("Hand", "ForeArm"), ("Foot", "Leg"), ("Toe", "Leg")):
            if part in name and name.startswith(("Left", "Right")):
                side = "Left" if name.startswith("Left") else "Right"
                w[:, b.joints.index(side + to)] += w[:, j]
                w[:, j] = 0
    pin = np.concatenate(c.pin)
    for side in ("Left", "Right"):
        a, h = b.joints.index(side + "Arm"), b.joints.index(side + "Shoulder")
        w[:, h] += w[:, a] * pin
        w[:, a] *= 1 - pin
    # Cloth spreads a joint's pull wider than skin does.
    e = np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])
    e = same[e]
    m = same.max() + 1
    link = coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (m, m)).tocsr()
    link.data[:] = 1
    each = np.maximum(np.asarray(link.sum(1)).ravel(), 1)
    ws = np.zeros((m, w.shape[1]))
    ws[same] = w
    for _ in range(4):
        ws = 0.5 * ws + 0.5 * (link @ ws) / each[:, None]
    w = ws[same]
    top = np.argsort(-w, 1)[:, :4]
    tw = np.take_along_axis(w, top, 1)
    tw /= tw.sum(1, keepdims=True)
    return {"p": p, "n": nrm, "uv": uv, "flag": flag, "edge": edge, "tri": tri, "j": top, "w": tw}


def pieces(p: np.ndarray, tri: np.ndarray) -> np.ndarray:
    """Which separate piece each triangle belongs to."""
    _, c = np.unique((p * 5000).round().astype(int), axis=0, return_inverse=True)
    e = c.ravel()[tri]
    n = e.max() + 1
    _, of = connected_components(coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 2]])), (n, n)), False)
    return of[e[:, 0]]


def outfit(name: str, base: str, wears: dict) -> dict:
    """slim/<name>.glb and what goes beside it: ``base``'s head, hands and shoes in the clothes asked for."""
    b, c = Body(base), Cloth(int.from_bytes(name.encode()[-5:], "little"))
    if "legs" in wears:
        lay_legs(c, b, wears["legs"][0], wears["legs"][1])
    if "skirt" in wears:
        lay_skirt(c, b, wears["skirt"][0], wears["skirt"][1], wears["skirt"][2])
    under = wears.get("under")
    if under:
        first = lay_top(c, b, under[0], under[1], 2, sleeves=False)
        lay_collar(c, first, under[2] if len(under) > 2 else "rib", under[1], 2)
    cut, cloth, neck = wears["top"][:3]
    was = len(c.p)
    top = lay_top(c, b, cut, cloth, 0, opening=wears.get("open", 0.0), over=0.012 if under else 0.0)
    if top["opening"]:
        ring = c.p[was].reshape(-1, ROUND + 1, 3)
        top["left_edge"], top["right_edge"] = ring[:, 0], ring[:, -1]
    lay_collar(c, top, neck, cloth, 0)
    shod = None
    if "shoes" in wears:                                    # (basketball shoes, and the socks in them)
        import hoops_fit
        shod = hoops_fit.lay_shoes(c, b, *wears["shoes"][:2])
    made = sew(c, b)
    # The body the new clothes go on: its shoes, and only the skin they leave out.
    g = W.Glb(HUMANOIT / f"slim/{base}.glb")
    j, blob = json.loads(json.dumps(g.j)), bytearray(g.bin)
    order = [W.bare(j["nodes"][i]["name"]) for i in j["skins"][0]["joints"]]
    turn = np.array([order.index(x) for x in b.joints])

    def put(a: np.ndarray, kind: str, component: int, bounds: bool = False) -> int:
        blob.extend(b"\0" * (-len(blob) % 4))
        j["bufferViews"].append({"buffer": 0, "byteOffset": len(blob), "byteLength": a.nbytes})
        blob.extend(np.ascontiguousarray(a).tobytes())
        j["accessors"].append({"bufferView": len(j["bufferViews"]) - 1, "componentType": component, "count": len(a), "type": kind,
                               **({"min": a.min(0).tolist(), "max": a.max(0).tolist()} if bounds else {})})
        return len(j["accessors"]) - 1

    def sewn(m: dict) -> dict:
        return {"POSITION": put(m["p"].astype("<f4"), "VEC3", 5126, True), "NORMAL": put(m["n"].astype("<f4"), "VEC3", 5126), "TEXCOORD_0": put(m["uv"].astype("<f4"), "VEC2", 5126),
                "JOINTS_0": put(turn[m["j"]].astype("<u2"), "VEC4", 5123), "WEIGHTS_0": put(m["w"].astype("<f4"), "VEC4", 5126)}
    near = cKDTree(made["p"])
    kept = {}
    for m in j["meshes"]:
        for q in list(m["primitives"]):
            what, a = j["materials"][q["material"]]["name"], q["attributes"]
            if what not in ("human_cloth", "human_skin"):
                continue
            p, tri = g.read(a["POSITION"]).astype(float), g.read(q["indices"])[:, 0].astype(int).reshape(-1, 3)
            if what == "human_cloth":
                of = pieces(p, tri)
                low = np.array([p[tri[of == k]][:, :, 1].mean() if (of == k).any() else 9 for k in range(of.max() + 1)])
                keep = (low[of] < 0.19) & (shod is None)
            else:
                d, i = near.query(p)
                under_it = (d < 0.075) & (made["edge"][i] > 0.030)
                under_it &= ~((p[:, 1] > b.at["Neck"][1] + 0.01) | (np.abs(p[:, 0]) > np.abs(b.at["LeftHand"][0]) - 0.012))
                keep = ~under_it[tri].all(1)
            kept[what] = [int(keep.sum()), len(keep)]
            if not keep.any():
                m["primitives"].remove(q)
                continue
            used, tri = np.unique(tri[keep].ravel(), return_inverse=True)
            for key, index in list(a.items()):
                rows, old = g.read(index)[used], g.j["accessors"][index]
                if old.get("normalized"):                   # (read as shares of one: written as such)
                    rows = rows.astype("<f4")
                a[key] = put(rows, old["type"], old["componentType"] if not old.get("normalized") else 5126, key == "POSITION")
            q["indices"] = put(tri.ravel().astype("<u4")[:, None], "SCALAR", 5125)
    j["materials"].append({"name": "human_wear", "doubleSided": True, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.85}})
    j["meshes"][0]["primitives"].append({"material": len(j["materials"]) - 1, "indices": put(made["tri"].ravel().astype("<u4")[:, None], "SCALAR", 5125), "attributes": {
        "COLOR_0": put(np.c_[made["flag"], np.ones(len(made["p"]))].astype("<f4"), "VEC4", 5126), **sewn(made)}})
    if shod:
        j["materials"].append({"name": f"hoops_shoe__{wears['shoes'][0]}", "doubleSided": True, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.6}})
        j["meshes"][0]["primitives"].append({"material": len(j["materials"]) - 1, "indices": put(shod["tri"].ravel().astype("<u4")[:, None], "SCALAR", 5125), "attributes": sewn(shod)})
    j["buffers"][0]["byteLength"] = len(blob)
    text = json.dumps(j, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    blob.extend(b"\0" * (-len(blob) % 4))
    (HUMANOIT / f"slim/{name}.glb").write_bytes(struct.pack("<4sIIII", b"glTF", 2, 28 + len(text) + len(blob), len(text), 0x4E4F534A) + text + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob))
    for f in (f for f in (HUMANOIT / "slim").glob(f"{base}.*") if f.name != f"{base}.glb"):
        shutil.copyfile(f, f.with_name(name + f.name[len(base):]))
    return {"clothes": len(made["tri"]), **kept}


if __name__ == "__main__":
    # (hoops.json: what the basketball players wear, kept apart so that nobody in the street is dealt it.)
    book = {o["name"]: o for f in ("wardrobe.json", "hoops.json") for o in json.loads((Path(__file__).parent / f).read_text())["outfits"]}
    for who in sys.argv[1:] or sorted(k for k in book if not k.endswith("_hoops")):
        o = book[who]
        print(who, json.dumps(outfit(who, o.get("base", o["of"] + "_b"), o)))
    _ = (TOPS, BOTTOMS, PLAIN)

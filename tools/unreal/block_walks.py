"""The sidewalks round every block as lines, joined only where a crossing is painted (docs/226).

Who has to cross a street is sent over stripes. So that they can work out the way to the nearest
crossing that has any, this lays down once what there is to walk on: round each block a line along
the middle of its sidewalk, and from block to block the crossings whose stripes are really in
Unreal's map (``server/live/stripes.json.gz``), from sidewalk to sidewalk. A crossing the map knows
of with nothing painted on it (one in six) is not in it.

    python tools/unreal/block_walks.py [--out server/live/block-walks.json.gz] [--picture file.png]

A driveway's or a parking lot's mouth is no street: the sidewalk goes on over it, as at every garage,
and so does the line. ``lanes`` is where those are (a bitmap of R a cell for each 250 m square), for whoever
asks whether ground is a street to be crossed.

``rings``: [{"xz": [x, z, ...], "a": [...], "b": [...], "closed": 0|1}] in whole centimetres; a and b: how far to
the street's side and to the houses' side of the line there is sidewalk to walk on.
``ties``: [{"xz": [...], "from": [ring, point], "to": [ring, point], "over": "white" | "yellow" | ""}]: a crossing, or
(over "") a few steps of sidewalk between two lines of the same block.
"""

from __future__ import annotations

import base64
import gzip
import json
import math
import sys
from pathlib import Path

import cv2
import numpy as np
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "server/live/block-walks.json.gz"
SCHEMA = "kerbside.live_block_walks/1"
R = 0.5                    # the ground's own sampling (server/live/ground.mjs ROAD_M)
LINE_M = 2.0               # the line begins this far in from the kerb, and is put in the sidewalk's middle
EVERY_M = 3.0
KERB_M, WALL_M = 0.85, 0.45   # nobody walks nearer the kerb, or the houses, than this
WIDE_M = 4.5               # a plaza's middle is not its sidewalk
LEAST_RING_M = 24.0
ISLAND_M2 = 900            # ground in the street this small with no house on it is an island: gone over, not along
BARE_M = 2.5               # server/live/stripes.mjs LOOK.bare_m
LANES = {"driveway", "access", "parking_aisle", "alley"}      # the map's service ways: no street to be crossed
REACH_M = 9.0              # from a crossing's end to the line of the sidewalk it comes up on


def bits(text, w, h):
    return np.unpackbits(np.frombuffer(base64.b64decode(text), np.uint8), bitorder="little")[: w * h].reshape(h, w).astype(bool)


class Ground:
    """Roadway, sidewalk, buildings and stripes over the whole built city, in cells of R."""

    def __init__(self, grounds, stripes, rings, squares, ways=()):
        keys = [tuple(int(v) for v in k.split(":")) for k in squares]
        self.x0, self.z0 = min(k[0] for k in keys) * 250.0, min(k[1] for k in keys) * 250.0
        w, h = (int((max(k[i] for k in keys) + 1) * 250 - o) * 2 for i, o in ((0, self.x0), (1, self.z0)))
        self.known, self.road, self.walk = (np.zeros((h, w), bool) for _ in range(3))
        built = np.zeros((h, w), bool)
        for i, j in keys:
            a, b = int((i * 250 - self.x0) / R), int((j * 250 - self.z0) / R)
            built[b : b + 500, a : a + 500] = True
        self.crossings = {}
        for doc in grounds:
            bx, bz = int((doc["box"][0] - self.x0) / R), int((doc["box"][1] - self.z0) / R)
            at = np.s_[max(0, bz) : bz + doc["h"], max(0, bx) : bx + doc["w"]]
            cut = np.s_[max(0, -bz) :, max(0, -bx) :]
            new = ~self.known[at]
            road, walk = bits(doc["road"], doc["w"], doc["h"])[cut], bits(doc["drawn"]["walk"], doc["w"], doc["h"])[cut]
            s = np.s_[: new.shape[0], : new.shape[1]]
            self.road[at] |= road[s] & new
            self.walk[at] |= walk[s]
            self.known[at] = True
            for c in doc["drawn"]["crossings"]:
                self.crossings[(c["x"], c["z"])] = c
        self.known &= built
        self.built = built
        self.paint = np.zeros((h, w), np.uint8)
        n = stripes["n"]
        for key, layers in stripes["squares"].items():
            i, j = (int(v) for v in key.split(":"))
            a, b = int((i * 250 - self.x0) / R), int((j * 250 - self.z0) / R)
            for color, text in layers.items():
                half = bits(text, n, n).reshape(n // 2, 2, n // 2, 2).any((1, 3))
                self.paint[b : b + n // 2, a : a + n // 2][half] = 2 if stripes["colors"]["stripes"][color] == "yellow" else 1
        self.house = np.zeros((h, w), np.uint8)
        for ring in rings:
            cv2.fillPoly(self.house, [np.round((np.asarray(ring, float) - [self.x0, self.z0]) / R - 0.5).astype(np.int32)], 1)
        self.house = self.house.astype(bool)
        self.lane = self.lanes(ways, {str(q["id"]): q for doc in grounds for q in doc["drawn"]["streets"]})
        self.street = self.road & ~self.lane
        self.off = self.known & ~self.street
        self.block, self.blocks = ndimage.label(self.off)
        self.to_road = ndimage.distance_transform_edt(~(self.street & self.known)) * R
        r = int(math.ceil(0.9 / R))
        disk = np.hypot(*np.mgrid[-r : r + 1, -r : r + 1]) * R <= 0.95
        self.near_paint = ndimage.binary_dilation(self.paint > 0, disk)

    def lanes(self, ways, drawn):
        """The roadway that is a driveway's, a lot's or a service alley's: nearer to one of those than to a street."""
        masks = [np.zeros(self.road.shape, np.uint8) for _ in range(2)]
        for way in ways:
            halves = (drawn.get(str(way["id"])) or {}).get("halves")
            half = float(np.median(halves)) if halves else way["road_m"] / 2
            pts = np.round((np.asarray(way["xz"], float) - [self.x0, self.z0]) / R - 0.5).astype(np.int32)
            cv2.polylines(masks[way["service"] in LANES], [pts], False, 1, max(1, round(2 * half / R) - 1))
        if not masks[1].any():
            return np.zeros(self.road.shape, bool)
        street, lane = (ndimage.distance_transform_edt(m == 0) if m.any() else np.full(self.road.shape, 1e9) for m in masks)
        return self.road & (lane < street)

    def cell(self, x, z):
        i, j = int(math.floor((x - self.x0) / R)), int(math.floor((z - self.z0) / R))
        return (j, i) if 0 <= j < self.road.shape[0] and 0 <= i < self.road.shape[1] else None

    def at(self, grid, x, z, otherwise=0):
        c = self.cell(x, z)
        return otherwise if c is None else grid[c]

    def bare(self, a, b):
        """The longest piece of roadway without stripes between two points (m)."""
        n = max(1, math.ceil(math.dist(a, b) / 0.25))
        worst = run = 0.0
        for k in range(n + 1):
            x, z = a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n
            run = run + math.dist(a, b) / n if self.at(self.street, x, z) and not self.at(self.near_paint, x, z) else 0.0
            worst = max(worst, run)
        return worst

    def walled(self, a, b):
        n = max(1, math.ceil(math.dist(a, b) / 0.5))
        return any(self.at(self.house, a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n + 1))


def smooth(p, closed, n):
    """A line's points each put in the middle of the ``n`` either side of it."""
    k = np.ones(2 * n + 1) / (2 * n + 1)
    if closed:
        q = np.concatenate([p[-n:], p, p[:n]])
        return np.stack([np.convolve(q[:, i], k, "valid") for i in range(p.shape[1])], 1)
    q = np.concatenate([np.repeat(p[:1], n, 0), p, np.repeat(p[-1:], n, 0)])
    return np.stack([np.convolve(q[:, i], k, "valid") for i in range(p.shape[1])], 1)


def evenly(p, closed, every):
    q = np.concatenate([p, p[:1]]) if closed else p
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(q, axis=0).T))])
    n = max(3, round(s[-1] / every))
    t = np.linspace(0, s[-1], n, endpoint=False) if closed else np.linspace(0, s[-1], n + 1)
    return np.stack([np.interp(t, s, q[:, 0]), np.interp(t, s, q[:, 1])], 1), s[-1]


def lines(g):
    """The sidewalks' lines: (points, toward the street, toward the houses, closed, block)."""
    size = np.bincount(g.block.ravel(), minlength=g.blocks + 1) * R * R
    housed = np.bincount(g.block.ravel(), g.house.ravel(), minlength=g.blocks + 1) > 0
    edge = np.zeros(g.blocks + 1, bool)      # (what the built city's edge cuts through may be a whole block)
    edge[np.unique(g.block[g.off & ndimage.binary_dilation(~g.known)])] = True
    inside = (g.off & (g.to_road >= LINE_M) & ((size > ISLAND_M2) | housed | edge)[g.block]).astype(np.uint8)
    found, _ = cv2.findContours(inside, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    gz, gx = np.gradient(ndimage.gaussian_filter(np.minimum(g.to_road, 12.0), 2.0))
    for c in found:
        q = c[:, 0, :]
        # Only what runs along a roadway: not the built city's own edge.
        beside = g.to_road[q[:, 1], q[:, 0]] < LINE_M + 1.0
        edge = ndimage.minimum_filter1d(beside.astype(np.uint8), 3, mode="wrap") > 0
        pieces = [(np.arange(len(q)), True)] if edge.all() else []
        if not edge.all() and edge.any():
            start = int(np.flatnonzero(~edge)[0])
            order = np.roll(np.arange(len(q)), -start)
            cut = np.flatnonzero(np.diff(np.concatenate([[0], edge[order].astype(int), [0]])))
            pieces = [(order[a:b], False) for a, b in zip(cut[::2], cut[1::2], strict=True)]
        for take, closed in pieces:
            p = q[take].astype(float) * R + [g.x0 + R / 2, g.z0 + R / 2]
            if len(p) < 8:
                continue
            p, length = evenly(smooth(p, closed, 3), closed, EVERY_M)
            if length < LEAST_RING_M:
                continue
            yield placed(g, p, closed, gx, gz)


def placed(g, p, closed, gx, gz):
    """A line moved into the middle of its sidewalk, and the room either side of it."""
    i = np.clip(((p[:, 0] - g.x0) / R).astype(int), 0, gx.shape[1] - 1)
    j = np.clip(((p[:, 1] - g.z0) / R).astype(int), 0, gx.shape[0] - 1)
    n = np.stack([gx[j, i], gz[j, i]], 1)
    n /= np.maximum(np.hypot(*n.T), 1e-6)[:, None]
    out = np.zeros((len(p), 3))
    for k, (at, u) in enumerate(zip(p, n, strict=True)):
        steps = np.arange(-LINE_M - 1.5, 7.01, 0.25)
        spots = [(at[0] + u[0] * s, at[1] + u[1] * s) for s in steps]
        road = np.array([bool(g.at(g.street, *q)) for q in spots])
        kerb = steps[np.flatnonzero(road & (steps < 0.5))[-1]] + 0.25 if (road & (steps < 0.5)).any() else -LINE_M
        after = steps[road & (steps > 0.5)]      # (and never past the next street)
        clear = np.array([(not len(after) or steps[m] < after[0]) and not road[m] and not g.at(g.house, *q) and steps[m] >= kerb for m, q in enumerate(spots)])
        laid = clear & np.array([bool(g.at(g.walk, *q)) for q in spots])
        for free in (laid, clear):
            runs = np.flatnonzero(np.diff(np.concatenate([[0], free.astype(int), [0]])))
            runs = [(steps[a], steps[b - 1]) for a, b in zip(runs[::2], runs[1::2], strict=True) if steps[b - 1] - steps[a] >= 0.75]
            if runs:
                break
        if not runs:
            out[k] = (kerb + 0.4, 0.0, 0.0)
            continue
        a, b = runs[0]
        b = min(b, a + WIDE_M)
        lo, hi = max(a + 0.25, kerb + KERB_M), b - WALL_M
        mid = (a + b) / 2 if hi <= lo else (lo + hi) / 2
        out[k] = (mid, max(0.0, mid - lo), max(0.0, hi - mid))
    size = 5 if closed or len(p) > 6 else 3
    out[:, 0] = ndimage.median_filter(out[:, 0], size, mode="wrap" if closed else "nearest")
    for c in (1, 2):
        out[:, c] = ndimage.minimum_filter1d(out[:, c], 3, mode="wrap" if closed else "nearest")
    line = p + n * smooth(out[:, :1], closed, 1)
    return line, out[:, 1], out[:, 2], closed, n


def thinned(p, room, closed, off=0.12):
    """The points that matter: none left out that the line between its neighbours misses by ``off``."""
    keep, k, n = [0], 0, len(p)
    while k < n - 1:
        far = k + 1
        for m in range(k + 2, min(n, k + 12)):
            a, b = p[k], p[m]
            L = np.hypot(*(b - a)) or 1e-6
            between = p[k + 1 : m]
            miss = np.abs((between[:, 0] - a[0]) * (b - a)[1] - (between[:, 1] - a[1]) * (b - a)[0]) / L
            if miss.max() > off or np.abs(room[k + 1 : m] - room[k]).max() > 0.5:
                break
            far = m
        keep.append(far)
        k = far
    return keep


def spots_of(g):
    """Every crossing that may be painted: (middle, way over, length, width)."""
    for c in g.crossings.values():
        yield (c["x"], c["z"]), (c["ux"], c["uz"]), c["length"], c["width"]
    # Paint no crossing of the page's accounts for: by its own shape.
    left = (g.paint > 0).astype(np.uint8)
    for c in g.crossings.values():
        u, v = np.array([c["ux"], c["uz"]]), np.array([-c["uz"], c["ux"]])
        a, b = u * (c["length"] / 2 + 1.5), v * (c["width"] / 2 + 0.8)
        quad = np.array([a + b, a - b, -a - b, b - a]) + [c["x"] - g.x0, c["z"] - g.z0]
        cv2.fillPoly(left, [np.round(quad / R).astype(np.int32)], 0)
    lab, n = ndimage.label(ndimage.binary_opening(left, iterations=2))
    for k in range(1, n + 1):
        j, i = np.nonzero(lab == k)
        if len(i) * R * R < 12:
            continue
        (cx, cz), (w, h), turn = cv2.minAreaRect(np.stack([i, j], 1).astype(np.float32))
        a = math.radians(turn if w >= h else turn + 90)
        yield (cx * R + g.x0 + R / 2, cz * R + g.z0 + R / 2), (math.cos(a), math.sin(a)), max(w, h) * R, min(w, h) * R


def ends_of(g, mid, u, length, width):
    """A painted crossing from sidewalk to sidewalk, or None: the way over it that has stripes under all of it."""
    best = None
    for side in (0.0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8):
        if abs(side) > width / 2 + 0.3:
            continue
        m = (mid[0] - u[1] * side, mid[1] + u[0] * side)
        ends = []
        for way in (1, -1):
            s, last = 0.0, None
            while s < length / 2 + 9:
                x, z = m[0] + u[0] * way * s, m[1] + u[1] * way * s
                if g.at(g.off, x, z):
                    last = s if last is None else last
                    if s - last >= 1.0 and (s >= length / 2 - 2.0 or g.at(g.to_road, x, z) > 3.0):
                        ends.append((x, z))
                        break
                else:
                    last = None
                s += 0.25
        if len(ends) < 2:
            continue
        bare = g.bare(*ends)
        if bare <= BARE_M and (best is None or bare < best[0] - 0.2):
            best = (bare, ends)
    return best and best[1]


def network(g):
    rings = [r for r in lines(g)]
    at = np.concatenate([r[0] for r in rings])
    of = np.concatenate([np.full(len(r[0]), k) for k, r in enumerate(rings)])
    which = np.concatenate([np.arange(len(r[0])) for r in rings])

    def line_near(p, reach=REACH_M, skip=()):
        d = np.hypot(*(at - p).T)
        for k in np.argsort(d)[:40]:
            if d[k] > reach:
                break
            if of[k] not in skip and g.bare(p, at[k]) <= 0.6 and not g.walled(p, at[k]):
                return int(of[k]), int(which[k])
        return None

    ties, refused, loose = [], [], []
    for mid, u, length, width in spots_of(g):
        if not g.at(g.known, *mid):
            continue
        ends = ends_of(g, mid, u, length, width)
        if not ends:
            refused.append(mid)
            continue
        color = {0: "", 1: "white", 2: "yellow"}[max((int(g.at(g.paint, mid[0] + u[0] * s, mid[1] + u[1] * s)) for s in np.arange(-length / 2, length / 2, 0.5)), default=0)] or "white"
        on = [line_near(e) for e in ends]
        if on[0] and on[0] == on[1]:
            # (Both ends by one point of a line: the further one lies across the alley from it, on a corner with no line of its own.)
            p = at[(of == on[0][0]) & (which == on[0][1])][0]
            on[int(math.dist(ends[1], p) > math.dist(ends[0], p))] = None
        ties.append({"ends": ends, "on": on, "over": color})
    # A crossing that ends on an island too small for a line of its own goes on from there over the next one.
    hubs = {}
    for t, tie in enumerate(ties):
        for e in (0, 1):
            if tie["on"][e] is None:
                hubs.setdefault(int(g.at(g.block, *tie["ends"][e])), []).append((t, e))
    joined = []
    for block, here in hubs.items():
        for m, (t, e) in enumerate(here):
            for t2, e2 in here[m + 1 :]:
                a, b = ties[t]["ends"][e], ties[t2]["ends"][e2]
                if block and t != t2 and math.dist(a, b) < 40 and g.bare(a, b) <= BARE_M and not g.walled(a, b):
                    joined.append(((t, e), (t2, e2)))
            if len(here) == 1:
                loose.append(ties[t]["ends"][e])
    # Two lines of one block (round its outside, along a lane let into it): joined where they come near.
    steps = []
    for k, r in enumerate(rings):
        for other in range(k + 1, len(rings)):
            p, q = r[0], rings[other][0]
            if (p.min(0) > q.max(0) + 12).any() or (q.min(0) > p.max(0) + 12).any():
                continue
            d = np.hypot(p[:, None, 0] - q[None, :, 0], p[:, None, 1] - q[None, :, 1])
            taken = []
            for f in np.argsort(d, axis=None)[:200]:
                i, j = (int(v) for v in np.unravel_index(f, d.shape))
                if d[i, j] > 12:
                    break
                if any(math.dist(p[i], t) < 30 for t in taken) or g.bare(p[i], q[j]) > 0.6 or g.walled(p[i], q[j]):
                    continue
                taken.append(p[i])
                steps.append(((k, i), (other, j)))
    return rings, ties, joined, steps, refused, loose


def packed(rings, ties, joined, steps, g=None):
    cm = lambda v: int(round(float(v) * 100))      # noqa: E731
    out, place = [], []
    need = {k: set() for k in range(len(rings))}
    for t in ties:
        for on in t["on"]:
            if on:
                need[on[0]].add(on[1])
    for s in steps:
        for k, i in s:
            need[k].add(i)
    for k, (p, a, b, closed, n) in enumerate(rings):
        # (Which hand the street is on: the room is told left and right of the line's own way.)
        way = np.roll(p, -1, 0) - p
        if not closed:
            way[-1] = way[-2]
        left = (way[:, 0] * n[:, 1] - way[:, 1] * n[:, 0]) > 0
        keep = sorted(set(thinned(p, a + b, closed)) | need[k])
        place.append({i: m for m, i in enumerate(keep)})
        out.append({"xz": [cm(v) for i in keep for v in p[i]], "a": [cm(a[i]) for i in keep], "b": [cm(b[i]) for i in keep], "in": 1 if left.mean() > 0.5 else -1, "closed": int(closed)})
    spot = lambda on: [on[0], place[on[0]][on[1]]] if on else None      # noqa: E731
    return {
        "schema": SCHEMA,
        "about": "The line along each block's sidewalk and the painted crossings between them (tools/unreal/block_walks.py), read by server/live/block-walks.mjs.",
        "r": R,
        "lanes": {} if g is None else squares_of(g, g.lane),
        "rings": out,
        "ties": [{"xz": [cm(v) for e in t["ends"] for v in e], "from": spot(t["on"][0]), "to": spot(t["on"][1]), "over": t["over"]} for t in ties],
        "islands": [[list(a), list(b)] for a, b in joined],
        "steps": [[spot(a), spot(b)] for a, b in steps],
    }


def squares_of(g, mask):
    """A bitmap of every 250 m square that has any of ``mask`` in it."""
    out, n = {}, int(250 / R)
    for b in range(0, mask.shape[0], n):
        for a in range(0, mask.shape[1], n):
            if mask[b : b + n, a : a + n].any():
                key = f"{round((g.x0 + a * R) / 250)}:{round((g.z0 + b * R) / 250)}"
                out[key] = base64.b64encode(np.packbits(mask[b : b + n, a : a + n], bitorder="little").tobytes()).decode()
    return out


def mapped():
    """The map's buildings and streets in the page's metres."""
    area = json.loads((ROOT / "docs/city/area-ways.json").read_text())["ways"]
    q = json.loads((ROOT / "server/city/canon/marina.json").read_text())["projection"]
    houses, ways = [], []
    for way in area.values() if isinstance(area, dict) else area:
        points = way.get("points") or []
        xz = [(q["x0"] + (lon - q["lon0"]) * q["xl"] + (lat - q["lat0"]) * q["xt"], q["z0"] + (lon - q["lon0"]) * q["zl"] + (lat - q["lat0"]) * q["zt"]) for lon, lat in points]
        if way.get("kind") == "building" and len(xz) > 2:
            houses.append(xz)
        elif way.get("kind") == "street" and len(xz) > 1 and way.get("tunnel_kind") != "underground":
            ways.append({"id": way["osm_id"], "xz": xz, "road_m": way.get("road_m") or 9.0, "service": way.get("service")})
    return houses, ways


def read():
    grounds = [json.loads(gzip.decompress(p.read_bytes())) for p in sorted((ROOT / "server/live/ground").glob("*.json.gz"))]
    stripes = json.loads(gzip.decompress((ROOT / "server/live/stripes.json.gz").read_bytes()))
    houses, ways = mapped()
    return Ground(grounds, stripes, houses, json.loads((ROOT / "tools/unreal/city-tiles.json").read_text()), ways)


def picture(g, doc, path):
    im = np.full((*g.road.shape, 3), 60, np.uint8)
    im[g.off] = (105, 120, 105)
    im[g.walk & g.off] = (165, 165, 165)
    im[g.house] = (80, 70, 60)
    im[g.lane] = (90, 60, 110)
    im[g.paint == 1] = (255, 255, 255)
    im[g.paint == 2] = (40, 210, 255)
    px = lambda xz: np.round((np.array(xz, float).reshape(-1, 2) / 100 - [g.x0, g.z0]) / R * 1).astype(np.int32)      # noqa: E731
    for r in doc["rings"]:
        cv2.polylines(im, [px(r["xz"])], bool(r["closed"]), (200, 120, 0), 1)
    for t in doc["ties"]:
        cv2.polylines(im, [px(t["xz"])], False, (0, 200, 0) if t["from"] and t["to"] else (0, 0, 255), 2)
        for e, on in ((0, t["from"]), (1, t["to"])):
            if on:
                a = np.array(doc["rings"][on[0]]["xz"][2 * on[1] : 2 * on[1] + 2])
                cv2.polylines(im, [px([*t["xz"][2 * e : 2 * e + 2], *a])], False, (0, 160, 90), 1)
    for a, b in doc["steps"]:
        cv2.polylines(im, [px([*doc["rings"][a[0]]["xz"][2 * a[1] : 2 * a[1] + 2], *doc["rings"][b[0]]["xz"][2 * b[1] : 2 * b[1] + 2]])], False, (200, 0, 200), 1)
    cv2.imwrite(str(path), im)


def main(argv):
    out = Path(argv[argv.index("--out") + 1]) if "--out" in argv else OUT
    g = read()
    rings, ties, joined, steps, refused, loose = network(g)
    doc = packed(rings, ties, joined, steps, g)
    out.write_bytes(gzip.compress(json.dumps(doc, separators=(",", ":")).encode(), 9, mtime=0))
    print(f"{len(rings)} sidewalk lines; {len(ties)} crossings with stripes from sidewalk to sidewalk ({sum(t['over'] == 'yellow' for t in ties)} yellow), {len(refused)} without; "
          f"{len(joined)} over islands, {len(steps)} steps between lines, {len(loose)} ending nowhere; {out.stat().st_size / 1e3:.0f} kB")
    if "--picture" in argv:
        picture(g, doc, argv[argv.index("--picture") + 1])


if __name__ == "__main__":
    main(sys.argv[1:])

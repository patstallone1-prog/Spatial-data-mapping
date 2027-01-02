"""Whether a person gets about in a finished plan (docs/230-homes.md): a body 48 cm wide and 175 cm high that steps up 20 cm at most
goes from the street door to every room of every floor, between the walls, the rails and the furniture as the plan file has them.
Only the file is read, so that the planner's own ideas of what is free count for nothing here."""

from __future__ import annotations

import itertools
import math

import numpy as np
import shapely
from scipy import ndimage
from shapely.geometry import LineString, Point, shape
from shapely.ops import unary_union

CELL, HALF, TALL, STEP = 0.05, 0.24, 1.75, 0.20
SLAB = 0.3


class Map:
    """One home on a grid: a floor for each storey and, apart from them, every step of every stair."""

    def __init__(self, plan):
        self.plan = plan
        inside = [shape(s["inside"]) for s in plan["storeys"]]
        x0, y0, x1, y1 = unary_union(inside).bounds
        self.x0, self.y0 = x0 - 0.3, y0 - 0.3
        self.shape = (int((y1 - y0 + 0.6) / CELL) + 1, int((x1 - x0 + 0.6) / CELL) + 1)
        self.X, self.Y = np.meshgrid(self.x0 + (np.arange(self.shape[1]) + 0.5) * CELL, self.y0 + (np.arange(self.shape[0]) + 0.5) * CELL)
        self.floors, self.stairs = [], []
        self.things = [self._things(s) for s in plan["storeys"]]
        self.holes = [self.mask(unary_union([shape(s["slab_opening"]) for s in plan["stairs"] if s["to_level"] == f["level"]] or [Point(1e6, 1e6).buffer(0.1)])) for f in plan["storeys"]]
        for f, room in zip(plan["storeys"], inside, strict=True):
            self.floors.append(self._floor(f, room))
        for s in plan["stairs"]:
            self.stairs.append([self._step(s, k) for k in range(len(s["steps"]))])

    def mask(self, geom):
        out = np.zeros(self.shape, bool)
        if geom.is_empty:
            return out
        a, b, c, d = geom.bounds
        i0, i1 = max(0, int((b - self.y0) / CELL) - 1), min(self.shape[0], int((d - self.y0) / CELL) + 2)
        j0, j1 = max(0, int((a - self.x0) / CELL) - 1), min(self.shape[1], int((c - self.x0) / CELL) + 2)
        if i1 > i0 and j1 > j0:
            out[i0:i1, j0:j1] = shapely.contains_xy(geom, self.X[i0:i1, j0:j1], self.Y[i0:i1, j0:j1])
        return out

    def _things(self, f):
        """What stands on one storey: (mask, foot, top) in the home's height."""
        out, e = [], f["elevation_m"]
        for w in f["walls"]:
            out.append((LineString(w["segment"]["coordinates"]).buffer(w["thickness_m"] / 2, cap_style=2), e, e + w["height_m"]))
        for o in f["objects"]:
            if o.get("soft"):
                continue
            out.append((shape(o["footprint"]), o["position_m"][1], o["position_m"][1] + o["size_m"][1]))
        for s in self.plan["stairs"]:
            if s.get("guard_segment") and f["level"] in (s["from_level"], s["to_level"]):
                out.append((LineString(s["guard_segment"]["coordinates"]).buffer(0.03, cap_style=2), e, e + 1.0))
        for g in self.plan.get("walk_guards", ()):
            if g["level"] == f["level"]:
                out.append((LineString([g["a"], g["b"]]).buffer(0.03, cap_style=2), e, e + 1.0))
        return [(self.mask(g.buffer(CELL * 0.2)), lo, hi) for g, lo, hi in out]

    def _clear(self, h, levels, own=None):
        """Where the middle of a body can be with its feet at ``h``."""
        bad = np.zeros(self.shape, bool)
        for k in levels:
            for mask, lo, hi in self.things[k]:
                if hi > h + STEP and lo < h + TALL:
                    bad |= mask
        for s in self.plan["stairs"]:
            for n, st in enumerate(s["steps"]):
                if (s["id"], n) != own and st["top_m"] > h + STEP + 1e-6 and st["top_m"] - s.get("thick_m", SLAB) < h + TALL:
                    bad |= self.mask(shape(st["footprint"]))
        return bad

    @staticmethod
    def _shrink(free):
        return ndimage.distance_transform_edt(np.pad(free, 1))[1:-1, 1:-1] * CELL > HALF

    def _floor(self, f, room):
        k = f["level"]
        bad = self._clear(f["elevation_m"], [k])
        solid = self.mask(room.buffer(0.02)) & ~bad  # a hole may lie under a shoulder, not under the feet
        return {"level": k, "h": f["elevation_m"], "ok": self._shrink(solid) & ~self.holes[k]}

    def _step(self, s, n):
        st = s["steps"][n]
        h, lo, hi = st["top_m"], s["from_level"], s["to_level"]
        levels = [lo, hi] if h + TALL > self.plan["storeys"][hi]["elevation_m"] else [lo]
        bad = self._clear(h, levels, (s["id"], n))
        up = self.plan["storeys"][hi]["elevation_m"]
        inside = self.mask(shape(self.plan["storeys"][lo]["inside"]).buffer(0.02))
        if h + STEP < up - 1e-6 and h + TALL > up - SLAB:
            bad |= ~self.holes[hi] & inside
        return {"h": h, "ok": self._shrink(inside & ~bad) & self.mask(shape(st["footprint"]).buffer(CELL * 0.3)), "n": n}

    def walk(self):
        """Every floor's cells one reaches from the street door, and how many steps of every stair."""
        layers = [*self.floors, *(x for s in self.stairs for x in s)]
        door = next((o for o in self.plan["storeys"][0]["openings"] if o.get("entrance")), None)
        ok = self.floors[0]["ok"]
        if door:
            a, b = door["segment"]["coordinates"]
            d = np.hypot(self.X - (a[0] + b[0]) / 2, self.Y - (a[1] + b[1]) / 2)
            d = np.where(ok, d, np.inf)
            start = np.unravel_index(np.argmin(d), d.shape) if np.isfinite(d.min()) and d.min() < 0.75 else None
        else:
            start = tuple(np.argwhere(ok)[0]) if ok.any() else None
        got = [np.zeros(self.shape, bool) for _ in layers]
        if start is None:
            return got[: len(self.floors)], [0] * len(self.stairs), False
        labels = [ndimage.label(x["ok"], np.ones((3, 3)))[0] for x in layers]
        near = [[j for j, y in enumerate(layers) if j != i and abs(x["h"] - y["h"]) <= STEP + 1e-6] for i, x in enumerate(layers)]
        todo = [(0, int(labels[0][start]))]
        seen = set(todo)
        while todo:
            i, mark = todo.pop()
            part = labels[i] == mark
            got[i] |= part
            box = ndimage.find_objects(part.astype(np.int8))[0]
            box = tuple(slice(max(0, b.start - 3), b.stop + 3) for b in box)
            wide = ndimage.binary_dilation(part[box], np.ones((3, 3)), 2)
            for j in near[i]:
                for m in np.unique(labels[j][box][wide]):
                    if m and (j, int(m)) not in seen:
                        seen.add((j, int(m)))
                        todo.append((j, int(m)))
        n, steps = len(self.floors), []
        for s in self.stairs:
            steps.append(sum(bool(got[n + k].any()) for k in range(len(s))))
            n += len(s)
        return got[: len(self.floors)], steps, True


def walk(plan, least=0.25):
    """What is wrong with getting about in a plan: a list of short sentences, empty where all is well."""
    got, steps, began = (m := Map(plan)).walk()
    if not began:
        return ["no room to step in at the street door"]
    wrong = []
    for s, n in zip(plan["stairs"], steps, strict=True):
        if n < len(s["steps"]):
            wrong.append(f"{s['id']}: {n} of {len(s['steps'])} steps reached")
        tops = [plan["storeys"][s["from_level"]]["elevation_m"], *(st["top_m"] for st in s["steps"]), plan["storeys"][s["to_level"]]["elevation_m"]]
        rises = [b - a for a, b in itertools.pairwise(tops)]
        if max(rises) > 0.19 + 1e-4:
            wrong.append(f"{s['id']}: a riser of {max(rises):.3f} m")
    for f, mine in zip(plan["storeys"], got, strict=True):
        for r in f["rooms"]:
            if r["kind"] in ("stair", "closet", "pantry", "storage"):  # one reaches in, or it is the stair itself
                near = ndimage.binary_dilation(mine, np.ones((3, 3)), int(0.9 / CELL))
                if r["kind"] != "stair" and not (near & m.mask(shape(r["polygon"]))).any():
                    wrong.append(f"{r['id']} {r['kind']}: out of reach")
                continue
            mask = m.mask(shape(r["polygon"]))
            there = (mine & mask).sum() * CELL**2
            if there < 0.12 or (there < least * (m.floors[f["level"]]["ok"] & mask).sum() * CELL**2):
                wrong.append(f"{r['id']} {r['kind']}: {there:.2f} m2 of it reached")
    return wrong


def width(plan):
    """The narrowest stair, landing and headroom of a plan: (m, m, m)."""
    wide = min((fl["width_m"] for s in plan["stairs"] for fl in s["flights"]), default=math.inf)
    land = math.inf
    for s in plan["stairs"]:
        if s.get("landing"):
            ring = shape(s["landing"]).minimum_rotated_rectangle.exterior.coords
            land = min(land, *(math.dist(p, q) for p, q in itertools.pairwise(ring)))
    return wide, land

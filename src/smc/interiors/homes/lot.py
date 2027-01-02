"""One storey's floor to plan on: its inner outline turned square, its windows, and what lies each side of a hall."""

from __future__ import annotations

import itertools
import math

import shapely
from shapely.affinity import affine_transform
from shapely.errors import GEOSException
from shapely.geometry import MultiPolygon, Polygon

INSET = 0.145  # from the house's outline to the inner face of its outer wall
G = 0.25  # the plan's grid along the hall


class Frame:
    """The house's own directions: u along the hall, v across it."""

    def __init__(self, ring, turn=0):
        bins: dict[int, list[float]] = {}
        for (x0, y0), (x1, y1) in itertools.pairwise(ring):
            length = math.hypot(x1 - x0, y1 - y0)
            a = math.degrees(math.atan2(y1 - y0, x1 - x0)) % 90
            got = bins.setdefault(round(a / 3) % 30, [0.0, 0.0])
            off = (a - (round(a / 3) % 30) * 3 + 45) % 90 - 45
            got[0] += length
            got[1] += length * off
        k, (weight, off) = max(bins.items(), key=lambda t: t[1][0])
        self.angle = math.radians(k * 3 + off / weight + 90 * turn)
        self.c, self.s = math.cos(self.angle), math.sin(self.angle)

    def local(self, p):
        return (p[0] * self.c + p[1] * self.s, -p[0] * self.s + p[1] * self.c)

    def world(self, p):
        return (p[0] * self.c - p[1] * self.s, p[0] * self.s + p[1] * self.c)

    def local_poly(self, poly):
        return affine_transform(poly, [self.c, self.s, -self.s, self.c, 0, 0])

    def world_poly(self, poly):
        return affine_transform(poly, [self.c, -self.s, self.s, self.c, 0, 0])


def biggest(shape):
    """The largest whole polygon of a shape (None when it has none)."""
    parts = [g for g in getattr(shape, "geoms", [shape]) if isinstance(g, Polygon) and g.area > 1e-6]
    return max(parts, key=lambda g: g.area) if parts else None


def less(a, b):
    """``a`` without ``b``, also where their edges all but lie on one another."""
    try:
        return a.difference(b)
    except GEOSException:
        return shapely.difference(a.buffer(0), b.buffer(0), grid_size=1e-4)


def both(a, b):
    """What two shapes have in common, by the same care."""
    try:
        return a.intersection(b)
    except GEOSException:
        return shapely.intersection(a if a.is_valid else a.buffer(0), b if b.is_valid else b.buffer(0), grid_size=1e-4)


def pieces(shape):
    return [g for g in getattr(shape, "geoms", [shape]) if isinstance(g, Polygon) and g.area > 1e-6]


def tidy(poly, by=0.02):
    """Slits closed and hairs taken off, corners kept."""
    out = poly.buffer(by, join_style=2).buffer(-2 * by, join_style=2).buffer(by, join_style=2)
    out = biggest(out) if isinstance(out, MultiPolygon) else out
    if not out or out.is_empty:
        return poly
    out = Polygon(out.exterior.coords).simplify(0.01)
    return out if out.is_valid else biggest(out.buffer(0)) or poly


def inside_of(footprint):
    """The floor within the outer walls."""
    return tidy(biggest(footprint.buffer(-INSET, join_style=2, mitre_limit=3)), 0.01)


class Lot:
    """A storey's region in the frame. ``windows``: dicts of a, b (ends on the inner wall), normal (out)."""

    def __init__(self, region, windows):
        self.region = region
        self.ring = list(region.exterior.coords)
        self.u0, self.v0, self.u1, self.v1 = region.bounds
        self.n = max(1, round((self.u1 - self.u0) / G))
        self.step = (self.u1 - self.u0) / self.n
        self.windows = windows
        self.spans = [self.cut(self.u0 + (i + 0.5) * self.step) for i in range(self.n)]

    def cut(self, u):
        vs = []
        for (a, b), (c, d) in zip(self.ring, self.ring[1:], strict=False):
            if (a <= u) != (c <= u):
                vs.append(b + (d - b) * (u - a) / (c - a))
        vs.sort()
        return list(zip(vs[::2], vs[1::2], strict=False))

    def at(self, i):
        return self.u0 + i * self.step

    def index(self, u):
        return max(0, min(self.n, round((u - self.u0) / self.step)))

    def span(self, i, v):
        """The stretch of floor across the house at column i that holds v."""
        for lo, hi in self.spans[i]:
            if lo - 0.03 <= v <= hi + 0.03:
                return lo, hi
        return None

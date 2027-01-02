"""A room as one furnishes it: its bare walls, what must stay clear, what stands already, and whether one can still walk."""

from __future__ import annotations

import hashlib
import itertools
import json
import math
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import shapely
from scipy import ndimage
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

from .lot import biggest, tidy

PIECES = json.loads((Path(__file__).parent / "pieces.json").read_text())
BY_ROLE: dict[str, list[str]] = {}
for _k, _p in PIECES.items():
    BY_ROLE.setdefault(_p["role"], []).append(_k)
BODY = 0.40  # half of a free way: 80 cm
GRID = 0.1


def number(words: str) -> float:
    """A number from 0 to 1, always the same for the same words."""
    return int.from_bytes(hashlib.sha256(words.encode()).digest()[:6], "big") / 2**48


def rgb(h):
    return [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]


def apart(a, b):
    """How unlike two colors are: lightness first, then hue."""
    p, q = rgb(a), rgb(b)
    la, lb = sum(p) / 3, sum(q) / 3
    return abs(la - lb) * 1.2 + sum(abs((x - la) - (y - lb)) for x, y in zip(p, q, strict=True)) * 0.9


@dataclass
class Item:
    key: str | None
    role: str
    at: tuple
    rot: float
    elev: float = 0.0
    on: object = None  # the item it stands on; "wall" or "ceiling"
    size: tuple = ()
    soft: bool = False  # walked over: a rug
    need: bool = False
    poly: object = None
    tags: dict = field(default_factory=dict)

    def __post_init__(self):
        if not self.size:
            self.size = tuple(PIECES[self.key]["size"])
        if self.poly is None:
            self.poly = self.rect()

    def world(self, lx, lz):
        r = math.radians(self.rot)
        c, s = math.cos(r), math.sin(r)
        return (self.at[0] + lx * c - lz * s, self.at[1] + lx * s + lz * c)

    def rect(self, pad=0.0, front=0.0):
        w, d = self.size[0] / 2 + pad, self.size[2] / 2 + pad
        return Polygon([self.world(-w, -d), self.world(w, -d), self.world(w, d + front), self.world(-w, d + front)])

    @property
    def top(self):
        """The height things are set down at, and how wide and deep that is."""
        t = PIECES[self.key].get("top") if self.key else None
        return t or (self.size[1], self.size[0], self.size[2])


def facing(n):
    """The turn that makes a piece's front look along ``n``."""
    return math.degrees(math.atan2(-n[0], n[1]))


@dataclass
class Wall:
    a: tuple
    b: tuple
    n: tuple  # into the room
    blocks: list = field(default_factory=list)  # (from, to, lowest height that is not free)

    @property
    def length(self):
        return math.dist(self.a, self.b)

    @property
    def u(self):
        return ((self.b[0] - self.a[0]) / self.length, (self.b[1] - self.a[1]) / self.length)

    def at(self, t, off=0.0):
        u = self.u
        return (self.a[0] + u[0] * t + self.n[0] * off, self.a[1] + u[1] * t + self.n[1] * off)

    def free(self, high, pad=0.0, low=0.0):
        """The stretches where something ``high`` tall can stand against the wall (or hang from ``low`` up)."""
        cuts = sorted((max(0, p - pad), min(self.length, q + pad)) for p, q, sill, head in self.blocks if high > sill and low < head)
        out, t = [], 0.0
        for p, q in cuts:
            if p > t + 0.05:
                out.append((t, p))
            t = max(t, q)
        if self.length > t + 0.05:
            out.append((t, self.length))
        return out


MOST = 0.6  # of a room's free floor is to be got to


class Space:
    """One room, ``poly`` to the middle of its inner walls and the face of the outer ones."""

    def __init__(self, room, storey, house_id, look, vault=None):
        self.body = BODY if room["poly"].area > 9 else 0.34 if room["poly"].area > 5 else 0.29  # a bath or a closet is tighter
        if room["kind"] in ("full_bathroom", "utility") and room["poly"].buffer(-0.84).is_empty:  # so narrow, it has things on one side and one passes by the other
            self.body = min(self.body, 0.26)
        self.room, self.storey, self.look, self.id = room, storey, look, f"{house_id}:{room['id']}"
        self.vault = vault
        poly = room["poly"]
        self.high = storey.get("ceiling", storey["height"] - 0.15)
        lines, self.ways = [], []
        for o in storey["openings"]:
            if any(r is room for r in o["rooms"]):
                self.ways.append(o)
        for w in storey["walls"]:
            if any(r is room for r in w["rooms"]):
                lines.append(LineString([w["a"], w["b"]]).buffer(0.066, cap_style=3))
        usable = poly.buffer(-0.012, join_style=2).difference(unary_union(lines)) if lines else poly.buffer(-0.012, join_style=2)
        self.floor = tidy(biggest(usable) or poly.buffer(-0.05), 0.01)
        ring = list(self.floor.exterior.coords)
        if not self.floor.exterior.is_ccw:
            ring.reverse()
        self.walls = []
        for a, b in itertools.pairwise(ring):
            length = math.dist(a, b)
            if length < 0.28:
                continue
            n = (-(b[1] - a[1]) / length, (b[0] - a[0]) / length)
            self.walls.append(Wall(a, b, n))
        keep, self.beyond, self.open_keep = [], [], []
        for o in self.ways:
            self._cut(o["a"], o["b"], 0.0, 9.9, 0.11 if not o["bare"] else 0.0)
            mid, width = o["mid"], o["width"]
            u = ((o["b"][0] - o["a"][0]) / width, (o["b"][1] - o["a"][1]) / width)
            half = min(width, 1.15 if width > 1.5 else width) / 2 + 0.04
            deep = 0.75 if width > 1.5 else 0.85
            keep.append(LineString([(mid[0] - u[0] * half, mid[1] - u[1] * half), (mid[0] + u[0] * half, mid[1] + u[1] * half)]).buffer(deep, cap_style=2))
            if o["bare"] and width > 2:  # two parts of one open space
                line = LineString([o["a"], o["b"]])
                self.beyond.append(line.buffer(0.45, cap_style=2))
                if any(q["kind"] == "kitchen" for q in o["rooms"]) and room["kind"] == "kitchen":
                    self.open_keep.append(keep[-1])
                elif any(q["kind"] == "kitchen" for q in o["rooms"]):
                    keep.append(line.buffer(0.45, cap_style=2))  # the way round an island
        # an open side without a wall, where the hall simply runs on or the stair begins
        for w in self.walls:
            self._open_sides(w, storey, room)
        door = storey.get("door")
        self.door = self.car = None
        if door and Point(door["at"]).distance(poly) < 0.2:
            self.door = door
            a, b = ([door["at"][i] + door["along"][i] * 0.5 * s for i in (0, 1)] for s in (-1, 1))
            self._cut(a, b, 0.0, 9.9, 0.1)
            keep.append(LineString([a, b]).buffer(1.15, cap_style=2))
        gate = storey.get("gate")
        if gate and room["kind"] == "garage":
            a, b = ([gate["at"][i] + gate["along"][i] * gate["w"] / 2 * s for i in (0, 1)] for s in (-1, 1))
            self._cut(a, b, 0.0, 9.9, 0.05)
            wide, way = max(2.5, gate["w"]), gate["way"]  # where the car stands
            n = way if poly.contains(Point(gate["at"][0] + way[0], gate["at"][1] + way[1])) else (-way[0], -way[1])
            c = [(gate["at"][0] + gate["along"][0] * wide / 2 * s + n[0] * d, gate["at"][1] + gate["along"][1] * wide / 2 * s + n[1] * d) for s, d in ((-1, 0), (1, 0), (1, 5.0), (-1, 5.0))]
            self.car = Polygon(c)
            keep.append(self.car)
        self.windows = []
        for w in storey["windows"]:
            mid = ((w["a"][0] + w["b"][0]) / 2 - w["normal"][0] * 0.3, (w["a"][1] + w["b"][1]) / 2 - w["normal"][1] * 0.3)
            if poly.buffer(0.05).contains(Point(mid)):
                self.windows.append(w)
                self._cut(w["a"], w["b"], w["sill"] - 0.03, w["head"] + 0.05, 0.04)
        if vault and vault["room"] == room["id"]:
            keep.append(Polygon(vault["free"]["coordinates"][0]).buffer(0.03, join_style=2))
            self._cut(vault["a"], vault["b"], 0.0, 9.9, 0.05)
        if storey["stair"] is not None and storey["stair"].distance(poly) < 0.1:
            keep.append(storey["stair"].buffer(0.95, join_style=2) if room["cls"] == "hall" else storey["stair"])
        self.keep = unary_union(keep) if keep else Polygon()
        self.shut_keep = unary_union([k for k in keep if not any(k is o for o in self.open_keep)] or [Polygon()])
        self.all_round = unary_union([self.floor, *self.beyond])
        self.items: list[Item] = []
        self.stood = look.setdefault("stood", {}).setdefault(room.get("unit"), {})  # how many rooms of this home have a piece: the next takes another
        self.hung = look.setdefault("hung", {}).setdefault(room.get("unit"), {})  # no picture or rug twice in a home while there are others
        self.tone = look["wood"]  # the wood of the room's first large piece: the others go with it
        self.solid = []
        self.tiles = []
        self._grid()

    def _open_sides(self, w, storey, room):
        line = LineString([w.at(0.02), w.at(w.length - 0.02)])
        others = [r["poly"] for r in storey["rooms"] if r is not room and r["cls"] == "hall" and room["cls"] == "hall"]
        if storey["stair"] is not None and room["cls"] == "hall":
            others.append(storey["stair"])
        for o in others:
            part = line.intersection(o.buffer(0.09))
            if part.length > 0.2:
                t = [LineString([w.a, w.b]).project(Point(p)) for g in getattr(part, "geoms", [part]) for p in g.coords]
                if not any(LineString([x["a"], x["b"]]).buffer(0.1).contains(part) for x in storey["walls"]):
                    w.blocks.append((min(t) - 0.05, max(t) + 0.05, 0.0, 9.9))

    def _cut(self, a, b, sill, head, pad):
        for w in self.walls:
            u, n = w.u, w.n
            da, db = ((p[0] - w.a[0]) * n[0] + (p[1] - w.a[1]) * n[1] for p in (a, b))
            if max(abs(da), abs(db)) > 0.2:
                continue
            t = sorted((p[0] - w.a[0]) * u[0] + (p[1] - w.a[1]) * u[1] for p in (a, b))
            if t[1] > 0.02 and t[0] < w.length - 0.02:
                w.blocks.append((t[0] - pad, t[1] + pad, sill, head))

    def _grid(self):
        x0, y0, x1, y1 = self.floor.bounds
        self.gx, self.gy = np.arange(x0 + GRID / 2, x1, GRID), np.arange(y0 + GRID / 2, y1, GRID)
        self.X, self.Y = np.meshgrid(self.gx, self.gy)
        for body in (min(self.body, 0.36), 0.3, 0.25, 0.19):
            self._walked(body)
            if self.walks() and self._most():
                self.body = min(self.body, body + 0.02)
                return
        # (A crooked room whose ways do not meet when it is empty is not to stay empty for it: the ones that do are kept.)
        for p in list(self.spots)[1:]:
            self.spots.remove(p)
            if self.walks():
                return
            self.spots.append(p)
        self.spots = self.spots[:1]

    def _most(self):
        """Whether the ways in lead to the better part of the floor."""
        if not self.spots or not self.open.any():
            return True
        parts, _ = ndimage.label(self.open)
        d = (self.X - self.spots[0][0]) ** 2 + (self.Y - self.spots[0][1]) ** 2
        d[~self.open] = 1e9
        return (parts == parts.flat[int(d.argmin())]).sum() > (MOST - 0.05) * self.open.sum()

    def clear(self):
        """What was put in last goes again until one gets about in the better part of the room."""
        while self.solid and not self._most():
            last = self.solid.pop()
            gone = {id(last)}
            for it in self.items:
                if it.on is not None and not isinstance(it.on, str) and id(it.on) in gone:
                    gone.add(id(it))
            self.items = [it for it in self.items if id(it) not in gone]
            self.open = self.empty.copy()
            for it in self.solid:
                self.open &= ~shapely.contains_xy(it.rect(self.body - 0.05), self.X, self.Y)

    def _walked(self, body):
        # the ways are part of what one walks on
        walk = unary_union([self.floor.buffer(-body), *[LineString([o["a"], o["b"]]).buffer(0.5, cap_style=2).intersection(self.floor.buffer(0.01)) for o in self.ways]])
        self.open = shapely.contains_xy(walk, self.X, self.Y)
        self.empty = self.open.copy()
        self.spots = []
        for o in self.ways:
            n = self._inward(o)
            self.spots.append((o["mid"][0] + n[0] * 0.5, o["mid"][1] + n[1] * 0.5))
        if self.door:
            self.spots.append((self.door["at"][0] + self.door["way"][0] * 0.6, self.door["at"][1] + self.door["way"][1] * 0.6))

    def _inward(self, o):
        length = o["width"] or 1
        n = (-(o["b"][1] - o["a"][1]) / length, (o["b"][0] - o["a"][0]) / length)
        return n if self.room["poly"].buffer(0.02).contains(Point(o["mid"][0] + n[0] * 0.3, o["mid"][1] + n[1] * 0.3)) else (-n[0], -n[1])

    def walks(self, extra=()):
        """Whether one gets from every way in to every other, and to what must be reached, with ``extra`` standing too."""
        free = self.open.copy()
        for it in extra:
            if not it.soft and it.on is None:
                free &= ~shapely.contains_xy(it.rect(self.body - 0.05), self.X, self.Y)
        spots = [*self.spots, *[p for it in [*self.items, *extra] for p in it.tags.get("reach", [])]]
        if len(spots) < 1 or not free.any():
            return not spots
        cells = []
        for n, p in enumerate(spots):
            d = (self.X - p[0]) ** 2 + (self.Y - p[1]) ** 2
            d[~free] = 1e9
            k = int(d.argmin())
            if d.flat[k] > 0.5**2:
                if n and n < len(self.spots) and not self._near_empty(p):
                    continue  # (nor was it to be got to when the room was empty)
                return False
            cells.append(k)
        parts, _ = ndimage.label(free)
        mine = parts.flat[cells[0]]
        # (and to the better part of the floor: a bed across a narrow room left half of it to nobody)
        return all(parts.flat[k] == mine for k in cells) and (parts == mine).sum() > min(MOST, 0.93 * self._bare_share()) * free.sum()

    def _near_empty(self, p):
        d = (self.X - p[0]) ** 2 + (self.Y - p[1]) ** 2
        return bool(self.empty.any()) and d[self.empty].min() <= 0.5**2

    def _bare_share(self):
        """How much of the empty room one gets to from its first way in: a niche splits some, and then nothing was let stand in them."""
        key = (id(self.empty), tuple(self.spots[:1]))
        if getattr(self, "_bare", (None,))[0] != key:
            d = (self.X - self.spots[0][0]) ** 2 + (self.Y - self.spots[0][1]) ** 2 if self.spots else None
            share = 1.0
            if d is not None and self.empty.any():
                parts, _ = ndimage.label(self.empty)
                d[~self.empty] = 1e9
                share = float((parts == parts.flat[int(d.argmin())]).sum() / self.empty.sum())
            self._bare = (key, share)
        return self._bare[1]

    def ok(self, it, pad=0.0, keep=True):
        """Whether a thing can stand there: on the floor, off the ways, in nothing else."""
        poly = it.rect(pad) if pad else it.poly
        if not self.floor.buffer(0.02).contains(it.poly) or (keep and self.keep.intersects(it.poly)):
            return False
        # nothing tall right beside a way through: one would walk in past its side
        if it.role in ("bookshelf", "wardrobe") and self.floor.area > 7.5:
            front = it.world(0, 1)
            for o in self.ways:
                if o["bare"]:
                    continue
                away = (o["mid"][0] - it.at[0], o["mid"][1] - it.at[1])
                far = math.hypot(*away) or 1
                # nor one whose bare side is what one sees first
                if any(it.poly.distance(Point(e)) < 0.55 for e in (o["a"], o["b"])) or (far < 4.5 and ((front[0] - it.at[0]) * away[0] + (front[1] - it.at[1]) * away[1]) / far < 0.17):
                    return False
        return not any(s.poly.intersects(poly) for s in self.solid)

    def put(self, *items):
        for it in items:
            self.items.append(it)
            if not it.soft and it.on is None:
                self.solid.append(it)
                self.open &= ~shapely.contains_xy(it.rect(self.body - 0.05), self.X, self.Y)
        return items[0] if items else None

    def kept(self):
        """How things stand now, to go back to."""
        return list(self.items), list(self.solid), self.open.copy(), list(self.tiles), dict(self.hung)

    def back(self, kept):
        self.items[:], self.solid[:], self.open, self.tiles = list(kept[0]), list(kept[1]), kept[2].copy(), list(kept[3])
        self.hung.clear()
        self.hung.update(kept[4])

    def try_put(self, *items, pad=0.0):
        """Put them all in if each can stand there and one can still walk; else none."""
        if all(self.ok(it, pad) for it in items if it.on is None and not it.soft) and self.walks(items):
            return self.put(*items)
        return None

    def against(self, wall, t, key, role=None, gap=0.012, **kw):
        """A piece with its back to the wall, its middle ``t`` along it."""
        d = PIECES[key]["size"][2]
        return Item(key, role or PIECES[key]["role"], wall.at(t, d / 2 + gap), facing(wall.n), **kw)

    def places(self, key, high=None, step=0.2, pad=0.02):
        """Everywhere along the walls a piece has room for its width."""
        w, h, _ = PIECES[key]["size"]
        for wall in self.walls:
            for p, q in wall.free(high if high is not None else h, pad):
                if q - p < w + 0.02:
                    continue
                n = max(1, math.ceil((q - p - w) / step))
                for k in range(n + 1):
                    yield wall, p + w / 2 + (q - p - w) * k / n

    def depth(self, wall, t):
        """How far the room goes straight out from a wall."""
        p = wall.at(t, 0.02)
        ray = LineString([p, wall.at(t, 30)]).intersection(self.floor)
        part = next((g for g in getattr(ray, "geoms", [ray]) if g.length > 0 and Point(p).distance(g) < 0.05), None)
        return part.length + 0.02 if part is not None else 0.0

    def rand(self, words):
        return number(f"{self.id}:{words}")

    def choose(self, role, tone=None, where=None, weight=1.0, words=""):
        """The pieces of a role, best liked first: near the home's color, and no two homes the same."""
        keys = [k for k in BY_ROLE.get(role, []) if where is None or where(PIECES[k])]
        hung, stood = self.hung, self.stood
        return sorted(keys, key=lambda k: hung.get(k, 0) * 9 + min(stood.get(k, 0), 3) * 0.55 + (apart(PIECES[k]["color"], tone) * weight if tone else 0) + number(f"{self.id}:{role}:{words}:{k}") * (0.5 if weight < 2 else 0.22))

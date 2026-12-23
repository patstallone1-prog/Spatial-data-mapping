"""Rooms arranged the way people arrange them: groups of furniture placed as one (docs/138, 166).

The furnisher (furnish.py) finds a wall for each piece on its own. That passes every check and
reads as furniture stood about a room. Here a room's main pieces are laid out together first, in
one of a few arrangements of its kind, and only if the whole group fits, clears the doors and
windows and can be walked to. The arrangements a room could take are drawn in a seeded order, so
two houses of one size differ and a house is the same every time. Where none fits, the furnisher
goes on as it did, so a room is never worse off for having been tried.

The arrangements, and the sizes that call for each, follow the owner's Spawn room kits (the
"facing pair", "corner", "conversation" and "long" living rooms; the one-wall, galley, L and island
kitchens; shower or bath by the room's size), written here for Kerbside's furnisher.
"""

from __future__ import annotations

import itertools
import math
from dataclasses import dataclass, replace
from typing import ClassVar

from shapely.geometry import Point
from shapely.ops import unary_union

from smc.interiors.inference.model import seed_for

#: Kept between a piece's back and the wall, as the furnisher keeps it.
BACK_M = 0.075
#: Clear floor in front of counters, and across a galley.
KITCHEN_AISLE_M = 1.0
#: A bathroom this large (m²) has a bath and a shower; under ``SHOWER_ONLY_M2`` a shower alone.
BOTH_M2, SHOWER_ONLY_M2 = 7.4, 4.6


@dataclass(frozen=True)
class Piece:
    """One piece of a group: ``s`` along the wall and ``o`` out from it, to its middle and its back.

    ``turn`` is its facing against the wall's own (0: into the room; 180: at the wall).
    ``reach``: how far before its front someone stands to use it (0: nobody needs to), ``aside`` of
    its middle (a sofa is come at by its end, past the table).
    """

    role: str
    s: float
    o: float
    w: float
    d: float
    h: float
    turn: float = 0.0
    reach: float = 0.43
    required: bool = False
    aside: float = 0.0


@dataclass(frozen=True)
class Spot:
    x: float
    y: float
    ux: float
    uy: float
    nx: float
    ny: float
    angle: float
    length: float

    def at(self, s: float, o: float) -> tuple[float, float]:
        return self.x + self.ux * s + self.nx * o, self.y + self.uy * s + self.ny * o


class Arranger:
    def __init__(self, furnisher):
        self.f = furnisher
        self.room = furnisher.room
        self.name: str | None = None

    def roll(self, what: str) -> float:
        return (seed_for(f"{self.room['id']}:arrange:{what}") % 100_003) / 100_003

    def shuffled(self, names: list[str]) -> list[str]:
        return sorted(names, key=lambda n: self.roll(n))

    # ---- walls ------------------------------------------------------------------------------------
    def walls(self) -> list[Spot]:
        """Each straight wall, from its start, longest first; ``n`` points into the room."""
        out = []
        for a, b in itertools.pairwise(list(self.f.p.exterior.coords)):
            length = math.dist(a, b)
            if length < 0.6:
                continue
            ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
            nx, ny = -uy, ux
            if not self.f.p.covers(Point((a[0] + b[0]) / 2 + nx * 0.15, (a[1] + b[1]) / 2 + ny * 0.15)):
                # (Walked the other way round, so that the wall's own right hand stays the same.)
                a, b, ux, uy = b, a, -ux, -uy
                nx, ny = -uy, ux
            out.append(Spot(a[0], a[1], ux, uy, nx, ny, math.degrees(math.atan2(-nx, ny)), length))
        return sorted(out, key=lambda w: -w.length)

    def across(self, wall: Spot, s: float) -> float:
        """Clear room straight out from the wall at ``s``."""
        x, y = wall.at(s, 0.02)
        far = 0.0
        while far < 12 and self.f.p.covers(Point(x + wall.nx * (far + 0.1), y + wall.ny * (far + 0.1))):
            far += 0.1
        return far

    @staticmethod
    def along(wall: Spot, width: float, first: float | None = None) -> list[float]:
        """Where a group ``width`` long may be centred on ``wall``, the middle (or ``first``) first."""
        spare = wall.length - width - 0.2
        if spare < 0:
            return []
        count = max(1, math.ceil(spare / 0.3))
        middle = wall.length / 2 if first is None else first
        return sorted((width / 2 + 0.1 + spare * i / count for i in range(count + 1)), key=lambda t: abs(t - middle))

    # ---- groups -----------------------------------------------------------------------------------
    def _mark(self):
        f = self.f
        return len(f.items), len(f.obstacles), len(f.targets), len(f.reservations)

    def _back(self, mark) -> None:
        f = self.f
        del f.items[mark[0]:], f.obstacles[mark[1]:], f.targets[mark[2]:], f.reservations[mark[3]:]

    def lay(self, wall: Spot, s: float, pieces: list[Piece]) -> list[dict] | None:
        """All of ``pieces`` about ``s`` on ``wall``, or none of them."""
        from smc.interiors.inference.furnish import oriented_box

        f, shapes, targets = self.f, [], []
        for p in pieces:
            cx, cy = wall.at(s + p.s, p.o + p.d / 2 if p.turn in (0.0, 180.0) else p.o)
            angle = wall.angle + p.turn
            shapes.append((cx, cy, angle, oriented_box(cx, cy, p.w, p.d, angle)))
            a = math.radians(angle)
            out = p.d / 2 + max(p.reach, f.walk_radius + 0.08)
            targets.append(Point(cx - math.sin(a) * out + math.cos(a) * p.aside, cy + math.cos(a) * out + math.sin(a) * p.aside) if p.reach else None)
        whole = unary_union([q[3] for q in shapes])
        if sum(q[3].area for q in shapes) - whole.area > 0.002 or not f.safe.covers(whole):
            return None
        kept = f.targets
        f.targets = kept + [t for t in targets if t is not None]
        works = f.fits(whole)
        f.targets = kept
        if not works:
            return None
        mark, items = self._mark(), []
        for p, (cx, cy, angle, _), target in zip(pieces, shapes, targets, strict=True):
            item = f.put(p.role, cx, cy, p.w, p.d, p.h, angle, required=p.required, target=target, placed=True)
            if item is None:
                self._back(mark)
                return None
            items.append(item)
        return items

    def first(self, tries) -> list[dict] | None:
        for wall, s, pieces in tries:
            got = self.lay(wall, s, pieces)
            if got:
                return got
        return None

    # ---- rooms ------------------------------------------------------------------------------------
    def arrange(self) -> bool:
        kind = self.room["kind"]
        plans = {
            "living": self._living, "kitchen": self._kitchen, "bedroom": self._bedroom, "primary_bedroom": self._bedroom,
            "full_bathroom": self._bath, "office": self._office,
        }.get(kind)
        if plans is None:
            return False
        for name, plan in plans():
            mark = self._mark()
            if plan():
                self.name = name
                self.room["arrangement"] = name
                return True
            self._back(mark)
        return False

    def _living(self):
        area = self.f.p.area
        long_side = max((w.length for w in self.walls()), default=0)
        names = ["facing", "corner"] + (["conversation"] if area > 13 else [])
        order = self.shuffled(names)
        if long_side > 5.6 and area > 17:
            order.insert(0 if self.roll("zones") < 0.7 else 1, "zones")
        return [(n, getattr(self, f"_living_{n}")) for n in [*order, "facing"]]

    def _seating(self, extra, *, first=None, sofas=((2.2, 0.88), (1.65, 0.82))):
        """A sofa on a wall with the television on the wall it faces, and ``extra`` pieces with it."""
        for wall in self.walls()[:4]:
            if wall.length < 1.9:
                continue
            for w, d in sofas:
                for s in self.along(wall, w, None if first is None else first * wall.length)[:7]:
                    room = self.across(wall, s)
                    if room < 2.35 or room > 5.2:
                        continue
                    tw = 1.6 if wall.length > 3.4 else 1.2
                    screen = Piece("tv_stand", 0, room - 0.42 - BACK_M, tw, 0.42, 0.5, 180.0, reach=0.0)
                    gap = min(0.42, (room - d - 0.42 - 0.5) / 4 + 0.2)
                    table = Piece("coffee_table", 0, BACK_M + d + gap, 1.0 if w > 2 else 0.8, 0.5, 0.4, reach=0.0)
                    # (Down the middle of a narrow room there is no way round the table: none then.)
                    pieces = [Piece("sofa", 0, BACK_M, w, d, 0.85, required=True), table, screen]
                    if not room - d - gap - 0.5 - 0.42 - 2 * BACK_M > 0.62:
                        pieces = [pieces[0], screen]
                    for more in extra(w, d, gap, room):
                        end = -1 if more and more[0].s > 0 else 1
                        yield wall, s, [replace(pieces[0], aside=end * (w / 2 - 0.08)), *pieces[1:], *more]

    def _living_facing(self):
        side = 1 if self.roll("side") < 0.5 else -1

        def extra(w, d, gap, room):
            for k in (side, -side):
                yield [Piece("armchair", k * (w / 2 + 0.62), BACK_M + d + gap + 0.3, 0.78, 0.8, 0.9, k * 55.0)]
            yield []
        return self.first(self._seating(extra))

    def _living_corner(self):
        """Two sofas in an L about the table."""
        side = 1 if self.roll("side") < 0.5 else -1

        def extra(w, d, gap, room):
            for k in (side, -side):
                yield [Piece("sofa", k * (w / 2 + 0.52), BACK_M + d + gap + 0.62, 1.6, 0.82, 0.85, k * 90.0)]
        return self.first(self._seating(extra))

    def _living_conversation(self):
        """A sofa and a pair of armchairs facing it over the table; no television between them."""
        def tries():
            for wall in self.walls()[:4]:
                for w, d in ((2.2, 0.88), (1.65, 0.82)):
                    for s in self.along(wall, w)[:7]:
                        if self.across(wall, s) < 3.9:
                            continue
                        o = BACK_M + d + 0.42
                        yield wall, s, [
                            Piece("sofa", 0, BACK_M, w, d, 0.85, required=True, aside=w / 2 - 0.08), Piece("coffee_table", 0, o, 1.0, 0.55, 0.4, reach=0.0),
                            Piece("armchair", -0.52, o + 0.97, 0.78, 0.8, 0.9, 180.0, reach=0.0), Piece("armchair", 0.52, o + 0.97, 0.78, 0.8, 0.9, 180.0, reach=0.0)]
        return self.first(tries())

    def _living_zones(self):
        """A long room in two: the seats at one end, a place to read at the other."""
        end = 0.28 if self.roll("end") < 0.5 else 0.72
        got = self.first(self._seating(lambda *_: [[]], first=end))
        if not got:
            return None
        sofa = got[0]["position_m"]

        def corner():
            for wall in sorted(self.walls(), key=lambda q: -math.dist(q.at(q.length / 2, 0), (sofa[0], sofa[2]))):
                for s in self.along(wall, 1.75)[::-1]:
                    if math.dist(wall.at(s, 0.4), (sofa[0], sofa[2])) < 2.6:
                        continue
                    yield wall, s, [Piece("armchair", -0.3, BACK_M, 0.78, 0.8, 0.9), Piece("side_table", 0.36, BACK_M, 0.45, 0.42, 0.55, reach=0.0), Piece("floor_lamp", 0.72, BACK_M, 0.25, 0.35, 1.6, reach=0.0)]
        self.first(corner())
        return got

    def _bedroom(self):
        area = self.f.p.area
        from smc.interiors.inference.room_kits import by_kit

        beds = [(1.8, 2.05, 0.9), (1.5, 2.0, 0.85), (0.95, 2.0, 0.8)]
        if self.f.style["tier"] == "economy" or self.room["kind"] == "bedroom":
            beds = beds[1:]
        beds = by_kit(beds, self.f.kit)
        walls = self.walls()
        # The head of the bed: the longest wall, or the one the door looks at, or (a single) a corner.
        door = self.f.starts[0] if self.f.starts else self.f.p.centroid
        facing = sorted(walls, key=lambda w: -math.dist(w.at(w.length / 2, 0), (door.x, door.y)))

        def headed(order, at=None, twins=False):
            def plan():
                for w, d, h in beds:
                    pair = w > 1.2
                    for wall in order[:4]:
                        for s in self.along(wall, w + (1.0 if pair else 0.5), None if at is None else at * wall.length)[:8]:
                            for stands in ((-1, 1), (1,), (-1,)) if pair else ((1,), (-1,)):
                                if self._bed(wall, s, w, d, h, stands):
                                    return True
                return False
            return plan
        plans = {"headboard": headed(walls), "facing_door": headed(facing)}
        if self.room["kind"] == "bedroom" and area < 13:
            plans["corner"] = headed(walls, 0.0)
        return [(n, plans[n]) for n in self.shuffled(list(plans))]

    def _bed(self, wall, s, w, d, h, stands) -> bool:
        from smc.interiors.inference.furnish import geo, oriented_box

        f = self.f
        mark = self._mark()
        pieces = [Piece("bed", 0, BACK_M, w, d, h, required=True)]
        pieces += [Piece("nightstand", k * (w / 2 + 0.06 + 0.225), BACK_M, 0.45, 0.4, 0.5, reach=0.0) for k in stands]
        foot = oriented_box(*wall.at(s, BACK_M + d + 0.38), w, 0.7, wall.angle)
        # One side clear from beyond the nightstand to the foot: where you get in.
        reach = d - 0.5
        sides = [oriented_box(*wall.at(s + k * (w / 2 + 0.36), BACK_M + 0.5 + reach / 2), 0.65, reach, wall.angle) for k in (1, -1)]
        clear = [q for q in sides if f.p.covers(q) and not any(q.intersects(o) for o in f.obstacles)]
        if not f.p.covers(foot) or any(foot.intersects(o) for o in f.obstacles) or not clear:
            return False
        got = self.lay(wall, s, pieces)
        if not got:
            return False
        got[0]["reserved_clearance"], got[0]["side_clearance"] = geo(foot), geo(clear[0])
        f.reservations += [foot, clear[0]]
        if not f.reachable():
            self._back(mark)
            return False
        for stand in got[1:]:
            f.on_top(stand, "counter_item", (0.1, 0.1, 0.1))
        return True

    # ---- kitchens ---------------------------------------------------------------------------------
    #: What a run is made of: role, width, depth, height.
    UNITS: ClassVar[dict] = {"fridge": ("refrigerator", 0.72, 0.7, 1.85), "sink": ("sink_counter", 0.85, 0.62, 0.91), "cooker": ("cooker", 0.65, 0.62, 0.91),
             "worktop": ("counter", 0.6, 0.62, 0.91), "wide": ("counter", 1.0, 0.62, 0.91), "narrow": ("counter", 0.4, 0.62, 0.91)}

    def run(self, names, start=0.0) -> tuple[list[Piece], float]:
        """Units side by side, their backs in one line, from ``start`` along the wall."""
        out, s = [], start
        for name in names:
            role, w, d, h = self.UNITS[name]
            out.append(Piece(role, s + w / 2, BACK_M, w, d, h, required=role != "counter"))
            s += w + 0.004
        return out, s - start

    def _centred(self, wall, names):
        pieces, long = self.run(names)
        for s in self.along(wall, long)[:9]:
            yield wall, s - long / 2, pieces

    def _kitchen(self):
        f = self.f
        short = min(self._sides())
        flip = self.roll("flip") < 0.5
        runs = [["fridge", "worktop", "sink", "wide", "cooker", "worktop"], ["fridge", "worktop", "sink", "worktop", "cooker", "narrow"],
                ["fridge", "worktop", "sink", "worktop", "cooker"], ["fridge", "sink", "worktop", "cooker"], ["fridge", "sink", "narrow", "cooker"]]
        turned = lambda names: names[::-1] if flip else names  # noqa: E731

        def one_wall():
            return self.first(t for names in runs for wall in self.walls()[:4] for t in self._centred(wall, turned(names)))

        def island():
            for names in runs[:4]:
                for wall in self.walls()[:4]:
                    for _, s, pieces in self._centred(wall, turned(names)):
                        long = max(p.s + p.w / 2 for p in pieces)
                        if self.across(wall, s + long / 2) < 0.7 + KITCHEN_AISLE_M * 2 + 0.7:
                            continue
                        for w in (1.6, 1.2):
                            top = Piece("counter", long / 2, BACK_M + 0.7 + KITCHEN_AISLE_M, w, 0.75, 0.91, reach=0.0)
                            stools = [Piece("bar_stool", long / 2 + k * w / 4, top.o + 0.8, 0.4, 0.4, 0.75, 180.0, reach=0.0) for k in (-1, 1)]
                            got = self.lay(wall, s, [*pieces, top, *stools]) or self.lay(wall, s, [*pieces, top])
                            if got:
                                return got
            return None

        def ell():
            """A run into a corner and on round it."""
            walls = self.walls()[:5]
            for wall in walls:
                for other in walls:
                    if other is wall or abs(wall.ux * other.ux + wall.uy * other.uy) > 0.05:
                        continue
                    for a, b in ((["fridge", "worktop", "sink", "worktop"], ["cooker", "worktop"]), (["cooker", "worktop", "sink", "worktop"], ["worktop", "fridge"]), (["fridge", "sink", "worktop"], ["cooker", "narrow"]), (["sink", "worktop"], ["cooker", "fridge"])):
                        for ends in (True, False):
                            mark = self._mark()
                            first, long = self.run(a if ends else a[::-1])
                            # (The worktop in the corner is reached from the unit beside it.)
                            first[-1 if ends else 0] = replace(first[-1 if ends else 0], reach=0.0)
                            corner = wall.at(wall.length if ends else 0, 0)
                            if min(math.dist(corner, other.at(0, 0)), math.dist(corner, other.at(other.length, 0))) > 0.05:
                                continue
                            if wall.length < long + BACK_M + 0.05:
                                continue
                            s = wall.length - long - BACK_M if ends else BACK_M
                            if not self.lay(wall, s, first):
                                continue
                            near = math.dist(corner, other.at(0, 0)) < 0.05
                            second, long2 = self.run(b if near else b[::-1])
                            s2 = BACK_M + 0.7 if near else other.length - long2 - BACK_M - 0.7
                            if s2 > 0 and s2 + long2 < other.length and self.lay(other, s2, second):
                                return True
                            self._back(mark)
            return None

        def galley():
            for wall in self.walls()[:3]:
                for a, b in ((["fridge", "worktop", "sink", "worktop"], ["worktop", "cooker", "wide"]), (["fridge", "sink", "worktop"], ["worktop", "cooker", "worktop"])):
                    for _, s, first in self._centred(wall, turned(a)):
                        long = max(p.s + p.w / 2 for p in first)
                        room = self.across(wall, s + long / 2)
                        if not 0.7 + 0.62 + KITCHEN_AISLE_M <= room - 2 * BACK_M <= 3.3:
                            continue
                        second, long2 = self.run(b)
                        facing = [Piece(p.role, p.s + (long - long2) / 2, room - p.d - BACK_M, p.w, p.d, p.h, 180.0, p.reach, p.required) for p in second]
                        got = self.lay(wall, s, first + facing)
                        if got:
                            return got
            return None

        plans = {"one_wall": one_wall, "ell": ell}
        if short < 3.3:
            plans["galley"] = galley
        if f.p.area > 12 and short > 3.1:
            plans["island"] = island
        order = self.shuffled(list(plans))
        # (An island is what a large kitchen is for: first two times in three.)
        if "island" in order and self.roll("wants_island") < 0.66:
            order.sort(key=lambda n: n != "island")

        def then(plan):
            def go():
                if not plan():
                    return False
                if f.nook:
                    f.breakfast_nook()
                return True
            return go
        return [(n, then(plans[n])) for n in order]

    def _sides(self) -> tuple[float, float]:
        from smc.interiors.inference.room_kits import clear_size

        return clear_size(self.f.p)

    # ---- bathrooms --------------------------------------------------------------------------------
    def _bath(self):
        f, area = self.f, self.f.p.area
        both = area >= BOTH_M2
        shower_only = area < SHOWER_ONLY_M2 or (not both and self.roll("shower") < 0.45)
        showers = ((1.2, 0.85, 2.05), (0.95, 0.9, 2.05), (0.85, 0.85, 2.05))
        baths = ((1.7, 0.75, 0.6), (1.6, 0.75, 0.6), (1.45, 0.7, 0.6))

        def fitted(wet):
            def plan():
                for role, sizes in wet:
                    if not f.wall(role, list(sizes), required=False):
                        return False
                # The basin and the toilet side by side where a wall takes them, as they are plumbed.
                for wall in self.walls():
                    for gap in (0.3, 0.12):
                        long = 0.75 + gap + 0.55
                        k = 1 if self.roll("hand") < 0.5 else -1
                        pair = [Piece("bath_sink", -k * (long / 2 - 0.375), BACK_M, 0.75, 0.5, 0.85, required=True), Piece("toilet", k * (long / 2 - 0.275), BACK_M, 0.55, 0.72, 0.78, required=True)]
                        for s in self.along(wall, long)[:7]:
                            if self.lay(wall, s, pair):
                                return True
                return bool(f.wall("toilet", [(0.55, 0.72, 0.78)]) and f.wall("bath_sink", [(0.65, 0.5, 0.85)]))
            return plan
        plans = {"bath": fitted([("bath_shower", baths)]), "shower": fitted([("shower", showers)]), "bath_and_shower": fitted([("bath_shower", baths), ("shower", showers)])}
        names = (["bath_and_shower"] if both else []) + (["shower", "bath"] if shower_only else ["bath", "shower"])
        return [(n, plans[n]) for n in names]

    def _office(self):
        def out_in_room():
            """The desk out in the room facing the door side, its chair and the shelves behind it."""
            def tries():
                for wall in self.walls()[:4]:
                    for w in (1.5, 1.2):
                        for s in self.along(wall, w)[:5]:
                            if self.across(wall, s) < 3.0:
                                continue
                            yield wall, s, [Piece("office_chair", 0, 0.75, 0.48, 0.48, 0.9, reach=0.0, required=True), Piece("desk", 0, 1.32, w, 0.7, 0.75, required=True),
                                            Piece("bookshelf", 0, BACK_M, 0.9, 0.3, 1.8, reach=0.0)]
            got = self.first(tries())
            if got:
                self.f.on_top(got[1], "counter_item", (0.12, 0.12, 0.13))
            return got
        return [("desk_in_room", out_in_room)] if self.roll("desk") < 0.5 else []

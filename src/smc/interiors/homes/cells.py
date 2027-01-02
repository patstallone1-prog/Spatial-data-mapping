"""A storey cut into rooms along a hall: the cheapest whole cut, found by dynamic programming (docs/230-homes.md)."""

from __future__ import annotations

from dataclasses import dataclass, field

from shapely.geometry import box
from shapely.ops import unary_union

from .lot import biggest, pieces

HALL = 1.15  # clear width of a hall, metres
FLIGHT = 1.0  # a flight with its railing
LANDING = 0.95
INF = float("inf")


@dataclass
class Core:
    """Where the hall runs and the stair stands: the same on every storey."""

    lot: object
    vh: float
    hw: float = HALL
    stair: str | None = None  # "straight" (beside the hall, along it) or "return" (two flights, across it)
    side: int = 1  # the side of the hall the stair is on: -1 below vh, 1 above
    u0: float = 0.0
    u1: float = 0.0
    depth: float = FLIGHT
    cost: float = 0.0


@dataclass
class Program:
    """What a storey wants of its rooms (areas in m2)."""

    name: str
    low: float = 9.5
    ideal: float = 14.0
    high: float = 21.0
    service: int = 2
    spread: float = 4.5


@dataclass
class Cut:
    cost: float
    cells: list = field(default_factory=list)  # (class, polygon)
    hall: object = None


def room_cost(area, length, depth, light, prog, rough=0.0):
    """What a room to live in costs: near its ideal size, not a passage, with a window."""
    short, long_ = min(length, depth), max(length, depth)
    if short < 2.3 or area < prog.low * 0.8:
        return INF
    d = area - prog.ideal
    c = (d / prog.spread) ** 2 * (0.55 if d > 0 else 1.0)
    if area > prog.high:
        c += (area - prog.high) * 0.35
    if area < prog.low:
        c += (prog.low - area) * 0.9
    if long_ / short > 1.65:
        c += (long_ / short - 1.65) * 3.0
    if short < 2.9:
        c += (2.9 - short) * 4
    if light < 0.8:
        c += 5.0
    return c + rough * 4


def service_cost(area, length, depth, light):
    """A bathroom or laundry: 3.5-8 m2, at least 1.55 m wide."""
    short, long_ = min(length, depth), max(length, depth)
    if short < 1.5 or area < 2.9 or area > 11 or long_ / short > 2.9:
        return INF
    return 0.5 + ((area - 5.5) / 2.3) ** 2 * 0.4 + max(0, long_ / short - 2) * 1.5 + (0.9 if light > 0.5 else 0)


def core_cost(core):
    return 4.0 if core.stair == "straight" and core.u1 - core.u0 > 5.1 else 0.0


class Cutter:
    def __init__(self, lot, core, prog, entries=(), garage=None):
        self.lot, self.core, self.prog, self.entries, self.garage = lot, core, prog, entries, garage
        self.open_ends, self.penalty, self.behind = set(), 0.0, 0.0
        self.ok = self.lay()

    def lay(self):
        lot, core, n = self.lot, self.core, self.lot.n
        lo, hi = [0.0] * n, [0.0] * n
        live = [False] * n
        for i in range(n):
            s = lot.span(i, core.vh + core.hw / 2)
            if s and s[0] <= core.vh + 0.02 and s[1] >= core.vh + core.hw - 0.02:
                live[i], lo[i], hi[i] = True, s[0], s[1]
        mid = lot.index((core.u0 + core.u1) / 2) if core.stair else max(range(n), key=lambda i: self.run(live, i))
        mid = min(mid, n - 1)
        if not live[mid]:
            return False
        a = b = mid
        while a > 0 and live[a - 1]:
            a -= 1
        while b < n - 1 and live[b + 1]:
            b += 1
        self.r0, self.r1 = a, b + 1
        if (self.r1 - self.r0) * lot.step < 3.6:
            return False
        self.lo, self.hi = lo, hi
        # (a bay window or a step past the hall's end belongs to the rooms before it)
        self.out0, self.out1 = lot.at(a) - lot.u0 < 2.0, lot.u1 - lot.at(b + 1) < 2.0
        # floor the hall never comes by: past its ends, or beyond a light well
        self.lost = max(0.0, lot.region.area - sum(hi[i] - lo[i] for i in range(a, b + 1)) * lot.step) - 2
        self.hl, self.hh = [core.vh] * n, [core.vh + core.hw] * n
        self.forced = {-1: [], 1: []}
        self.extra = []  # parts of the hall beside its strip
        if core.stair:
            if core.u0 < lot.at(0) - 0.02 or core.u1 > lot.at(n) + 0.02:  # (the index stops at the walls; the stair would not)
                return False
            i, j = lot.index(core.u0), lot.index(core.u1)
            land = round(LANDING / lot.step) if core.stair == "straight" else 0
            if i - land < self.r0 or j + land > self.r1:
                return False
            for k in range(i - land, j + land):
                d = (self.hl[k] - lo[k]) if core.side < 0 else (hi[k] - self.hh[k])
                if d < core.depth - 0.03:
                    return False
                self.behind += max(0.0, d - core.depth - 0.25) * lot.step
            v0, v1 = (core.vh - core.depth, core.vh) if core.side < 0 else (core.vh + core.hw, core.vh + core.hw + core.depth)
            if core.stair == "straight":
                # against the outside wall where that leaves only a wider hall before it
                gap = min((self.hl[k] - lo[k]) if core.side < 0 else (hi[k] - self.hh[k]) for k in range(i - land, j + land)) - core.depth
                if 0.05 < gap <= 1.7:
                    v0, v1 = v0 + gap * core.side, v1 + gap * core.side
                    self.behind *= 0.5
                    self.extra.append(box(lot.at(i - land), min(v0, core.vh), lot.at(j + land), max(v1, core.vh + core.hw)))
            self.stair_box = box(core.u0, v0, core.u1, v1)
            self.forced[core.side].append((i - land, j + land, "stair"))
            if land:
                self.extra += [box(lot.at(i - land), v0, core.u0, v1), box(core.u1, v0, lot.at(j + land), v1)]
        if not all(self.foyer(*e) for e in self.entries):
            return False
        if self.garage and not self.car():
            return False
        for s in (-1, 1):
            self.forced[s].sort()
            for (_a0, a1, _), (b0, _b1, _) in zip(self.forced[s], self.forced[s][1:], strict=False):
                if b0 < a1:
                    return False
        self.windows()
        return True

    @staticmethod
    def run(live, i):
        k = 0
        while i + k < len(live) and live[i + k] and i - k >= 0 and live[i - k]:
            k += 1
        return k

    def foyer(self, at, way):
        """The hall reaches a door: straight to it, or by a wider first stretch, or by an arm. (``at``: its
        middle on the inner wall; ``way``: the way in.)"""
        (u, v), (nu, nv) = at, way
        lot, core = self.lot, self.core
        if abs(nu) > 0.7:
            end = 0 if nu > 0 else 1
            at = self.r0 if end == 0 else self.r1
            if abs(lot.at(at) - u) > 1.3:
                return False
            self.open_ends.add(end)
            a, b = min(v - 0.6, core.vh), max(v + 0.6, core.vh + core.hw)
            if b - a > core.hw + 2.6:
                return False
            k = round(1.75 / lot.step)
            cols = range(at, min(self.r1, at + k)) if end == 0 else range(max(self.r0, at - k), at)
            for i in cols:
                self.hl[i], self.hh[i] = max(self.lo[i], a), min(self.hi[i], b)
            self.extra.append(box(lot.at(cols[0]), a, lot.at(cols[-1] + 1), b))
            for s in (-1, 1):
                for f0, f1, _ in self.forced[s]:
                    if f0 < cols[-1] + 1 and f1 > cols[0] and (self.hl[cols[0]] < core.vh - 0.1 if s < 0 else self.hh[cols[0]] > core.vh + core.hw + 0.1):
                        return False
            self.penalty += (b - a - core.hw) * 0.8
            return True
        s = -1 if nv > 0 else 1
        i, j = lot.index(u - 0.8), lot.index(u + 0.8)
        i, j = max(i, self.r0), min(j, self.r1)
        if (j - i) * lot.step < 1.2:
            return False
        wall = self.lo[(i + j) // 2] if s < 0 else self.hi[(i + j) // 2]
        if abs(wall - v) > 0.6:
            return False
        d = abs(wall - (core.vh if s < 0 else core.vh + core.hw))
        for f0, f1, _ in self.forced[s]:
            if f0 < j and f1 > i:
                return False
        if d > 0.05:
            self.forced[s].append((i, j, "foyer"))
            self.extra.append(box(lot.at(i), min(wall, core.vh), lot.at(j), max(wall, core.vh + core.hw)))
        self.penalty += max(0, d - 2.0) * 0.5
        return True

    def car(self):
        """The garage behind its recorded door: 5.6 m and more deep."""
        (u, v), (nu, nv), width = self.garage
        lot, core = self.lot, self.core
        need = max(3.1, width + 0.5)
        if abs(nu) > 0.7:
            end = 0 if nu > 0 else 1
            at = self.r0 if end == 0 else self.r1
            if abs(lot.at(at) - u) > 1.3:
                return False
            k = round(5.9 / lot.step)
            i, j = (at, at + k) if end == 0 else (at - k, at)
            if i < self.r0 or j > self.r1:
                return False
            s = -1 if v < core.vh + core.hw / 2 else 1
            # (the outline often steps beside the door: only the floor past its first 75 cm must be clear)
            door_columns = range(i + round(0.75 / lot.step), j) if end == 0 else range(i, j - round(0.75 / lot.step))
            for c in door_columns:
                a, b = (self.lo[c], self.hl[c]) if s < 0 else (self.hh[c], self.hi[c])
                if v - width / 2 < a - 0.15 or v + width / 2 > b + 0.15 or b - a < need - 0.3:
                    return False
        else:
            s = -1 if nv > 0 else 1
            i, j = lot.index(u - need / 2), lot.index(u + need / 2)
            if i < self.r0 or j > self.r1:
                return False
            for c in range(i, j):
                d = (self.hl[c] - self.lo[c]) if s < 0 else (self.hi[c] - self.hh[c])
                if d < 5.0:
                    return False
        for f0, f1, _ in self.forced[s]:
            if f0 < j and f1 > i:
                return False
        self.forced[s].append((i, j, "garage"))
        return True

    def windows(self):
        lot, n = self.lot, self.lot.n
        self.light = {-1: [0.0] * (n + 1), 1: [0.0] * (n + 1), 0: [0.0] * (n + 1)}
        self.cutout = {-1: set(), 1: set()}
        for w in lot.windows:
            (a, b), (c, d), (nu, nv), width = w["a"], w["b"], w["normal"], w["w"]
            mu, mv = (a + c) / 2 - nu * 0.3, (b + d) / 2 - nv * 0.3
            i = min(n - 1, max(0, int((mu - lot.u0) / lot.step)))
            s = -1 if mv < self.hl[i] else 1 if mv > self.hh[i] else 0
            self.light[s][i] += width
            if abs(nv) > 0.5 and s:
                for k in range(n + 1):
                    if min(a, c) - 0.12 < lot.at(k) < max(a, c) + 0.12:
                        self.cutout[s].add(k)
        self.ls = {s: self.sums(v) for s, v in self.light.items()}
        self.da = [max(0.0, self.hl[i] - self.lo[i]) for i in range(n)]
        self.db = [max(0.0, self.hi[i] - self.hh[i]) for i in range(n)]
        self.ss = {-1: self.sums(self.da), 1: self.sums(self.db), 0: self.sums([self.hh[i] - self.hl[i] for i in range(n)])}
        # a hall on the side with the windows keeps the daylight for itself, and so it does where no room fits between it and them:
        # one window of a storey may be its own, not the most of them
        every = sum(v[-1] for v in self.ls.values())
        thin = self.ls[0][-1] + sum(w for s, deep in ((-1, self.da), (1, self.db)) for w, d in zip(self.light[s], deep, strict=False) if d < 2.3)
        self.taken = max(0.0, thin / every - 0.2) * 14 if every > 2.5 else 0.0

    @staticmethod
    def sums(v):
        out = [0.0]
        for x in v:
            out.append(out[-1] + x)
        return out

    def column(self, s, start):
        """The cheapest rows of rooms on one side from column ``start`` to every later one, by number of service rooms."""
        lot, d, step = self.lot, self.da if s < 0 else self.db, self.lot.step
        sums, light, forced = self.ss[s], self.ls[s], {f[0]: f for f in self.forced[s]}
        inside = [False] * (lot.n + 1)
        for f0, f1, _ in self.forced[s]:
            for k in range(f0 + 1, f1):
                inside[k] = True
        best = {start: {0: (0.0, None)}} if not inside[start] else {}
        flats = self.prog.name == "flats"
        longest, most = round((15.0 if flats else 6.6) / step), self.r1
        for i in range(start, most):
            here = best.get(i)
            if not here:
                continue
            if i in forced:
                f0, f1, kind = forced[i]
                for k, (c, _) in here.items():
                    self.keep(best, f1, k, c, (i, k, kind))
                continue
            dmin, dmax = INF, 0.0
            for j in range(i + 1, min(most, i + longest) + 1):
                dmin, dmax = min(dmin, d[j - 1]), max(dmax, d[j - 1])
                length = (j - i) * step
                if not inside[j] and not (j in self.cutout[s] and j != most):
                    area = (sums[j] - sums[i]) * step
                    mean = area / length
                    lit = light[j] - light[i]
                    options = []
                    if dmax < 0.6:
                        options.append(("fill", 0.35 * area, 0))
                    elif dmax < 1.45:
                        if 0.8 <= length <= 2.3:
                            options.append(("closet", 1.1 + abs(length - 1.4) * 0.3 + lit, 0))
                        if length <= 2.2:
                            options.append(("fill", 0.5 + 0.55 * area, 0))
                    elif flats:
                        if length >= 5.0 and 34 <= area <= 190 and lit > 0.8:
                            long_ = max(length, mean) / min(length, mean)
                            options.append(("flat", ((area - 88) / 26) ** 2 + max(0, long_ - 1.7) * 3 + (1 - area / (length * dmax)) * 3, 0))
                        # what no flat can use: a store room without a window; behind windows only when nothing else fits
                        if 2.6 <= length <= (4.0 if lit > 0.8 else 9.0):
                            options.append(("room", (7.0 if lit > 0.8 else 2.5) + max(0.0, area - 30) ** 2 * 0.004, 0))
                    else:
                        rough = 1 - area / (length * dmax)
                        c = room_cost(area, length, mean, lit, self.prog, rough)
                        if c < INF:
                            options.append(("room", c, 0))
                        c = service_cost(area, length, mean, lit)
                        if c < INF and rough < 0.3:
                            options.append(("service", c, 1))
                        if mean >= 5.3 and 3.1 <= length <= 6.0 and lit > 0.8 and self.prog.name != "public":
                            c = room_cost(area - 2.05 * length, length, mean - 2.05, lit, self.prog, rough)
                            if c < INF:
                                options.append(("suite", c + 0.4, 1))
                    if not options and length <= 3.2:
                        options.append(("odd", 2.0 + 0.4 * area, 0))
                    for kind, cost, served in options:
                        for k, (c, _) in here.items():
                            self.keep(best, j, min(8, k + served), c + cost, (i, k, kind))
                if j in forced:
                    break
        return best

    @staticmethod
    def keep(best, j, k, cost, back):
        row = best.setdefault(j, {})
        if k not in row or cost < row[k][0] - 1e-9:
            row[k] = (cost, back)

    def whole(self, i, j):
        """A room right across the house from column i to j."""
        for s in (-1, 1):
            for f0, f1, _ in self.forced[s]:
                if f0 < j and f1 > i:
                    return INF
        step = self.lot.step
        area = sum(self.ss[s][j] - self.ss[s][i] for s in (-1, 0, 1)) * step
        light = sum(self.ls[s][j] - self.ls[s][i] for s in (-1, 0, 1))
        length = (j - i) * step
        widest = max(self.da[k] + self.db[k] + self.hh[k] - self.hl[k] for k in range(i, j))
        rough = 1 - area / (length * widest)
        if self.prog.name in ("public", "flat", "ground"):
            return room_cost(area, length, area / length, light, Program("whole", 14, 27, 42, 0, 8.0), rough) - 1.5 * (light > 1.5)
        return room_cost(area, length, area / length, light, self.prog, rough)

    def solve(self):
        _lot, step = self.lot, self.lot.step
        caps = range(round(2.75 / step), round(7.0 / step) + 1, max(1, round(0.5 / step)))
        fronts = [(None, self.r0, 0.0)]
        backs = [(None, self.r1, 0.0)]
        if 0 not in self.open_ends:
            fronts += [("whole", self.r0 + k, self.whole(self.r0, self.r0 + k)) for k in caps if self.r0 + k < self.r1 - 4 and not {self.r0 + k} & (self.cutout[-1] | self.cutout[1])]
        if 1 not in self.open_ends:
            backs += [("whole", self.r1 - k, self.whole(self.r1 - k, self.r1)) for k in caps if self.r1 - k > self.r0 + 4 and not {self.r1 - k} & (self.cutout[-1] | self.cutout[1])]
        fronts, backs = [f for f in fronts if f[2] < INF], [b for b in backs if b[2] < INF]
        best, pick = INF, None
        for f in fronts:
            cols = {s: self.column(s, f[1]) for s in (-1, 1)}
            for b in backs:
                if b[1] - f[1] < 8 * 0.25 / step:
                    continue
                ca, cb = cols[-1].get(b[1]), cols[1].get(b[1])
                if not ca or not cb:
                    continue
                hall = (b[1] - f[1]) * step
                for ka, (xa, _) in ca.items():
                    for kb, (xb, _) in cb.items():
                        miss = ka + kb - self.prog.service
                        cost = xa + xb + f[2] + b[2] + hall * 0.28 + (miss * miss * (1.6 if miss < 0 else 1.1))
                        if cost < best:
                            best, pick = cost, (f, b, ka, kb, cols)
        if not pick:
            return None
        f, b, ka, kb, cols = pick
        return self.draw(best + self.taken + self.penalty + self.behind * 0.55 + max(0.0, self.lost) * 0.32 + core_cost(self.core), f, b, {-1: ka, 1: kb}, cols)

    def draw(self, cost, f, b, counts, cols):
        """The cut's rooms as polygons. Where the hall runs to an outside wall it stops short, and its end goes to the larger room beside it."""
        lot, core = self.lot, self.core
        region = lot.region
        rows = {}
        for s in (-1, 1):
            j, k, row = b[1], counts[s], []
            while j != f[1]:
                _, (i, pk, kind) = cols[s][j][k]
                row.append((kind, i, j))
                j, k = i, pk
            rows[s] = row[::-1]
        far = 60.0
        start, stop = lot.at(f[1]), lot.at(b[1])
        ends = []
        u0 = lot.u0 - 1 if f[1] == self.r0 and self.out0 else start
        u1 = lot.u1 + 1 if b[1] == self.r1 and self.out1 else stop
        h0, h1 = start, stop
        # (the hall's ends trimmed back to a door's length past the last way off it)
        for which in (0, 1):
            if (f if which == 0 else b)[0] or which in self.open_ends:
                continue
            firsts = [(s, rows[s][0 if which == 0 else -1]) for s in (-1, 1) if rows[s]]
            lengths = [((lot.at(c[2]) - start) if which == 0 else (stop - lot.at(c[1]))) for _, c in firsts]
            rooms = [(s, c) for s, c in firsts if c[0] in ("room", "suite", "service")]
            if not rooms or any(c[0] in ("stair", "foyer", "garage") for _, c in firsts):
                continue
            back = min(lengths) - 1.05
            if back < 0.6:
                continue
            big = max(rooms, key=lambda t: (t[1][0] != "service", (self.ss[t[0]][t[1][2]] - self.ss[t[0]][t[1][1]])))
            strip = box(u0, core.vh, start + back, core.vh + core.hw) if which == 0 else box(stop - back, core.vh, u1, core.vh + core.hw)
            ends.append((big, strip))
            if which == 0:
                h0 = start + back
            else:
                h1 = stop - back
        hall = [box(h0 if h0 > start else (u0 if not f[0] else start), core.vh, h1 if h1 < stop else (u1 if not b[0] else stop), core.vh + core.hw), *self.extra]
        taken = unary_union(hall + ([self.stair_box] if core.stair else []))
        cells = []
        for s in (-1, 1):
            for kind, i, j in rows[s]:
                a = u0 if i == f[1] and not f[0] else lot.at(i)
                c = u1 if j == b[1] and not b[0] else lot.at(j)
                v = (-far, core.vh) if s < 0 else (core.vh + core.hw, far)
                shape = box(a, v[0], c, v[1])
                for (bs, bc), strip in ends:
                    if bs == s and bc == (kind, i, j):
                        shape = shape.union(strip)
                shape = biggest(shape.intersection(region).difference(taken))
                if kind in ("fill", "odd", "stair", "foyer") or shape is None:
                    if kind == "fill" and shape is not None:
                        hall.append(shape)
                    continue
                if kind == "suite":
                    nook = 1.2
                    edge = core.vh if s < 0 else core.vh + core.hw
                    band = box(a, edge - 2.05, c, edge) if s < 0 else box(a, edge, c, edge + 2.05)
                    # the way in on the side nearer the house's middle
                    left = abs((a + c) / 2 - a) and a > (start + stop) / 2
                    bath = band.intersection(box(a + nook, -far, c, far) if left else box(a, -far, c - nook, far)).intersection(shape)
                    cells.append(("room", biggest(shape.difference(bath)), {"suite": True}))
                    cells.append(("service", biggest(bath), {"ensuite": len(cells) - 1}))
                    continue
                cells.append((kind, shape, {}))
        if f[0]:
            cells.append(("room", biggest(box(lot.u0 - 1 if self.out0 else lot.at(self.r0), -far, start, far).intersection(region)), {"whole": True}))
        if b[0]:
            cells.append(("room", biggest(box(stop, -far, lot.u1 + 1 if self.out1 else lot.at(self.r1), far).intersection(region)), {"whole": True}))
        hall = unary_union(hall).intersection(region)
        if core.stair:  # where a court cuts the hall in two, the hall is the part at the stair
            parts = pieces(hall.difference(self.stair_box))
            near = [p for p in parts if p.buffer(0.03).intersection(self.stair_box).area > 0.02] or parts
            hall = max(near, key=lambda p: p.area)
            cost += sum(20 + 0.5 * p.area for p in parts if p is not hall and p.area > 2.5)
        else:
            hall = biggest(hall)
        return Cut(cost, [c for c in cells if c[1] is not None], hall)

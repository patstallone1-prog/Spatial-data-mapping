"""What stands in each room of a home, and where (docs/230-homes.md, "Furnishing").

Every piece keeps its own size and proportions. A room is laid out in groups, the way people place them: the group that
makes the room first (the seats round a table, the bed on its wall, the kitchen's run), tried in every place it could go
and put in the best one; then what goes with it; then the walls. Nothing stands in a way through, before a window it is
taller than, or where one could then not walk."""

from __future__ import annotations

import itertools
import math

from shapely.geometry import LineString, Point, Polygon, mapping
from shapely.ops import nearest_points, unary_union

from .household import EATS, SLEEPS
from .kitchen import breakfast, kitchen, laundry
from .looks import look_of
from .space import BY_ROLE, PIECES, Item, Space, apart, facing

WOODS = {"dining_table", "coffee_table", "side_table", "nightstand", "dresser", "wardrobe", "sideboard", "tv_stand", "bookshelf", "desk", "console_table", "bench"}


def size(key):
    return PIECES[key]["size"]


def wood(s, role, where=None, words=""):
    return s.choose(role, s.tone, where, 2.2, words)


# ---- small things -------------------------------------------------------------------------------------------------


def set_on(s, under, key, fx=0.0, fz=0.0, turn=0.0, role=None, sink=0.0):
    """A thing set down on another: ``fx``, ``fz`` from -1 to 1 over its top."""
    high, w, d = under.top
    sw, _, sd = size(key)
    lx, lz = fx * max(0, (w - sw) / 2 - 0.02), fz * max(0, (d - sd) / 2 - 0.02)
    it = Item(key, role or PIECES[key]["role"], under.world(lx, lz), under.rot + turn, under.elev + high - sink, under)
    if sw > w + 0.06 or sd > d + 0.08 or any(o.on is under and o.poly.buffer(0.012).intersects(it.poly) for o in s.items):
        return None
    return s.put(it)


def small(s, role, words="", where=None, tone=None):
    got = s.choose(role, tone, where, 0.6, words)
    return got[0] if got else None


def lamp_on(s, under, fx, words=""):
    key = small(s, "table_lamp", words, lambda p: p["size"][1] < 0.72 and p["size"][0] < 0.36)
    return set_on(s, under, key, fx, -0.1) if key else None


def dress(s, under, words, kinds=("vase", "plant_small", "bowl", "book", "tray", "candle", "radio", "book_row", "wicker"), most=2, lamp=True):
    """A lamp at one end and a thing or two beside it, never a row of them."""
    side = 1 if s.rand(words + "side") < 0.5 else -1
    if lamp and under.top[1] > 0.7:
        lamp_on(s, under, side * 0.82, words)
    pick = sorted(kinds, key=lambda k: s.rand(words + k))[:most]
    for k, kind in enumerate(pick):
        key = small(s, kind, words, lambda p: p["size"][1] < 0.45)
        if key:
            at = -side * (0.72 - 0.42 * k) if under.top[1] > 0.5 else 0
            it = set_on(s, under, key, at, 0.05 * (k - 0.5), (s.rand(words + kind + "turn") - 0.5) * 30)
            if it and kind == "book":  # a few lie on one another
                for n in range(1 + int(s.rand(words + "pile") * 3)):
                    s.put(Item(key, "book", it.at, it.rot + (s.rand(f"{words}{n}") - 0.5) * 26, it.elev + size(key)[1] * (n + 1), under, tags={"pile": True}))


def hang(s, wall, t, key, middle=1.52, role=None, low=None):
    """A picture, a mirror or a wall lamp, its middle at the eye's height."""
    w, h, d = size(key)
    if not any(p <= t - w / 2 and t + w / 2 <= q for p, q in wall.free(middle + h / 2, 0.04, middle - h / 2)):
        return None
    it = Item(key, role or PIECES[key]["role"], wall.at(t, d / 2 + 0.004), facing(wall.n), low if low is not None else middle - h / 2, "wall")
    if it.elev + h > s.high - 0.12 or any(o.poly.buffer(0.03).intersects(it.poly) and o.elev < it.elev + h + 0.04 and o.elev + o.size[1] > it.elev - 0.04 for o in s.items if not o.soft):
        return None
    s.hung[key] = s.hung.get(key, 0) + 1
    return s.put(it)


def behind(s, it, least=0.0):
    """The wall a piece has its back to, and where on it."""
    back = it.world(0, -it.size[2] / 2)
    for w in s.walls:
        off = (back[0] - w.a[0]) * w.n[0] + (back[1] - w.a[1]) * w.n[1]
        t = (back[0] - w.a[0]) * w.u[0] + (back[1] - w.a[1]) * w.u[1]
        if -0.05 < off < 0.3 and least <= t <= w.length - least and abs(math.cos(math.radians(it.rot - facing(w.n))) - 1) < 0.02:
            return w, t
    return None


def art_over(s, it, words="", wide=0.7, above=0.24, mirror=False):
    """A picture over a piece, two thirds as wide as it, or two side by side."""
    got = behind(s, it)
    if not got:
        return
    wall, t = got
    base = it.elev + it.size[1] + above
    room = min(s.high - 0.25, 2.3) - base
    role = "mirror" if mirror else "wall_art"
    tone = None if mirror else s.look["fabric"]
    keys = [k for k in s.choose(role, tone, None, 0.5, words) if size(k)[1] < room and size(k)[0] < it.size[0] * wide + 0.25]
    if not keys:
        return
    def middle(k):
        return max(1.5, base + size(k)[1] / 2) if it.size[1] < 1.1 else base + size(k)[1] / 2

    big = [k for k in keys if size(k)[0] > 0.66] or keys
    if it.size[0] > 1.75 and not mirror and s.rand(words + "pair") < 0.5:
        k = min(keys[:6], key=lambda k: abs(size(k)[0] - 0.56))
        other = next((q for q in keys if q != k and abs(size(q)[1] - size(k)[1]) < 0.12 and abs(size(q)[0] - size(k)[0]) < 0.15), k)
        gap = (size(k)[0] + size(other)[0]) / 4 + 0.05
        m = middle(max((k, other), key=lambda q: size(q)[1]))
        if hang(s, wall, t - gap, k, m):
            hang(s, wall, t + gap, other, m)
            return
    hang(s, wall, t, big[0], middle(big[0]))


def lights(s, key=None, at=None, low=2.08):
    """One lamp on the ceiling, hung no lower than a head, or over a table."""
    at = at or s.floor.representative_point().coords[0]
    keys = [key] if key else [k for k in s.choose("ceiling_lamp", None, None, 1, "room") + s.choose("pendant", None, None, 1, "room") if s.high - size(k)[1] >= low]
    if not keys:
        return None
    k = key if key else sorted(keys, key=lambda k: s.rand("lamp" + k))[0]
    stair = s.storey.get("stair")
    if stair is not None and stair.buffer(0.4).distance(Point(at)) < size(k)[0] / 2:  # not where somebody's head comes up the stairs
        free = s.floor.difference(stair.buffer(0.45 + size(k)[0] / 2))
        free = free if free.area > 0.5 else s.floor.difference(stair.buffer(0.05 + size(k)[0] / 2))
        if free.is_empty:
            return None
        at = nearest_points(free.buffer(-0.1) if not free.buffer(-0.1).is_empty else free, Point(at))[0].coords[0]
    return s.put(Item(k, "ceiling_lamp", at, 0.0, s.high - size(k)[1], "ceiling"))


def centre(s):
    c = s.floor.centroid
    return (c.x, c.y) if s.floor.buffer(-0.3).contains(c) else s.floor.representative_point().coords[0]


def rug_under(s, at, rot, wide, deep, words="", role="rug"):
    """The largest rug that fits the group and the floor, lying straight with it."""
    for k in s.choose(role, s.look["fabric"], lambda p: p["size"][0] <= wide + 0.3 and p["size"][2] <= deep + 0.5, 0.5, words)[:12]:
        for turn in (0, 90):
            it = Item(k, "rug", at, rot + turn, 0.0, None, soft=True)
            if s.floor.buffer(-0.04).contains(it.poly):
                s.hung[k] = s.hung.get(k, 0) + 1
                return s.put(it)
    return None


# ---- along the walls ----------------------------------------------------------------------------------------------


def best_place(s, key, score, high=None, front=0.0, pad=0.02, reach=True, role=None):
    """Where along the walls a piece stands best; ``score(wall, t, item)``: more is better, None: not there."""
    found = []
    for wall, t in s.places(key, high, 0.15, pad):
        it = s.against(wall, t, key, role)
        if not s.ok(it):
            continue
        c = score(wall, t, it)
        if c is not None:
            found.append((c, it))
    for _, it in sorted(found, key=lambda q: -q[0])[: 36 if s.room["kind"] in ("full_bathroom", "toilet", "kitchen") else 12]:
        if front:
            zone = it.rect(-0.05, front)
            if zone.intersection(s.floor).area < zone.area * 0.93 or any(o.poly.intersects(zone) for o in s.solid):
                continue
            if reach:
                it.tags["reach"] = [it.world(0, it.size[2] / 2 + 0.36)]
        if s.walks([it]):
            return s.put(it)
    return None


def corner(wall, t, w):
    """How near a corner a piece's side is: 0 in it."""
    return min(t - w / 2, wall.length - t - w / 2)


def in_corner(s, key, words="", avoid=()):
    """A plant, a lamp or a globe in the emptiest corner."""
    w, _, d = size(key)
    best = []
    ring = list(s.floor.exterior.coords)[:-1]
    for k, p in enumerate(ring):
        a, b = ring[k - 1], ring[(k + 1) % len(ring)]
        la, lb = math.dist(p, a), math.dist(p, b)
        if min(la, lb) < max(w, d) + 0.05:
            continue
        ua, ub = ((a[0] - p[0]) / la, (a[1] - p[1]) / la), ((b[0] - p[0]) / lb, (b[1] - p[1]) / lb)
        m = (ua[0] + ub[0], ua[1] + ub[1])
        r = max(w, d) / 2 + 0.05
        at = (p[0] + m[0] * r, p[1] + m[1] * r)
        it = Item(key, PIECES[key]["role"], at, facing((m[0] / (math.hypot(*m) or 1), m[1] / (math.hypot(*m) or 1))) if PIECES[key]["role"] != "floor_lamp" else 0.0)
        if not s.ok(it):
            continue
        light = min((Point(at).distance(LineString([q["a"], q["b"]])) for q in s.windows), default=4)
        near = min((it.poly.distance(o.poly) for o in s.solid), default=1)
        same = any(o.role == it.role and Point(o.at).distance(Point(at)) < 2 for o in s.items)
        best.append((light * (1 if it.role.startswith("plant") else 0.1) - min(near, 1) * 0.6 + same * 5 + s.rand(f"{words}{k}") * 0.6, k, it))
    for _, _, it in sorted(best, key=lambda q: q[:2]):
        if s.walks([it]):
            return s.put(it)
    return None


def shelf(s, words="", low=False, front=0.55, near=None, most=1, books=True):
    """Bookshelves, side by side when there are several."""
    done = 0
    linen = words in ("linen", "store") or not books  # piles and boxes in the laundry, books elsewhere
    had = [i for i in s.items if i.role == "bookshelf"]
    if not linen:  # a wall or two of them, never one at every turn
        most = min(most, max(1, round(s.floor.area / (3.6 if s.room["kind"] == "library" else 6.5))) - len(had))
    full = {"store"} if linen else {"books", "mixed"}
    keys = s.choose("bookshelf", s.look["wood"], lambda p: (p["size"][1] < 1.3) == low and p.get("filled") in full, 0.4, words)
    if not low and not linen and (own := next((PIECES[i.key].get("of") for i in had), None)):  # one make of them in a room
        keys = [k for k in keys if PIECES[k].get("of") == own] or keys
    if not keys:
        return 0
    row = [k for k in keys if PIECES[k]["of"] == PIECES[keys[0]]["of"]]
    prev = None
    for n in range(most):
        key = row[(len(had) + n) % len(row)]

        def score(wall, t, it, prev=prev):
            c = -0.5 * min(corner(wall, t, it.size[0]), 1.0) + s.rand(f"{words}{round(t, 1)}") * 0.1
            if prev is not None:
                gap = it.poly.distance(prev.poly)
                return 3 - gap * 4 if gap < 0.05 else None
            if near is not None:
                c -= 0.3 * Point(it.at).distance(Point(near))
            return c

        it = best_place(s, key, score, None, front, 0.0)
        if it is None:
            break
        prev, done = it, done + 1
    return done


def wall_piece(s, role, words="", top=True, front=0.5, where=None, art=True, prefer=None, mirror=False, lamp=True):
    """A sideboard, console or dresser at the middle of a bare wall, dressed, with a picture over it."""
    for key in wood(s, role, where, words)[:4]:
        def score(wall, t, it):
            free = next(((p, q) for p, q in wall.free(1.9) if p <= t <= q), (0, 0))
            c = -abs(t - (free[0] + free[1]) / 2) * 0.8 + min(free[1] - free[0], 3.5) * 0.25
            return c + (prefer(wall, t, it) if prefer else 0)

        it = best_place(s, key, score, None, front)
        if it:
            if top:
                dress(s, it, words or role, lamp=lamp)
            if art:
                art_over(s, it, words or role, mirror=mirror, above=0.5 if top and lamp else 0.28)
            return it
    return None


def pictures(s, most=2, words="", least=1.15):
    """Pictures on walls that are still bare: one in the middle of a short stretch, a row of one size along a long one. ``most``: no
    fewer than that where there is room, and more in a larger room: a wall of three metres with nothing on it looks unfinished."""
    spans = []
    for wall in s.walls:
        for p, q in wall.free(1.95, 0.08, 1.1):
            if q - p >= least:
                spans.append((q - p, wall, p, q))
    bare = sum(x[0] for x in spans)
    have = sum(1 for i in s.items if i.role == "wall_art")
    most = max(1, max(most, min(5, round(bare / 2.6), math.ceil(s.floor.area / 6))) - have)
    done = 0
    used = {i.key for i in s.items if i.role == "wall_art"}
    keys = [k for k in s.choose("wall_art", s.look["fabric"], lambda p: p["size"][0] > 0.4, 0.4, words) if k not in used]
    keys = [k for k in keys if not s.hung.get(k)] or keys[:3]  # (none twice in a home while there are others)
    for length, wall, p, q in sorted(spans, key=lambda t: -t[0]):
        n = 1 if length < 2.6 else 2 if length < 4.2 else 3 if length < 6 else 4
        first = None
        for m in range(n):
            if done >= most or not keys:
                return
            at, room = p + (q - p) * (m + 0.5) / n, (q - p) / n
            fits = [k for k in keys if size(k)[0] < room * 0.66 and (n == 1 or size(k)[0] < 1.0)]
            if first:  # (a row is of one size, as near as there is)
                fits.sort(key=lambda k: abs(size(k)[0] - size(first)[0]) + abs(size(k)[1] - size(first)[1]))
            near = [o for o in s.solid if o.size[1] > 1.1 and o.poly.distance(LineString([wall.at(p), wall.at(q)])) < 0.35]
            for key in fits[:3]:
                if any(abs((o.at[0] - wall.a[0]) * wall.u[0] + (o.at[1] - wall.a[1]) * wall.u[1] - at) < o.size[0] / 2 + size(key)[0] / 2 + 0.1 for o in near):
                    continue
                if hang(s, wall, at, key):
                    keys.remove(key)
                    first, done = first or key, done + 1
                    break


# ---- rooms --------------------------------------------------------------------------------------------------------


def enrich(s):
    """A room that still looks bare gets another piece or two along its walls, until three tenths of its floor are furnished."""
    if s.room["kind"] in ("hallway", "closet", "storage", "garage", "full_bathroom", "toilet", "utility", "kitchen", "dressing") or s.floor.area < 7:
        return
    share = lambda: sum(o.poly.area for o in s.solid) / s.floor.area  # noqa: E731
    sleeps = s.room["kind"] in ("bedroom", "primary_bedroom")
    steps = ["chair", "shelf", "console", "bench", "low", "chair2", "side", "plant", "shelf2"] if not sleeps else ["chair", "bench", "low", "console", "plant", "side"]
    for step in sorted(steps, key=lambda k: s.rand("more" + k)):
        if share() > 0.3:
            return
        if step.startswith("chair"):
            key = s.choose("armchair", s.look["deep"], lambda p: p["size"][0] < 0.9, 0.3, "more")[0]
            it = in_corner(s, key, step)
            if it:
                for k in s.choose("floor_lamp", None, lambda p: p["size"][0] < 0.45)[:2]:
                    if any(s.try_put(Item(k, "floor_lamp", it.world(e * (it.size[0] / 2 + size(k)[0] / 2 + 0.05), -0.15), it.rot)) for e in (1, -1)):
                        break
        elif step.startswith("shelf"):
            shelf(s, step + "more", most=2)
        elif step == "plant":
            plant(s, "more")
        elif step == "side":
            wall_piece(s, "sideboard", "more")
        elif step == "low":
            shelf(s, "morelow", low=True, most=1)
        elif step == "console":
            wall_piece(s, "console_table", "more", where=lambda p: p["size"][2] < 0.45)
        elif step == "bench":
            for k in s.choose("bench", s.look["fabric"], lambda p: p["size"][0] < 1.3)[:2]:
                if best_place(s, k, lambda w, t, it: -min((Point(it.at).distance(LineString([q["a"], q["b"]])) for q in s.windows), default=0), None, 0.5):
                    break


def seat_reach(it, far=0.42):
    return [it.world(0, it.size[2] / 2 + far)]


def seating(s, big=False, tv=True):
    """Sofa, low table, chairs and a screen: the group that makes a living room."""
    area = s.floor.area
    upholstery = s.look["fabric"]
    sofas = s.choose("sofa", upholstery, lambda p: p["size"][0] < (2.0 if area < 15 else 2.45 if area < 24 else 2.8), 0.35)
    if big or (area > 27 and s.rand("sectional") < 0.35):
        sofas = s.choose("sectional", upholstery, lambda p: p["size"][0] < 3.0, 0.35)[:2] + sofas
    stands = wood(s, "tv_stand", lambda p: p["size"][0] < (1.65 if area < 20 else 2.0)) if tv else [None]
    best = None
    sofa_keys = sofas[:3] + sorted(sofas, key=lambda k: size(k)[0])[:1]
    for (rank, sk), stand in itertools.product(enumerate(sofa_keys), stands[:2]):
        sw, _, sd = size(sk)
        need = size(stand)[2] if stand else 0.0
        for wall in s.walls:
            if wall.length < 1.5:
                continue
            for t in [wall.length * k / 14 for k in range(1, 14)] + [wall.length / 2]:
                far = s.depth(wall, t)
                if far < 2.55 + need * 0.3:
                    continue
                screen = s.against(wall, t, stand) if stand else None
                if screen is not None:
                    high = 1.5
                    if not any(p <= t - size(stand)[0] / 2 and t + size(stand)[0] / 2 <= q for p, q in wall.free(size(stand)[1])) or not s.ok(screen):
                        continue
                    glare = 0 if any(p <= t - 0.6 and t + 0.6 <= q for p, q in wall.free(high)) else 2.6
                elif not any(p <= t - 0.6 and t + 0.6 <= q for p, q in wall.free(1.4)):
                    continue
                else:
                    glare = 0
                for back in {round(far - 0.03, 2), *(round(v, 2) for v in (3.2, 3.6, 4.0) if v < far - 0.95)}:
                    if not 2.5 + need * 0.3 <= back <= 5.0:
                        continue
                    sofa = Item(sk, "sofa", wall.at(t, back - sd / 2), facing((-wall.n[0], -wall.n[1])), need=True)
                    if not s.ok(sofa):
                        continue
                    against = back > far - 0.1
                    sill = 0.0
                    if against:
                        got = behind(s, sofa)
                        if got and not any(p <= got[1] - 0.5 and got[1] + 0.5 <= q for p, q in got[0].free(size(sk)[1] - 0.03)):
                            sill = 1.5
                    gap = back - sd - need
                    c = -glare - sill - rank * 0.35 - abs(gap - 2.0) * 0.55 + (0.9 if against else -0.35 if area > 26 else -1.6) - abs(t - wall.length / 2) * 0.35
                    c += min(sw, 2.3) * 0.5 - (0.5 if gap < 1.35 else 0)
                    for o in s.ways:  # nobody sits with their back to the door
                        x, y = o["mid"][0] - sofa.at[0], o["mid"][1] - sofa.at[1]
                        if x * wall.n[0] + y * wall.n[1] > sd / 2 and not against:
                            c -= 1.3 if o["width"] < 1.5 else 0.5
                    if area > 22:  # a large room is furnished from its middle
                        c -= 0.3 * Point(wall.at(t, back / 2)).distance(s.floor.centroid)
                    if best is None or c > best[0]:
                        sofa.tags["reach"] = []
                        if s.walks([x for x in (screen, sofa) if x]):
                            best = (c, sofa, screen, wall, t, gap)
    if best is None:
        # no room for a screen over against it: a sofa on the best wall
        for sk in sorted(sofas, key=lambda k: size(k)[0])[:4]:
            it = best_place(s, sk, lambda w, t, it: -abs(t - w.length / 2), None, 0.75)
            if it:
                break
        else:
            return None
        sofa, screen, gap = it, None, 2.2
        put_table(s, sofa, gap)
        finish_seating(s, sofa, None, gap)
        return sofa
    _, sofa, screen, _, _, gap = best
    s.put(*[x for x in (sofa, screen) if x])
    if screen:
        s.tone = PIECES[screen.key]["color"]
    if screen:
        wide = [k for k in s.choose("television", None, lambda p: p["size"][0] <= screen.size[0] - 0.1)]
        key = max(wide, key=lambda k: size(k)[0], default=None)
        if key:
            set_on(s, screen, key, 0, -0.3)
        side = 1 if s.rand("tvside") < 0.5 else -1
        k = small(s, "plant_small" if s.rand("tvthing") < 0.5 else "vase", "tv")
        if k:
            set_on(s, screen, k, side * 0.95, 0)
    put_table(s, sofa, gap)
    finish_seating(s, sofa, screen, gap)
    return sofa


def put_table(s, sofa, gap):
    deep = max(0.42, gap - 0.42 - 0.7)
    long_ = "sectional" not in PIECES[sofa.key]["role"]
    for key in wood(s, "coffee_table", lambda p: p["size"][2] <= deep + 0.05 and p["size"][0] < sofa.size[0] * 0.75)[:5]:
        front = sofa.size[2] / 2 + 0.42 if long_ else 0.25
        t = Item(key, "coffee_table", sofa.world(0 if long_ else 0.15 * (1 if s.rand("x") < 0.5 else -1), front + size(key)[2] / 2), sofa.rot)
        if s.ok(t) and s.walks([t]):
            s.put(t)
            for n, kind in enumerate(sorted(("book", "bowl", "tray", "plant_small", "vase"), key=lambda k: s.rand("ct" + k))[:2]):
                k = small(s, kind, "ct", lambda p: p["size"][1] < 0.34 and p["size"][0] < 0.58)
                if k:
                    set_on(s, t, k, (-0.5, 0.5)[n], 0.1 * (n - 0.5), 12 * (s.rand("ctt" + kind) - 0.5))
            return t
    return None


def finish_seating(s, sofa, screen, gap):
    mid = sofa.world(0, sofa.size[2] / 2 + min(gap, 2.4) / 2 - 0.25)
    rug_under(s, mid, sofa.rot, sofa.size[0] + 0.6, min(gap + 0.9, 2.6), "living")
    chairs = s.choose("armchair", s.look["deep"] if s.rand("bold") < 0.35 else s.look["fabric"], None, 0.35)
    key = chairs[0]
    put = 0
    want = 2 if s.floor.area > 17 else 1
    cw, _, _cd = size(key)
    for side in ((1, -1) if s.rand("chair") < 0.5 else (-1, 1)):
        if put >= want:
            break
        for off, turn, dz in ((0.62, 78, 0.95), (0.5, 90, 1.05), (0.7, 65, 1.2), (0.35, 90, 1.35), (0.9, 60, 1.0), (0.3, 140, gap - 0.1)):
            x = side * (sofa.size[0] / 2 + off - cw * 0.25)
            it = Item(key, "armchair", sofa.world(x, sofa.size[2] / 2 + dz), sofa.rot + side * turn)
            if s.ok(it, 0.06) and s.walks([it]):
                s.put(it)
                put += 1
                break
    # a small table by the sofa with a lamp on it, else a lamp on the floor
    lit = False
    for side in ((1, -1) if s.rand("end") < 0.5 else (-1, 1)):
        for key in wood(s, "side_table", lambda p: p["size"][1] < 0.68)[:3]:
            it = Item(key, "side_table", sofa.world(side * (sofa.size[0] / 2 + size(key)[0] / 2 + 0.05), -sofa.size[2] / 2 + size(key)[2] / 2 + 0.08), sofa.rot)
            if s.ok(it) and s.walks([it]):
                s.put(it)
                lamp = small(s, "table_lamp", "living", lambda p, it=it: p["size"][0] < it.top[1] - 0.02)
                lit = bool(lamp and not lit and set_on(s, it, lamp, 0, 0)) or lit
                break
    for k in s.choose("floor_lamp", None, lambda p: p["size"][2] < 0.8, 1, "living")[:3] if not lit or s.floor.area > 20 else []:
        placed = False
        for side in (1, -1):
            it = Item(k, "floor_lamp", sofa.world(side * (sofa.size[0] / 2 + size(k)[0] / 2 + 0.08), -sofa.size[2] / 2 + size(k)[2] / 2 + 0.05), sofa.rot)
            if s.ok(it) and s.walks([it]):
                s.put(it)
                placed = True
                break
        if placed or in_corner(s, k, "lamp"):
            break
    # cushions, one each end
    cushions = s.choose("cushion", s.look["deep"], lambda p: p["size"][1] > 0.35, 0.3)
    seat = PIECES[sofa.key].get("top")
    if PIECES[sofa.key]["role"] == "sofa" and PIECES[sofa.key]["source"] == "abo" and seat and seat[0] < 0.62:
        for n, side in enumerate((-1, 1)[: 1 + (s.rand("cush") < 0.6)]):
            k = cushions[n % 2]
            s.put(Item(k, "cushion", sofa.world(side * (sofa.size[0] / 2 - 0.44), -sofa.size[2] / 2 + 0.38), sofa.rot - side * 14, seat[0] - 0.02, sofa, tags={"lean": True}))
    if behind(s, sofa):
        art_over(s, sofa, "sofa", 0.75)


def bed_in(s):
    """A bed in the room one lives in: in a corner, one long side free."""
    far = [i for i in s.solid if i.role in ("cooker", "kitchen_sink", "refrigerator")]
    for key in sorted(s.choose("bed", s.look["wood"], lambda p: p["size"][0] < 1.75 and p["size"][2] < 2.45, 0.4), key=lambda k: size(k)[0])[:4] + sorted(s.choose("single_bed", None, lambda p: p["size"][0] < p["size"][2]), key=lambda k: size(k)[1])[:3]:
        def score(w, t, it):
            free = [s.ok(Item(None, "x", it.world(e * (it.size[0] / 2 + 0.34), 0.1), it.rot, size=(0.6, 1, it.size[2] - 0.4)), keep=False) for e in (1, -1)]
            away = min((it.poly.distance(i.poly) for i in far), default=2.0)
            return None if not any(free) or away < 0.5 else min(away, 3.0) - corner(w, t, it.size[0])

        bed = best_place(s, key, score, min(1.1, size(key)[1] - 0.06), 0.45)  # (a low one may stand under a window)
        if bed:
            for table in wood(s, "nightstand")[:2]:
                tw = size(table)[0]
                stand = next((t for e in (1, -1) if s.try_put(t := Item(table, "nightstand", bed.world(e * (bed.size[0] / 2 + tw / 2 + 0.05), -bed.size[2] / 2 + size(table)[2] / 2), bed.rot))), None)
                if stand:
                    lamp = small(s, "table_lamp", "bedside")
                    set_on(s, stand, lamp) if lamp else None
                    break
            dress_bed(s, bed)
            return bed
    return None


def eats(s):
    """Whether a household has somewhere else to sit down and eat."""
    mine = [r for r in s.storey["rooms"] if r.get("unit") == s.room.get("unit") and r is not s.room]
    if any(i.role in EATS for i in s.items) or (s.room.get("unit") is None and not s.room.get("also") and not any(r["kind"] == "kitchen" for r in mine)):
        return True  # (on a floor without a kitchen one sits, and eats upstairs)
    return any(r["kind"] == "dining" or (r["kind"] == "kitchen" and r["poly"].area > 11.5) for r in mine)


def one_room(s, also):
    """A room in which one cooks or sleeps too."""
    first = s.kept()
    for order in (("kitchen", "bed"), ("bed", "kitchen")):  # whichever leaves room for the other
        for what in order:
            if what in also:
                kitchen(s, short=True) if what == "kitchen" else bed_in(s)
        roles = {i.role for i in s.items}
        if ("kitchen" not in also or {"cooker", "kitchen_sink", "refrigerator"} <= roles) and ("bed" not in also or roles & SLEEPS):
            break
        if order[0] == "kitchen" and len(also) > 1:
            s.back(first)
    def sits():
        seating(s, tv=True)
        if not any(i.role in ("sofa", "sectional") for i in s.items):
            reading(s, True)

    table = "kitchen" in also or not eats(s)
    before = s.kept()
    sits()
    if table and not breakfast(s) and not bistro(s):  # the table first, if something to sit on still fits then
        so_far = s.kept()
        s.back(before)
        if breakfast(s) or bistro(s):
            sits()
        if not any(i.role in EATS for i in s.items) or not any(i.role in ("sofa", "sectional", "armchair") for i in s.items):
            s.back(so_far)
    if "bed" in also:
        for key in wood(s, "wardrobe")[:3]:
            if best_place(s, key, lambda w, t, it: -corner(w, t, it.size[0]), None, 0.6):
                break
    shelf(s, "living", most=1)
    plant(s)
    pictures(s, 2, "living")
    lights(s, at=centre(s))


def living(s):
    if s.room.get("also"):
        return one_room(s, s.room["also"])
    area = s.floor.area
    seating(s, big=s.room["kind"] in ("family", "media"), tv=True)
    if s.room["kind"] == "living" and s.rand("piano") < 0.16 and area > 24:
        best_place(s, small(s, "piano"), lambda w, t, it: -corner(w, t, it.size[0]), None, 0.8)
    if area > 26:
        zones(s, "living")
    if area > 15 and not eats(s) and not any(r["kind"] in ("living", "family") and r.get("unit") == s.room.get("unit") and r["poly"].area > s.room["poly"].area for r in s.storey["rooms"] if r is not s.room):
        breakfast(s)
    if s.rand("shelf") < 0.7:
        shelf(s, "living", low=s.rand("low") < 0.3, most=2 if area > 20 else 1)
    if area > 19:
        wall_piece(s, "console_table" if s.rand("con") < 0.5 else "sideboard", "livingwall", prefer=lambda w, t, it: min((it.poly.distance(o.poly) for o in s.solid), default=2) * 0.2)
    plant(s)
    if area > 15:
        plant(s, "second")
    pictures(s, 1 + (area > 20), "living")
    if s.high > 2.55:
        lights(s, at=centre(s))


def pair(s, at, rot, words):
    """Two chairs with a small table between them on a rug, as one thing."""
    key = s.choose("armchair", s.look["deep"], None, 0.3, words)[0]
    side = wood(s, "side_table", lambda p: p["size"][1] < 0.66 and p["size"][0] < 0.55, words)[0]
    gap = size(side)[0] / 2 + size(key)[0] / 2 + 0.07
    hub = Item(None, "x", at, rot, size=(0.1, 0.1, 0.1))
    return [Item(key, "armchair", hub.world(-gap, 0), rot - 14), Item(side, "side_table", at, rot), Item(key, "armchair", hub.world(gap, 0), rot + 14)], hub


def zones(s, words, most=2):
    """An empty part of a large room gets a purpose of its own: two chairs to read in, a table to play at, a desk."""
    kinds = ["pair", "table", "pair"] if s.rand(words + "zone") < 0.6 else ["table", "pair", "table"]
    if s.room["kind"] in ("primary_bedroom", "bedroom"):
        kinds = ["pair"]
    if s.room["kind"] in ("office", "library", "studio") or any(r["kind"] == "dining" and r.get("unit") == s.room.get("unit") for r in s.storey["rooms"]):
        kinds = [k for k in kinds if k != "table"]
    for n, kind in enumerate(kinds[:most]):
        pts = [Point(x, y) for x, y, yes in zip(s.X.ravel()[::9], s.Y.ravel()[::9], s.open.ravel()[::9], strict=True) if yes]
        room = sorted(((min([s.floor.exterior.distance(p), *[o.poly.distance(p) for o in s.solid], 3 if s.keep.is_empty else s.keep.distance(p) + 0.45]), k) for k, p in enumerate(pts)), reverse=True)
        if not room or room[0][0] < 1.0:
            return
        for _, k in room[:: max(1, len(room) // 60)][:12]:
            p = pts[k]
            light = min((LineString([q["a"], q["b"]]) for q in s.windows), key=p.distance, default=None)
            base = facing(max(s.walls, key=lambda w: w.length).n)
            if kind == "pair":
                away = (s.floor.centroid.x - p.x, s.floor.centroid.y - p.y)
                turn = base + round((facing(away) - base) / 90) * 90 if math.hypot(*away) > 0.2 else base
                for turn in (turn, turn + 90, turn - 90):  # noqa: B020
                    group, hub = pair(s, (p.x, p.y), turn, f"{words}{n}")
                    if all(s.ok(i, 0.0) and all(o.poly.distance(i.poly) > 0.55 for o in s.solid) for i in group):
                        break
            else:
                key = next(q for q in wood(s, "dining_table", lambda q: abs(q["size"][0] - q["size"][2]) < 0.05 and q["size"][0] < 1.25, words))
                chair = s.choose("dining_chair", s.tone, None, 0.6, words)[0]
                t = Item(key, "dining_table", (p.x, p.y), base)
                group = [t, *[Item(chair, "dining_chair", t.world(-math.sin(math.radians(a)) * (size(key)[0] / 2 + size(chair)[2] / 2 - 0.16), math.cos(math.radians(a)) * (size(key)[0] / 2 + size(chair)[2] / 2 - 0.16)), base + a + 180) for a in (0, 90, 180, 270)]]
                hub = t
            del light
            if not all(s.ok(i, 0.0) and all(o.poly.distance(i.poly) > 0.55 for o in s.solid) for i in group) or not s.walks(group):
                continue
            s.put(*group)
            rug_under(s, hub.world(0, 0.2 if kind == "pair" else 0), hub.rot, 2.9, 2.5, f"{words}{n}")
            if kind == "pair":
                lamp = small(s, "table_lamp", words, lambda q, w=group[1].top[1]: q["size"][0] < w - 0.03)
                set_on(s, group[1], lamp) if lamp else None
            else:
                set_on(s, hub, small(s, "bowl", words), 0, 0)
            break
        else:
            return


def reading(s, yes):
    """A chair by itself with a lamp and a small table, where there is room for another corner."""
    if not yes:
        return
    key = s.choose("armchair", s.look["deep"], None, 0.2, "reading")[0]
    before = len(s.items)
    it = in_corner(s, key, "reading")
    if not it:  # along a wall then, the narrowest there is
        slim = sorted(s.choose("armchair", s.look["deep"]), key=lambda k: size(k)[0])[:3]
        it = next((i for k in slim if (i := best_place(s, k, lambda w, t, i: -corner(w, t, i.size[0]), None, 0.45))), None)
    if it and len(s.items) > before:
        for k in s.choose("floor_lamp", None, lambda p: p["size"][0] < 0.45)[:2]:
            lamp = Item(k, "floor_lamp", it.world(it.size[0] / 2 + size(k)[0] / 2 + 0.06, -0.1), it.rot)
            if s.try_put(lamp):
                break
    return it


def plant(s, words="", key=None):
    return in_corner(s, key or s.choose("plant", None, None, 1, words + s.room["id"])[0], "plant" + words)


def dining(s, seats=None):
    """Table and chairs in the middle of the floor, a lamp over them; the sideboard on the wall."""
    area = s.floor.area
    tables = wood(s, "dining_table")
    want = 2.0 if area > 20 else 1.6 if area > 13 else 1.3 if area > 10 else 1.0
    liked = {k: n / len(tables) for n, k in enumerate(tables)}
    tables.sort(key=lambda k: abs(max(size(k)[0], size(k)[2]) - want) + 0.4 * liked[k])
    chair = wood(s, "dining_chair")[int(s.rand("dch") * 3)]
    _cw, _, cd = size(chair)
    c = s.floor.centroid
    base = facing(max(s.walls, key=lambda w: w.length).n) if s.walls else 0
    best = None
    for rank, key in enumerate(tables[:5]):
        w, _, d = size(key)
        for turn in (0, 90):
            for dx in (-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9):
                for dz in (-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9):
                    t = Item(key, "dining_table", (c.x + dx, c.y + dz), base + turn, need=True)
                    if not s.ok(t):
                        continue
                    ring = t.rect(0.72)
                    lost = 1 - ring.intersection(s.floor).area / ring.area
                    hit = sum(1 for o in s.solid if o.poly.intersects(ring))
                    far = math.hypot(dx, dz)
                    score = -rank * 0.5 - lost * 9 - hit * 2 - far * 0.5
                    if best is None or score > best[0]:
                        best = (score, t)
        if best and best[0] > -0.6 - rank * 0.5:
            break
    if not best or not s.walks([best[1]]):
        return None
    table = s.put(best[1])
    w, _, d = table.size
    places = []
    per = 1 if w < 1.25 else 2 if w < 1.95 else 3
    for side in (1, -1):
        for k in range(per):
            places.append(((k - (per - 1) / 2) * min(0.66, w / per), side * (d / 2 + cd / 2 - 0.2), 180 if side > 0 else 0))
    for side in (1, -1) if w > 1.3 or abs(w - d) < 0.1 else ():
        places.append((side * (w / 2 + cd / 2 - 0.2), 0, 90 if side > 0 else -90))
    put = 0
    for lx, lz, turn in places:
        it = Item(chair, "dining_chair", table.world(lx, lz), table.rot + turn)
        room = it.rect(-0.02, 0)
        if s.floor.contains(room) and not s.keep.intersects(room) and not any(o is not table and o.poly.intersects(room) for o in s.solid) and s.walks([it]):
            s.put(it)
            put += 1
    rug_under(s, table.at, table.rot, w + 1.3, d + 1.3, "dining") if s.rand("drug") < 0.55 else None
    k = small(s, "bowl" if s.rand("dt") < 0.4 else "vase", "dining")
    set_on(s, table, k, 0, 0)
    if s.rand("laid") < 0.55:
        lay_table(s, table)
    low = table.size[1] + 0.72
    lamps = [q for q in s.choose("ceiling_lamp", None, lambda p: p["size"][1] > 0.6 and p["size"][0] < 0.95, 1, "dining") + s.choose("pendant", None) if s.high - size(q)[1] >= low]
    if lamps:
        lights(s, lamps[0], table.at, low)
    return table


def lay_table(s, table):
    """A plate before each chair, a mug beside some."""
    for n, chair in enumerate([i for i in s.items if i.role == "dining_chair" and i.poly.distance(table.poly) < 0.25]):
        dx, dz = table.at[0] - chair.at[0], table.at[1] - chair.at[1]
        r = math.radians(table.rot)
        lx, lz = dx * -math.cos(r) + dz * -math.sin(r), dx * math.sin(r) - dz * math.cos(r)
        _, w, d = table.top
        fx, fz = max(-1, min(1, lx / (w / 2))), max(-1, min(1, lz / (d / 2)))
        if abs(lz) / d > abs(lx) / w:
            fz = math.copysign(0.86, lz)
        else:
            fx = math.copysign(0.9, lx)
        set_on(s, table, "objaverse:1ca4e736a7184b628544f07f7d614971", fx, fz, chair.rot - table.rot)
        if s.rand(f"mug{n}") < 0.5:
            side = 0.2 / (w / 2)
            set_on(s, table, "objaverse:5f5ccee1514c440887c072fae8e0d699", min(0.95, fx + side), fz * 0.72, 40)


def dining_room(s):
    dining(s)
    wall_piece(s, "sideboard", "dining", mirror=s.rand("dm") < 0.35)
    if s.floor.area > 15 and s.rand("bar") < 0.5:
        best_place(s, small(s, "bar_cart"), lambda w, t, it: -corner(w, t, it.size[0]), None, 0.4)
    plant(s, "dining")
    pictures(s, 2, "dining")


def bedroom(s):
    """The bed with its head on the quietest wall, a table each side; the rest along the walls."""
    _kind, use = s.room["kind"], s.room.get("use")
    child = use == "child"
    area = s.floor.area
    roomy = s.choose("bed", s.look["wood"], lambda p: p["size"][0] < (1.75 if area < 15 else 2.1) and p["size"][2] < 2.45, 0.4)
    beds = s.choose("single_bed", None, None, 1) if child else roomy[:4] + sorted(roomy, key=lambda k: size(k)[0])[:2] + s.choose("single_bed", None, lambda p: p["size"][0] < 1.3)
    table = wood(s, "nightstand")[0]
    tw = size(table)[0]
    best = None
    for rank, key in enumerate(beds):
        long_ = size(key)[2] < size(key)[0]  # a bunk or a daybed lies along the wall
        for wall, t in s.places(key, 1.1 if not long_ else 1.0, 0.15):
            it = s.against(wall, t, key)
            if not s.ok(it):
                continue
            w = it.size[0]
            sides = [s.ok(Item(None, "x", it.world(e * (w / 2 + 0.36), 0), it.rot, size=(0.62, 1, it.size[2] - 0.3)), keep=False) for e in (1, -1)]
            tables = [s.ok(Item(table, "nightstand", it.world(e * (w / 2 + tw / 2 + 0.05), -it.size[2] / 2 + size(table)[2] / 2), it.rot)) for e in (1, -1)]
            foot = it.rect(-0.1, 0.72)
            blocked = 1 - foot.intersection(s.floor).area / foot.area
            door = min((Point(it.at).distance(Point(o["mid"])) for o in s.ways), default=3)
            sees = sum(1 for o in s.ways if abs((o["mid"][0] - wall.a[0]) * wall.n[0] + (o["mid"][1] - wall.a[1]) * wall.n[1]) > 0.6)
            under = not any(p <= t - w / 2 and t + w / 2 <= q for p, q in wall.free(1.7))
            centred = abs(t - wall.length / 2)
            score = -rank * 0.55 + (sum(sides) * 1.3 if not child and w > 1.3 else (1.3 if any(sides) else -3)) + sum(tables) * 0.7 * (not child) - blocked * 7 + min(door, 3) * 0.35 + sees * 0.3 - under * 1.2 - centred * 0.25
            if child:
                score -= min(corner(wall, t, w), 1) * 1.2
            if best is None or score > best[0]:
                it.tags["reach"] = [it.world(e * (w / 2 + 0.33), 0.2) for e, open_ in zip((1, -1), sides, strict=True) if open_][:1]
                if s.walks([it]):
                    best = (score, it, tables)
        if best and best[0] > 3.2 - rank * 0.55 and rank < 3:
            break
    if not best:  # no wall with room on both sides: in a corner, as in any small bedroom
        if not bed_in(s):
            return sitting(s)
        for key in sorted(wood(s, "wardrobe"), key=lambda k: size(k)[0])[:3]:
            if best_place(s, key, lambda w, t, it: -corner(w, t, it.size[0]), None, 0.6):
                break
        plant(s, "bed")
        pictures(s, 2, "bed")
        return lights(s, at=centre(s))
    _, bed, tables = best
    s.put(bed)
    if apart(PIECES[bed.key]["color"], "#ffffff") > 0.35:
        s.tone = PIECES[bed.key]["color"]
    table = min(wood(s, "nightstand")[:3], key=lambda k: abs(size(k)[0] - tw))
    tw = size(table)[0]
    if not child:
        for e, yes in zip((1, -1), tables, strict=True):
            if yes:
                it = s.try_put(Item(table, "nightstand", bed.world(e * (bed.size[0] / 2 + tw / 2 + 0.05), -bed.size[2] / 2 + size(table)[2] / 2), bed.rot))
                if it:
                    lamp = small(s, "table_lamp", "bed", lambda p: p["size"][0] < 0.36 and p["size"][1] < 0.66)
                    set_on(s, it, lamp, 0, -0.4)
                    if s.rand(f"book{e}") < 0.5:
                        set_on(s, it, small(s, "book"), 0.1 * e, 1, 20 * e)
        rug_under(s, bed.world(0, 0.45), bed.rot, bed.size[0] + 1.3, bed.size[2] + 0.2, "bed")
    else:
        rug_under(s, centre(s), bed.rot, 2.6, 1.8, "child")
    dress_bed(s, bed)
    got = behind(s, bed)
    if got and bed.size[1] < 1.6 and not child:
        art_over(s, bed, "bed", 0.6, 0.18)
    opposite = lambda w, t, it: 0.6 if w.n[0] * math.sin(-math.radians(bed.rot)) + w.n[1] * math.cos(math.radians(bed.rot)) < -0.9 else 0.0  # noqa: E731
    ward = lambda p: p["size"][0] < (1.35 if area < 17 else 1.9)  # noqa: E731
    if not s.room.get("closet"):
        for key in wood(s, "wardrobe", ward, "bed")[:3] + sorted(wood(s, "wardrobe"), key=lambda k: size(k)[0])[:1]:
            if best_place(s, key, lambda w, t, it: -1.2 * min(corner(w, t, it.size[0]), 1.2) - 0.25 * (Point(it.at).distance(Point(bed.at)) < 1.8), None, 0.7):
                break
    if child:
        for role, front in (("kids_desk", 0.6), ("toy_box", 0.45)):
            it = best_place(s, small(s, role), lambda w, t, it: -corner(w, t, it.size[0]) - 0.2 * it.poly.distance(LineString([bed.at, bed.world(0, 1)])) * 0, None, front)
            if it and role == "kids_desk":
                s.try_put(Item(small(s, "kids_chair"), "kids_chair", it.world(0, it.size[2] / 2 + 0.16), it.rot + 180))
                lamp = small(s, "desk_lamp", "kid", lambda p: p["size"][0] < 0.2 and p["size"][2] < 0.34)
                set_on(s, it, lamp, -0.9, -0.4) if lamp else None
            elif it:
                set_on(s, it, small(s, "teddy_bear"), 0.3, 0)
        shelf(s, "child", low=True, front=0.5)
        if s.floor.area > 13:
            in_corner(s, small(s, "bean_bag"), "bean")
    else:
        wall_piece(s, "dresser", "bed", prefer=opposite, mirror=s.rand("bm") < 0.5, where=lambda p: p["size"][1] < 1.0)
        foot = Item(None, "x", bed.world(0, bed.size[2] / 2 + 0.4), bed.rot, size=(1.2, 1, 0.9))
        if area > 18 and s.ok(foot):
            for k in s.choose("bench", s.look["fabric"], lambda p: p["size"][0] < bed.size[0] - 0.1)[:2]:
                if s.try_put(Item(k, "bench", bed.world(0, bed.size[2] / 2 + size(k)[2] / 2 + 0.06), bed.rot)):
                    break
        if area > 20:
            zones(s, "bed", 1)
        elif area > 14:
            desk(s, small_=True) if s.rand("desk") < 0.4 else None
        t = next((i for i in s.items if i.role == "nightstand"), None)
        if t and s.rand("alarm") < 0.6:
            set_on(s, t, "alarm_clock_01", 0.7, 0.7)
        if s.rand("fm") < 0.5:
            best_place(s, small(s, "floor_mirror"), lambda w, t, it: -corner(w, t, it.size[0]) * 0.3, None, 0.6)
    plant(s, "bed")
    pictures(s, 2 if area > 14 else 1, "bed")
    lights(s, at=centre(s))


def dress_bed(s, bed):
    """A throw over the foot of the bed, and a cushion or two on the pillows."""
    top = PIECES[bed.key]["top"]
    if not top or PIECES[bed.key]["size"][0] > PIECES[bed.key]["size"][2]:
        return
    cloth = s.choose("throw", s.look["fabric"] if s.rand("throwtone") < 0.5 else s.look["deep"], None, 0.5)[0].rsplit("_", 1)[0]
    # (the narrowest that goes round the bedding as wide as it is there, or the bed comes through its ends)
    span = PIECES[bed.key].get("span", top[1])
    wide = min((k for k in BY_ROLE["throw"] if k.startswith(cloth + "_") and size(k)[0] - 0.055 >= span), key=lambda k: size(k)[0], default=None)
    if wide and size(wide)[0] - span < 0.24:
        s.put(Item(wide, "throw", bed.world(0, bed.size[2] / 2 - 0.62), bed.rot, PIECES[bed.key].get("foot", top[0]) - PIECES[wide]["drop"] + 0.002, bed, tags={"lie": True}))
    if top[1] <= 1.3:
        key = s.choose("cushion", s.look["fabric"], lambda p: p["size"][1] > 0.35 and p["size"][0] < 0.56, 0.5, "bed")[0]
        s.put(Item(key, "cushion", bed.world(0, -bed.size[2] / 2 + 0.36), bed.rot, top[0] + 0.03, bed, tags={"lean": True}))
    if top[1] > 1.3:
        for n, side in enumerate((-1, 1)[: 1 + (s.rand("bedcushion") < 0.7)]):
            key = s.choose("cushion", s.look["fabric"], lambda p: p["size"][1] > 0.35, 0.5, "bed")[n % 2]
            s.put(Item(key, "cushion", bed.world(side * top[1] * 0.2, -bed.size[2] / 2 + 0.52), bed.rot, top[0] + 0.03, bed, tags={"lean": True}))


def sitting(s):
    """A room too small for a bed or a sofa: a chair, a table, a shelf."""
    shelf(s, "sit")
    for key in s.choose("armchair", s.look["fabric"])[:3]:
        if in_corner(s, key, "sit"):
            break
    plant(s, "sit")
    pictures(s, 1, "sit")
    lights(s, at=centre(s))


def desk(s, small_=False, front=0.95):
    """A desk, its chair drawn up to it: by the window, or on a wall."""
    chair = s.choose("office_chair", None, None, 1)[0]

    def seat_at(it):
        return Item(chair, "office_chair", it.world(0.05, it.size[2] / 2 + size(chair)[2] / 2 - 0.12), it.rot + 180 + 12 * (s.rand("swivel") - 0.5))

    for key in wood(s, "desk", lambda p: p["size"][0] < (1.4 if small_ else 1.7))[:4]:
        def score(wall, t, it):
            seat = seat_at(it)
            if not s.floor.contains(seat.poly) or any(o.poly.intersects(seat.poly) for o in s.solid) or s.keep.intersects(seat.poly):
                return None
            mid = Point(it.at)
            window = min((mid.distance(LineString([q["a"], q["b"]])) for q in s.windows), default=3)
            return -0.4 * min(window, 3) - 0.2 * corner(wall, t, it.size[0])

        before = s.kept()
        it = best_place(s, key, score, 0.8, front)
        if not it:
            continue
        seat = seat_at(it)
        it.tags.pop("reach", None)  # (one reaches it from the chair)
        if not s.walks([seat]):  # somebody's chair would stand in the only way through
            s.back(before)
            continue
        s.put(seat)
        set_on(s, it, "objaverse:194969af91df43788b65c5c951a07452", 0, 0.25)
        lamp = small(s, "desk_lamp", "desk", lambda p: p["size"][2] < 0.4)
        set_on(s, it, lamp, -0.92, -0.5)
        if s.rand("dbook") < 0.7:
            set_on(s, it, small(s, "book"), 0.85, 0.1, 8)
        k = small(s, "plant_small", "desk")
        set_on(s, it, k, 0.9, -0.8)
        return it
    return None


def office(s):
    area = s.floor.area
    d = desk(s) or desk(s, True, 0.7) or desk(s, True, 0.45)
    shelf(s, "office", most=3 if area > 14 else 2)
    if area > 9:
        best_place(s, small(s, "filing_cabinet"), lambda w, t, it: -it.poly.distance(d.poly) if d else 0, None, 0.5)
    if area > 13:
        reading(s, True)
    if area > 18:
        zones(s, "office", 1)
    else:
        rug_under(s, centre(s), d.rot if d else facing(s.walls[0].n), 2.5, 1.9, "office")
    plant(s, "office")
    pictures(s, 2, "office")
    lights(s, at=centre(s))


def library(s):
    """Books on the walls and two chairs by a lamp."""
    area = s.floor.area
    key = s.choose("armchair", s.look["deep"], None, 0.3, "library")[0]
    c = centre(s)
    w, _, _d = size(key)
    base = facing(max(s.walls, key=lambda q: q.length).n)
    side = wood(s, "side_table", lambda p: p["size"][1] < 0.62)[0]
    for turn in (0, 90, 180, 270):
        group = [Item(key, "armchair", c, base + turn)]
        frame = group[0]
        frame = Item(None, "x", c, base + turn, size=(0.1, 0.1, 0.1))
        gap = size(side)[0] / 2 + w / 2 + 0.06
        group = [Item(key, "armchair", frame.world(-gap, 0), base + turn - 14), Item(side, "side_table", frame.world(0, -0.05), base + turn), Item(key, "armchair", frame.world(gap, 0), base + turn + 14)]
        if s.try_put(*group):
            lamp = small(s, "table_lamp", "library", lambda p: p["size"][0] < size(side)[0] - 0.04)
            set_on(s, group[1], lamp) if lamp else None
            rug_under(s, frame.world(0, 0.35), base + turn, 2.6, 2.2, "library")
            break
    else:
        reading(s, True)
    shelf(s, "library", most=4 if area > 16 else 3)
    desk(s, True) if area > 17 else None
    if s.rand("globe") < 0.6:
        in_corner(s, "objaverse:0318ad51a7294885b452ff4f408353ba", "globe")
    plant(s, "library")
    pictures(s, 2, "library")
    lights(s, at=centre(s))


def music(s):
    best_place(s, small(s, "piano"), lambda w, t, it: -abs(t - w.length / 2) * 0.3, None, 0.9)
    bench = s.choose("bench", None, lambda p: p["size"][0] < 1.05)
    p = next((i for i in s.items if i.role == "piano"), None)
    if p and bench:
        s.try_put(Item(bench[0], "bench", p.world(0, p.size[2] / 2 + size(bench[0])[2] / 2 + 0.05), p.rot))
    for k in ("objaverse:45ff76dcea9a4274a3c1e70856867101",):
        best_place(s, k, lambda w, t, it: -corner(w, t, it.size[0]), None, 0.3) if k in PIECES else None
    library(s) if s.floor.area > 14 else sitting(s)


def play(s):
    """A children's playroom."""
    rug_under(s, centre(s), facing(s.walls[0].n), 3.0, 2.4, "play")
    t = Item(small(s, "kids_table"), "kids_table", centre(s), facing(s.walls[0].n))
    if s.try_put(t):
        for e in (1, -1):
            s.try_put(Item(small(s, "kids_chair"), "kids_chair", t.world(0, e * 0.42), t.rot + (180 if e > 0 else 0)))
    shelf(s, "play", low=True, most=2)
    box = best_place(s, small(s, "toy_box"), lambda w, t, it: -corner(w, t, it.size[0]), None, 0.5)
    if box:
        set_on(s, box, small(s, "teddy_bear"), 0.4, 0)
    in_corner(s, small(s, "bean_bag"), "play")
    if s.floor.area > 17:
        for sk in sorted(s.choose("sofa", s.look["fabric"]), key=lambda k: size(k)[0])[:3]:
            if best_place(s, sk, lambda w, t, it: -abs(t - w.length / 2), None, 0.7):
                break
    plant(s, "play")
    pictures(s, 3, "play")
    lights(s, at=centre(s))


def bathroom(s):
    """The first way to have them all: a tub or a shower, a basin and a toilet; in a room too small for that, no tub."""
    keep = s.kept()
    for least in ("", "basin", "toilet"):  # what goes in first when there is no room for a tub
        bath(s, least)
        if {"toilet", "bath_sink"} <= {i.role for i in s.items}:
            return
        if least != "toilet":
            s.back(keep)


def bath(s, least):
    """Basin under a mirror first, then the toilet, then the tub or the shower."""
    fin = s.look["kitchen"]
    full = s.room["kind"] == "full_bathroom"
    wash = [*([f"kit_{fin}_vanity120"] if s.floor.area > 6 else []), f"kit_{fin}_vanity80", "kit_white_vanity80"]
    def near_door(it):
        return min((Point(it.at).distance(Point(o["mid"])) for o in s.ways), default=1)

    tub = None
    if least == "toilet":  # (what one cannot do without first)
        best_place(s, sorted(s.choose("toilet", None, None, 1), key=lambda k: size(k)[2])[0], lambda w, t, it: near_door(it) * 0.5 - 0.5 * min(corner(w, t, it.size[0]), 0.6), 0.9, 0.4)
    if least:
        wash = [k for k in (f"kit_{fin}_vanity60", "kit_white_vanity60", *wash[-1:]) if k in PIECES]
    if full and not least:
        tubs = s.choose("bathtub", None, None, 1) if s.floor.area > 4.6 else []
        order = (["kit_shower90", *tubs]) if s.rand("tub") < 0.35 or s.floor.area < 4.6 else [*tubs, "kit_shower90"]
        for key in order:
            tub = best_place(s, key, lambda w, t, it: near_door(it) * 0.5 - 1.5 * min(corner(w, t, it.size[0]), 0.8), 0.75 if key != "kit_shower90" else None, 0.5)
            if tub:
                break
    vanity = None
    for key in wash:
        def score(wall, t, it):
            mirror = any(p <= t - 0.35 and t + 0.35 <= q for p, q in wall.free(1.9))
            return 1.5 * mirror - 0.3 * near_door(it) - 0.25 * abs(t - wall.length / 2)

        vanity = best_place(s, key, score, None, 0.6)
        if vanity:
            break
    toilet = next((i for i in s.items if i.role == "toilet"), None) or best_place(s, s.choose("toilet", None, None, 1)[0], lambda w, t, it: near_door(it) * 0.6 - 0.5 * min(corner(w, t, it.size[0]), 0.6) + (0.5 if corner(w, t, it.size[0]) > 0.12 else 0), 0.85, 0.5, 0.08)
    if vanity:
        got = behind(s, vanity)
        keys = s.choose("mirror", None, lambda p: p["size"][0] < 0.8 and p["size"][1] < 1.0, 1)
        if got and keys:
            m = hang(s, got[0], got[1], keys[0], 1.58, "mirror")
            light = small(s, "vanity_light")
            if m and light:
                hang(s, got[0], got[1], light, 1.58 + size(keys[0])[1] / 2 + 0.2)
        k = small(s, "plant_small", "bath", lambda p: p["size"][0] < 0.2)
        high = PIECES[vanity.key].get("rim", vanity.size[1])
        s.put(Item(k, "plant_small", vanity.world(0.3, -0.12), vanity.rot, high, vanity))
    towel = "kiln:towel"
    if towel in PIECES:
        w_ = size(towel)[0]
        spots = []
        for wall in s.walls:
            for p, q in wall.free(1.5, 0.05, 0.8):
                if q - p > w_ + 0.1:
                    spots.append((wall, (p + q) / 2))
        near = tub or vanity or toilet
        for wall, t in sorted(spots, key=lambda q: Point(q[0].at(q[1])).distance(Point(near.at)) if near else 0):
            if hang(s, wall, t, towel, 1.25, "towel"):
                break
    tiles(s, tub)
    lights(s, at=centre(s))
    if s.floor.area > 4.2:
        in_corner(s, small(s, "laundry_basket", "bath"), "bathbasket")
    if s.floor.area > 4.8:  # one small picture, away from the water
        arts = s.choose("wall_art", None, lambda p: 0.3 < p["size"][0] < 0.62 and p["size"][1] < 0.72, 1, "bath")
        spots = [((q - p) / 2, wall, (p + q) / 2) for wall in s.walls for p, q in wall.free(1.95, 0.08, 1.1) if q - p > 0.9 and (not tub or LineString([wall.at(p), wall.at(q)]).distance(tub.poly) > 0.5)]
        if arts and spots:
            _, wall, t = max(spots, key=lambda q: q[0])
            hang(s, wall, t, arts[0])
    for it in (tub, vanity):  # a mat where one steps out
        if it:
            key = s.choose("bath_mat", None, None, 1)[0]
            mat = Item(key, "rug", it.world(0, it.size[2] / 2 + size(key)[2] / 2 + 0.07), it.rot, soft=True)
            if s.floor.contains(mat.poly) and not any(o.poly.intersects(mat.poly) for o in [*s.solid, *[i for i in s.items if i.soft]]):
                s.put(mat)
                break
    best_place(s, small(s, "bath_cabinet"), lambda w, t, it: -corner(w, t, it.size[0]), None, 0.45) if s.floor.area > 7 else None
    in_corner(s, small(s, "laundry_basket"), "bath") if s.floor.area > 6 else None


TILES = [{"size": [0.2, 0.1], "colour": "#f2f0ea", "grout": "#aaa59a"}, {"size": [0.6, 0.3], "colour": "#cdc8bd", "grout": "#a09b90"}, {"size": [0.2, 0.1], "colour": "#b2c6be", "grout": "#e6e4dc"}, {"size": [0.1, 0.1], "colour": "#eef0ee", "grout": "#98a09d", "stack": True}, {"size": [0.6, 0.3], "colour": "#c4c7c5", "grout": "#aaa8a2"}]


def tiles(s, tub):
    """One height a room, so that no tile steps in a corner: to the ceiling all round, or where the water falls alone and paint on the
    other walls; a toilet without a bath has them to a hand's rest all round."""
    look = TILES[int(s.rand("tiles") * len(TILES)) if s.room.get("unit") else int(number_of(s) * len(TILES))]
    everywhere = tub is not None and s.rand("tiledthrough") < (0.75 if s.floor.area < 5.5 else 0.4)
    for w in s.walls:
        wet = (0.0, w.length) if everywhere else None
        if tub is not None and not wet:
            t = [(x - w.a[0]) * w.u[0] + (y - w.a[1]) * w.u[1] for x, y in tub.poly.exterior.coords]
            off = min((x - w.a[0]) * w.n[0] + (y - w.a[1]) * w.n[1] for x, y in tub.poly.exterior.coords)
            if off < 0.2 and min(t) < w.length and max(t) > 0:
                wet = (0.0, w.length)  # to the corners: nowhere does the tile step
        if tub is not None and not wet:
            continue
        cuts = sorted({0.0, w.length, *(v for p, q, *_ in w.blocks for v in (p, q)), *(wet or ())})
        cuts = [c for c in cuts if 0 <= c <= w.length]
        for p, q in itertools.pairwise(cuts):
            if q - p < 0.004:
                continue
            m = (p + q) / 2
            high = s.high if wet and wet[0] <= m <= wet[1] else 1.2
            spans = [(0.0, high)]
            for bp, bq, sill, head in w.blocks:
                if bp <= m <= bq:
                    spans = [x for lo, hi in spans for x in ((lo, min(hi, sill)), (max(lo, head), hi)) if x[1] - x[0] > 0.01]
            for lo, hi in spans:
                s.tiles.append({"a": list(w.at(p, -0.006)), "b": list(w.at(q, -0.006)), "n": list(w.n), "y0": round(lo, 3), "y1": round(hi, 3), "u0": round(p, 3), "look": look, "room_id": s.room["id"]})


def number_of(s):
    from .space import number

    return number(s.id.split(":")[0] + ":tiles")


def hallway(s):
    """Runners, a table by the door, pictures on the long walls: nothing one has to walk round."""
    x = s.floor.minimum_rotated_rectangle
    ring = list(x.exterior.coords)
    sides = sorted(((math.dist(a, b), a, b) for a, b in itertools.pairwise(ring)), key=lambda t: -t[0])
    long_ = sides[0]
    u = ((long_[2][0] - long_[1][0]) / long_[0], (long_[2][1] - long_[1][1]) / long_[0])
    key = s.choose("runner", s.look["fabric"], None, 0.5)[0]
    _w, _, _d = size(key)
    rot = math.degrees(math.atan2(u[1], u[0]))
    best = []
    n = (-u[1], u[0])
    c = s.floor.centroid
    reach = max(40, round(long_[0] / 0.6))
    for a in [k * 0.3 for k in range(-reach, reach + 1)]:
        for b in [k * 0.15 for k in range(-16, 17)]:
            it = Item(key, "rug", (c.x + u[0] * a + n[0] * b, c.y + u[1] * a + n[1] * b), rot, soft=True)
            if s.floor.buffer(-0.08).contains(it.poly):
                edge = it.poly.distance(s.floor.exterior)
                best.append((-edge, a, it))
    laid = []
    for _, _, it in sorted(best, key=lambda t: t[:2]):
        if all(it.poly.distance(o.poly) > 0.5 for o in laid):
            laid.append(s.put(it))
        if len(laid) > max(2, long_[0] / 4.5):
            break
    shared = s.storey.get("name") == "flats" and s.room.get("unit") is None
    if shared:
        lobby(s)
    if s.door and not shared:
        slim = lambda p: p["size"][2] < 0.42  # noqa: E731
        near = lambda w, t, it: -0.5 * Point(it.at).distance(Point(s.door["at"]))  # noqa: E731
        it = wall_piece(s, "console_table", "entry", where=slim, prefer=near, front=0.75, mirror=True)
        rack = best_place(s, "kiln:coat_rack", lambda w, t, it: near(w, t, it) - corner(w, t, it.size[0]), None, 0.3)
        if not it or rack is None:
            best_place(s, small(s, "shoe_cabinet"), near, None, 0.7)
        plant(s, "entry")
    elif s.floor.area > 7:
        wall_piece(s, "console_table", "hall", where=lambda p: p["size"][2] < 0.42, front=0.8)
        plant(s, "hall")
    if s.door and s.floor.area > 9 and not shared:
        best_place(s, "kiln:shoe_rack", lambda w, t, it: -Point(it.at).distance(Point(s.door["at"])), None, 0.7)
    for k in range(1, int(long_[0] / 6.5)):  # a long way has something to come to every few meters
        here = (long_[1][0] + (long_[2][0] - long_[1][0]) * k * 6.5 / long_[0], long_[1][1] + (long_[2][1] - long_[1][1]) * k * 6.5 / long_[0])
        if any(o.role in ("console_table", "plant", "bench") and math.dist(o.at, here) < 3 for o in s.solid):
            continue
        close = lambda w, t, it, here=here: -abs((it.at[0] - here[0]) * u[0] + (it.at[1] - here[1]) * u[1])  # noqa: E731
        green = small(s, "plant", f"hall{k}", lambda p: p["size"][0] < 0.6 and p["size"][2] < 0.6)
        if k % 2 and green and best_place(s, green, close, None, 0.8):
            continue
        it = next((i for key in s.choose("console_table", s.look["wood"], lambda p: p["size"][2] < 0.4 and p["size"][0] < 1.3)[:2] if (i := best_place(s, key, close, None, 0.85))), None)
        if it:
            lamp = small(s, "table_lamp", f"hall{k}", lambda p: p["size"][2] < 0.34)
            set_on(s, it, lamp, 0, 0) if lamp else None
    pictures(s, 2 + int(long_[0] / 2.5), "hall", 1.0)
    long_way(s, (u, n), sides[0][0])


def long_way(s, frame, length):
    """A long hall is lit every three metres or so, by small lamps close to the ceiling, and has wall lamps between its pictures."""
    (u, n), c = frame, s.floor.centroid
    flat = [k for k in s.choose("ceiling_lamp", None, lambda p: p["size"][1] < 0.34 and p["size"][0] < 0.45, 1, "hall") if s.high - size(k)[1] > 2.05]
    if flat:
        count = max(1, round(length / 3.4))
        for k in range(count):
            a = length * ((k + 0.5) / count - 0.5)
            for b in (0, 0.3, -0.3, 0.6, -0.6, 1, -1):
                p = (c.x + u[0] * a + n[0] * b, c.y + u[1] * a + n[1] * b)
                if s.floor.buffer(-0.35).contains(Point(p)) and not s.keep.intersection(Point(p).buffer(0.01)).area > 1:
                    lights(s, flat[0], p)
                    break
    lamp = s.choose("wall_lamp", None, lambda p: p["size"][2] < 0.22, 1, "hall")
    hung = 0
    for wall in sorted(s.walls, key=lambda w: -w.length):
        for p, q in wall.free(1.9, 0.12, 1.3):
            if lamp and q - p > 0.9 and hung < 1 + length / 5 and hang(s, wall, (p if s.rand("wl") < 0.5 else q) + (0.2 if s.rand("wl") < 0.5 else -0.2), lamp[0], 1.66):
                hung += 1


def rails(s, many):
    """Open rails with clothes on them, each its own."""
    return s.choose("closet_rail", None, lambda p: p.get("filled") == "clothes", 1.0, s.id)[:many]


def closet(s):
    """Clothes on a rail, shoes under them and boxes on a shelf: one reaches in and need not walk about."""
    near = lambda w, t, it: -corner(w, t, it.size[0])  # noqa: E731
    for key in rails(s, 3):
        if not best_place(s, key, near, 1.0, 0.45, 0.0, reach=False):
            break
    for key in [k for k in s.choose("bookshelf", s.look["wood"], lambda p: p.get("filled") == "store" and p["size"][0] < 0.9 and p["size"][1] > 1.3)][:3]:
        if best_place(s, key, near, None, 0.35, 0.0, reach=False):
            break
    for key in ("kiln:coat_rack", "kiln:shoe_rack"):
        best_place(s, key, near, None, 0.3, 0.0, reach=False)


def dressing(s):
    """Clothes one sees: open rails and shelves along the walls, one wardrobe at most."""
    near = lambda w, t, it: -corner(w, t, it.size[0])  # noqa: E731
    for key in rails(s, 2 + (s.floor.area > 6)):
        best_place(s, key, near, 1.0, 0.6, 0.0)
    for key in s.choose("bookshelf", s.look["wood"], lambda p: p.get("filled") == "store" and p["size"][0] < 0.95 and p["size"][1] > 1.3)[:3]:
        if best_place(s, key, near, None, 0.6, 0.0):
            break
    if s.floor.area > 5.5:
        for key in wood(s, "wardrobe", lambda p: p["size"][0] < 1.3)[:3]:
            if best_place(s, key, near, None, 0.75, 0.0):
                break
    if len(s.solid) < 2:  # too narrow to stand before them
        closet(s)
    best_place(s, "kiln:clothes_rack", lambda w, t, it: -corner(w, t, it.size[0]), None, 0.6)
    best_place(s, small(s, "floor_mirror"), lambda w, t, it: 0, None, 0.7)
    rug_under(s, centre(s), facing(s.walls[0].n), 2.5, 1.7, "dressing")
    k = small(s, "ottoman")
    s.try_put(Item(k, "ottoman", centre(s), 0))
    lights(s, at=centre(s))


def storage(s):
    shelf(s, "store", most=4, front=0.5)
    best_place(s, "kiln:clothes_rack", lambda w, t, it: -corner(w, t, it.size[0]), None, 0.5)
    best_place(s, small(s, "toy_box"), lambda w, t, it: -corner(w, t, it.size[0]), None, 0.4)
    best_place(s, "kiln:shoe_rack", lambda w, t, it: -corner(w, t, it.size[0]), None, 0.4)


def bays(s, out):
    """Where a shared garage's cars stand, painted on the floor: 2.5 by 5 m, a lane of 5.5 m before them, clear of what stands there."""
    if s.floor.area < 55:
        return
    ring = list(s.floor.minimum_rotated_rectangle.exterior.coords)
    a, b = max(itertools.pairwise(ring), key=lambda q: math.dist(*q))
    long_ = math.dist(a, b)
    u = ((b[0] - a[0]) / long_, (b[1] - a[1]) / long_)
    n = (-u[1], u[0]) if s.floor.contains(Point((a[0] + b[0]) / 2 - u[1] * 1.0, (a[1] + b[1]) / 2 + u[0] * 1.0)) else (u[1], -u[0])
    busy = unary_union([s.keep, *[i.poly.buffer(0.3) for i in s.solid]])
    for k in range(int((long_ - 0.6) / 2.5)):
        p = (a[0] + u[0] * (0.4 + 2.5 * k) + n[0] * 0.5, a[1] + u[1] * (0.4 + 2.5 * k) + n[1] * 0.5)
        c = [p, (p[0] + u[0] * 2.5, p[1] + u[1] * 2.5), (p[0] + u[0] * 2.5 + n[0] * 5, p[1] + u[1] * 2.5 + n[1] * 5), (p[0] + n[0] * 5, p[1] + n[1] * 5)]
        bay = Polygon(c)
        if s.floor.contains(bay.buffer(-0.05)) and not bay.intersects(busy):
            out.setdefault("parking_bays", []).append({"footprint": mapping(bay), "room_id": s.room["id"]})


def garage(s):
    """The car's place kept free; round it shelves, a bench with tools, bicycles, what one does not throw away."""
    shelf(s, "garage", most=2, front=0.5, books=False)
    for key in wood(s, "desk", lambda p: p["size"][0] < 1.4)[:2]:
        bench = best_place(s, key, lambda w, t, it: -corner(w, t, it.size[0]), 0.9, 0.5)
        if bench:
            set_on(s, bench, small(s, "toolbox"), -0.4, 0)
            break
    bikes = 1 + (s.floor.area > 14) + (s.floor.area > 22) * (s.car is None) * 2
    if s.room.get("unit") is None and s.storey.get("name") == "flats":  # (everybody's)
        bikes = max(3, min(10, int(s.floor.area / 9)))
    last = None
    for _ in range(bikes):
        last = best_place(s, small(s, "bicycle"), lambda w, t, it, last=last: (-it.poly.distance(last.poly) if last else -0.3 * corner(w, t, it.size[0])), 1.1, 0.5, 0.05) or last
    if s.floor.area > 16:
        in_corner(s, small(s, "ladder"), "ladder")
    for k in range(2):
        in_corner(s, small(s, "box_floor"), f"garage{k}")
    in_corner(s, small(s, "tire"), "tire")
    in_corner(s, small(s, "trash_can"), "garage")


def lobby(s):
    """What the flats share: letter boxes and a bench by the street door, a mat, a number at every flat."""
    if s.door:
        at = s.door["at"]
        near = lambda w, t, it=None: -math.dist(w.at(t), at)  # noqa: E731
        spots = [(near(w, (p + q) / 2), w, max(p + 0.62, min(q - 0.62, (w.a[0] - at[0]) * -w.u[0] + (w.a[1] - at[1]) * -w.u[1]))) for w in s.walls for p, q in w.free(1.9, 0.05, 0.9) if q - p > 1.25]
        for _, w, t in sorted(spots, key=lambda q: -q[0]):
            if hang(s, w, t, "kit_letterboxes", 1.3):
                break
        for key in s.choose("bench", s.look["fabric"], lambda p: p["size"][0] < 1.5 and p["size"][2] < 0.5)[:3]:
            if best_place(s, key, near, None, 0.75):
                break
        way = s.door["way"]
        for n in (1, -1):
            mat = Item("kit_mat_door", "rug", (at[0] + way[0] * 0.55 * n, at[1] + way[1] * 0.55 * n), facing(way), soft=True)
            if s.floor.contains(mat.poly):
                s.put(mat)
                break
    for o in s.ways:
        other = next(r for r in o["rooms"] if r is not s.room)
        name = other.get("unit")
        if not name or o["bare"]:
            continue
        u = ((o["b"][0] - o["a"][0]) / o["width"], (o["b"][1] - o["a"][1]) / o["width"])
        done = False
        for end, sign in ((o["b"], 1), (o["a"], -1)):
            p = (end[0] + u[0] * sign * 0.24, end[1] + u[1] * sign * 0.24)
            for w in s.walls:
                t = (p[0] - w.a[0]) * w.u[0] + (p[1] - w.a[1]) * w.u[1]
                if done or abs((p[0] - w.a[0]) * w.n[0] + (p[1] - w.a[1]) * w.n[1]) > 0.12 or not 0.1 < t < w.length - 0.1:
                    continue
                chars = [c for c in str(name) if f"kit_plate_{c}" in PIECES]
                for k, c in enumerate(chars):
                    s.put(Item(f"kit_plate_{c}", "door_number", w.at(t - (k - (len(chars) - 1) / 2) * 0.052, 0.007), facing(w.n), 1.5, "wall"))
                done = True


ROOMS = {
    "living": living, "family": living, "media": living, "dining": dining_room, "kitchen": kitchen, "primary_bedroom": bedroom, "bedroom": bedroom, "office": office, "studio": office, "library": library, "music": music,
    "games": play, "gym": library, "full_bathroom": bathroom, "toilet": bathroom, "hallway": hallway, "closet": closet, "dressing": dressing, "storage": storage, "utility": laundry, "garage": garage,
}  # fmt: skip

CREDIT = {
    "full": ("CC-BY-4.0 and CC0-1.0", "https://amazon-berkeley-objects.s3.amazonaws.com/index.html", "Amazon Berkeley Objects, with Poly Haven's books and vases in them"),
    "abo": ("CC-BY-4.0", "https://amazon-berkeley-objects.s3.amazonaws.com/index.html", "Amazon Berkeley Objects (c) Amazon.com, CC BY 4.0, made smaller"),
    "kit": ("CC0-1.0", "tools/interiors/kitchen_kit.mjs", "Kerbside; veneers by Poly Haven (CC0)"),
    "haven": ("CC0-1.0", "https://polyhaven.com/models", "Poly Haven (CC0), made smaller"),
    "goods": ("CC-BY-4.0", "docs/city/objects.json", "see the piece"),
    "store": ("see NOTICES", "tools/unreal/home-pieces.json", "Kerbside's own store of furniture"),
}
SEATS = {"sofa", "armchair", "dining_chair", "office_chair", "bar_stool", "bench", "ottoman", "bean_bag", "kids_chair", "toilet"}


#: What makes a room what it is called, and what it is where that finds no place.
NEEDS = {"living": {"sofa"}, "family": {"sofa"}, "media": {"sofa"}, "dining": {"dining_table", "dining_chair"}, "primary_bedroom": {"bed"}, "bedroom": {"bed"}, "office": {"desk"}, "library": {"bookshelf", "armchair"}, "games": {"sofa"}}
INSTEAD = {"living": ("library", "office"), "family": ("library", "office"), "media": ("library", "office"), "dining": ("library", "office"), "primary_bedroom": ("office", "dressing"), "bedroom": ("office", "dressing"), "office": ("library", "dressing"), "library": ("office", "dressing"), "games": ("library", "office")}
LIKE = {"single_bed": "bed", "bunk_bed": "bed", "sectional": "sofa", "daybed": "bed"}  # as good as
#: What a home has the same of in every room: its doors' and kitchens' make, its lights, its bath.
SAME = {"ceiling_lamp", "wall_lamp", "towel", "toilet", "bath_sink", "bathtub", "shower", "door_number", "cabinet", "counter"}


def instead(room, s, filled):
    """What a room may be that cannot be furnished as what it is called: first where one eats, when the kitchen has no table."""
    kind = room["kind"]
    if room.get("also"):
        return ()
    mine = [r for r in s["rooms"] if r.get("unit") == room.get("unit") and r is not room]
    if kind in ("living", "family", "library") and room["cls"] == "room" and any(r["kind"] in ("living", "family") for r in mine) and not any(r["kind"] == "dining" for r in mine):
        laid = any(i.role == "dining_table" for f in filled if any(f.room is r for r in mine) for i in f.items)
        if any(r["kind"] == "kitchen" for r in mine) and not laid:
            return ("dining", *INSTEAD[kind])
    return INSTEAD.get(kind, ())


def sides_of(s, bed):
    """The long sides of a bed one can sit down on: where one's feet come to stand is free floor."""
    def free(e):
        feet = Point(bed.world(e * (bed.size[0] / 2 + 0.28), bed.size[2] * 0.12)).buffer(0.12)
        return s.floor.contains(feet) and not any(i is not bed and not i.soft and i.on is None and i.elev < 0.5 and i.poly.intersects(feet) for i in s.items)
    return [e for e in (1, -1) if free(e)]


def record(s, it, n, elevation):
    p = PIECES[it.key]
    license_, source, credit = CREDIT[p["source"]]
    if p.get("credit"):
        source, credit = p["page"], p["credit"]
    on = it.on
    kind = "floor" if on is None else on if isinstance(on, str) else "object"
    under = s.room["id"] if on is None or isinstance(on, str) else on.tags["id"]
    it.tags["id"] = f"{s.room['id']}:item:{n}"
    role = {"sectional": "sofa", "single_bed": "bed"}.get(it.role, it.role)
    front = it.world(0, it.size[2] / 2 + 0.4)
    return {
        "id": it.tags["id"], "role": role, "position_m": [it.at[0], elevation + it.elev + (0.014 if it.soft else 0), it.at[1]], "size_m": list(it.size), "rotation_deg": it.rot % 360, "footprint": mapping(it.poly), "room_id": s.room["id"],
        "required": it.need, "support": {"kind": kind, "id": under, "surface_y_m": elevation + it.elev}, **({"soft": True} if it.soft else {}), **({"sides": sides_of(s, it)} if role == "bed" else {}),
        "asset": {"id": it.key, "model": f"/store/homes/2/{p['file']}", "as_is": True, "license": license_, "source": source, "attribution": credit, "dimensions_m": p["size"], "role": role, "procedural": False},
        "interaction_point_m": list(front), "grade": "inferred",
    }  # fmt: skip


def whole(filled, house, out):
    """Once a storey's rooms are furnished: what a household still lacks is put where there is room for it."""
    flats = any(f.room.get("unit") for f in filled)
    if not flats and sum(bool(x["rooms"]) for x in house["storeys"]) > 1:
        return
    for unit in dict.fromkeys(f.room.get("unit") for f in filled):
        if flats and unit is None:
            continue
        mine = [f for f in filled if f.room.get("unit") == unit]
        has = lambda *roles, mine=mine: any(i.role in roles for f in mine for i in f.items)  # noqa: E731
        of = lambda *kinds, mine=mine: sorted((f for f in mine if f.room["kind"] in kinds), key=lambda f: (kinds.index(f.room["kind"]), -f.floor.area))  # noqa: E731
        def again(f, kind, *needs, mine=mine):
            """The room furnished as something else, if that has what is needed."""
            was = f.room["kind"]
            f.room["kind"] = kind
            new = Space(f.room, f.storey, house["id"], f.look, f.vault)
            ROOMS[kind](new)
            if not any(i.role in needs for i in new.items):
                f.room["kind"] = was
                return False
            next(r for r in out["rooms"] if r["id"] == f.room["id"])["kind"] = kind
            filled[next(n for n, x in enumerate(filled) if x is f)] = new
            mine[next(n for n, x in enumerate(mine) if x is f)] = new
            return True

        if not has(*SLEEPS):
            for f in of("office", "library", "music", "studio", "media", "games", "dressing", "dining", "living"):
                if f.floor.area < 7.5 or (f.room["kind"] in ("dining", "living") and f.floor.area < 13.5):
                    continue
                if f.room["kind"] in ("dining", "living"):
                    if bed_in(f):
                        break
                    continue
                if again(f, "bedroom", *SLEEPS):
                    break
        if not has("refrigerator"):
            next((True for f in of("kitchen", "dining", "utility", "living") if best_place(f, "spawn_home_fridge", lambda w, t, it, f=f: -corner(w, t, it.size[0]), None, 0.5, 0.0, role="refrigerator")), None)
        if not has("refrigerator"):
            next((True for f in of("kitchen", "living", "dining") if best_place(f, f"kit_{f.look['kitchen']}_tall60", lambda w, t, it: 0, None, 0.35, 0.0, reach=False, role="refrigerator")), None)
        if not has("sofa", "sectional", "armchair") and not any(again(f, "library", "armchair") for f in of("office", "library", "dining") if f.floor.area > 8):
            next((True for f in of("living", "family", "library", "office", "dining", "kitchen", "primary_bedroom") if reading(f, True)), None)
        if not has(*EATS):
            next((True for f in of("kitchen", "dining", "living", "family", "library") if breakfast(f) or bistro(f)), None)


def bistro(s):
    """A small table against the wall, a chair at each end of it."""
    chair = s.choose("dining_chair", s.look["wood"], lambda p: p["size"][0] < 0.52)[0]
    cd = size(chair)[2]
    for key in sorted(s.choose("dining_table", s.look["wood"]), key=lambda k: size(k)[0] * size(k)[2])[:2]:
        def seats(it):
            got = [Item(chair, "dining_chair", it.world(e * (it.size[0] / 2 + cd / 2 - 0.2), 0), it.rot - 90 * e) for e in (1, -1)] + [Item(chair, "dining_chair", it.world(0, it.size[2] / 2 + cd / 2 - 0.2), it.rot + 180)]
            return [c for c in got if s.floor.contains(c.poly) and not s.keep.intersects(c.poly) and not any(o.poly.intersects(c.poly) for o in s.solid)]

        table = best_place(s, key, lambda w, t, it: len(seats(it)) - 0.15 * min((it.poly.distance(LineString([q["a"], q["b"]])) for q in s.windows), default=3) if seats(it) else None)
        if table:
            for c in seats(table):
                if s.walks([c]) and not any(o is not table and o.poly.intersects(c.poly) for o in s.solid):
                    s.put(c)
            set_on(s, table, small(s, "vase", "bistro"), 0, 0)
            return table
    return None


def furnish(house, look, storeys, plan):
    """Every room's things, written into the plan's storeys."""
    styles = {}  # (one look a flat, kept: it knows which pictures hang there already)
    for s, out in zip(storeys, house["storeys"], strict=True):
        s["door"] = plan["door"] if s["level"] == 0 else None
        s["gate"] = plan["gate"] if s["level"] == 0 else None
        vault = house["vault"] if house.get("vault") and house["vault"]["storey"] == s["level"] else None
        filled = []
        for room in (r for r in s["rooms"] if r["cls"] != "closed"):
            fill = ROOMS.get(room["kind"])
            own = look if room.get("unit") is None else styles.setdefault(room["unit"], look_of(f"{house['id']}:{room['unit']}"))
            if room["kind"] in ("bedroom", "primary_bedroom"):
                room["closet"] = any(q["kind"] in ("closet", "dressing") and q["extra"].get("ensuite") is room for q in s["rooms"])
            space = Space(room, s, house["id"], own, vault)
            if not fill or not space.walls:
                continue
            before = {k: dict(getattr(space, k)) for k in ("stood", "hung")}
            fill(space)
            for other in instead(room, s, filled):  # a room that cannot be furnished as what it is becomes something else
                if NEEDS.get(room["kind"], set()) <= {LIKE.get(i.role, i.role) for i in space.items}:
                    break
                was = room["kind"]
                room["kind"] = other
                for k, v in before.items():
                    getattr(space, k).clear()
                    getattr(space, k).update(v)
                space = Space(room, s, house["id"], own, vault)
                ROOMS[other](space)
                next(r for r in out["rooms"] if r["id"] == room["id"])["kind"] = other
                room.setdefault("was", was)
            filled.append(space)
        whole(filled, house, out)
        for space in filled:
            space.clear()
            enrich(space)
            for key in {i.key for i in space.items if i.key and i.role not in SAME}:
                space.stood[key] = space.stood.get(key, 0) + 1
            out.setdefault("tiles", []).extend(space.tiles)
            if space.room["kind"] == "garage":
                bays(space, out)
            order = sorted(space.items, key=lambda i: (not (i.on is None or isinstance(i.on, str)), i.elev))
            out["objects"] += [record(space, it, n, out["elevation_m"]) for n, it in enumerate(order)]

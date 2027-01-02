"""What stands in each room of a home, and where (docs/230-homes.md, "Furnishing").

Every piece keeps its own size and proportions. A room is laid out in groups, the way people place them: the group that
makes the room first (the seats round a table, the bed on its wall, the kitchen's run), tried in every place it could go
and put in the best one; then what goes with it; then the walls. Nothing stands in a way through, before a window it is
taller than, or where one could then not walk."""

from __future__ import annotations

import itertools
import math

from shapely.geometry import LineString, Point, mapping

from .kitchen import kitchen, laundry
from .space import PIECES, Item, Space, facing

WOODS = {"dining_table", "coffee_table", "side_table", "nightstand", "dresser", "wardrobe", "sideboard", "tv_stand", "bookshelf", "desk", "console_table", "bench"}


def size(key):
    return PIECES[key]["size"]


def wood(s, role, where=None, words=""):
    return s.choose(role, s.look["wood"], where, 1.0, words)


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


def dress(s, under, words, kinds=("vase", "plant_small", "bowl", "book", "tray", "globe"), most=2, lamp=True):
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
    k = sorted(keys, key=lambda k: s.rand("lamp" + k))[0] if not key else key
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
    for _, it in sorted(found, key=lambda q: -q[0])[:10]:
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
    keys = s.choose("bookshelf", s.look["wood"], lambda p: (p["size"][1] < 1.3) == low and (p["source"] == "store" or not books), 0.4, words)
    if not keys:
        return 0
    key = keys[0]
    prev = None
    for _ in range(most):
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


def pictures(s, most=2, words="", least=1.3):
    """Pictures on walls that are still bare, each in the middle of its stretch."""
    spans = []
    for wall in s.walls:
        for p, q in wall.free(1.95, 0.08, 1.1):
            spans.append((q - p, wall, p, q))
    done = 0
    used = {i.key for i in s.items if i.role == "wall_art"}
    keys = [k for k in s.choose("wall_art", s.look["fabric"], lambda p: p["size"][0] > 0.4, 0.4, words) if k not in used]
    for length, wall, p, q in sorted(spans, key=lambda t: -t[0]):
        if done >= most or length < least or not keys:
            break
        key = next((k for k in keys if size(k)[0] < length * 0.62), None)
        if key is None:
            continue
        near = [o for o in s.solid if o.size[1] > 1.1 and o.poly.distance(LineString([wall.at(p), wall.at(q)])) < 0.35]
        if any(abs((o.at[0] - wall.a[0]) * wall.u[0] + (o.at[1] - wall.a[1]) * wall.u[1] - (p + q) / 2) < o.size[0] / 2 + size(key)[0] / 2 + 0.1 for o in near):
            continue
        if hang(s, wall, (p + q) / 2, key):
            keys.remove(key)
            done += 1


# ---- rooms --------------------------------------------------------------------------------------------------------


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
    cw, _, cd = size(key)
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
            s.put(Item(k, "cushion", sofa.world(side * (sofa.size[0] / 2 - 0.42), -0.02), sofa.rot - side * 14, seat[0] - 0.02, sofa, tags={"lean": True}))
    if behind(s, sofa):
        art_over(s, sofa, "sofa", 0.75)


def living(s):
    area = s.floor.area
    seating(s, big=s.room["kind"] in ("family", "media"), tv=True)
    if s.room["kind"] == "living" and s.rand("piano") < 0.16 and area > 24:
        best_place(s, small(s, "piano"), lambda w, t, it: -corner(w, t, it.size[0]), None, 0.8)
    if s.rand("shelf") < 0.7:
        shelf(s, "living", low=s.rand("low") < 0.3, most=2 if area > 20 else 1)
    if area > 19:
        wall_piece(s, "console_table" if s.rand("con") < 0.5 else "sideboard", "livingwall", prefer=lambda w, t, it: min((it.poly.distance(o.poly) for o in s.solid), default=2) * 0.2)
    reading(s, area > 26)
    plant(s)
    if area > 15:
        plant(s, "second")
    pictures(s, 1 + (area > 20), "living")
    if s.high > 2.55:
        lights(s, at=centre(s))


def reading(s, yes):
    """A chair by itself with a lamp and a small table, where there is room for another corner."""
    if not yes:
        return
    key = s.choose("armchair", s.look["deep"], None, 0.2, "reading")[0]
    before = len(s.items)
    it = in_corner(s, key, "reading")
    if it and len(s.items) > before:
        for k in s.choose("floor_lamp", None, lambda p: p["size"][0] < 0.45)[:2]:
            lamp = Item(k, "floor_lamp", it.world(it.size[0] / 2 + size(k)[0] / 2 + 0.06, -0.1), it.rot)
            if s.try_put(lamp):
                break


def plant(s, words="", key=None):
    return in_corner(s, key or "objaverse:1ab9bf841df04c07b1819be596327629", "plant" + words)


def dining(s, seats=None):
    """Table and chairs in the middle of the floor, a lamp over them; the sideboard on the wall."""
    area = s.floor.area
    tables = wood(s, "dining_table")
    want = 2.0 if area > 20 else 1.6 if area > 13 else 1.3 if area > 10 else 1.0
    liked = {k: n / len(tables) for n, k in enumerate(tables)}
    tables.sort(key=lambda k: abs(max(size(k)[0], size(k)[2]) - want) + 0.4 * liked[k])
    chair = wood(s, "dining_chair")[int(s.rand("dch") * 3)]
    cw, _, cd = size(chair)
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
    low = table.size[1] + 0.72
    lamps = [q for q in s.choose("ceiling_lamp", None, lambda p: p["size"][1] > 0.6 and p["size"][0] < 0.95, 1, "dining") + s.choose("pendant", None) if s.high - size(q)[1] >= low]
    if lamps:
        lights(s, lamps[0], table.at, low)
    return table


def dining_room(s):
    dining(s)
    wall_piece(s, "sideboard", "dining", mirror=s.rand("dm") < 0.35)
    if s.floor.area > 15 and s.rand("bar") < 0.5:
        best_place(s, small(s, "bar_cart"), lambda w, t, it: -corner(w, t, it.size[0]), None, 0.4)
    plant(s, "dining")
    pictures(s, 2, "dining")


def bedroom(s):
    """The bed with its head on the quietest wall, a table each side; the rest along the walls."""
    kind, use = s.room["kind"], s.room.get("use")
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
    if not best:
        return sitting(s)
    _, bed, tables = best
    s.put(bed)
    if not child:
        for e, yes in zip((1, -1), tables, strict=True):
            if yes:
                it = s.try_put(Item(table, "nightstand", bed.world(e * (bed.size[0] / 2 + tw / 2 + 0.05), -bed.size[2] / 2 + size(table)[2] / 2), bed.rot))
                if it:
                    lamp = small(s, "table_lamp", "bed", lambda p: p["size"][0] < 0.36 and p["size"][1] < 0.66)
                    set_on(s, it, lamp, 0, -0.4)
                    if s.rand(f"book{e}") < 0.5:
                        set_on(s, it, small(s, "book"), 0.1 * e, 1, 20 * e)
        rug_under(s, bed.world(0, 0.45), bed.rot + (0 if s.rand("rr") < 0.5 else 0), bed.size[0] + 1.3, bed.size[2] + 0.2, "bed")
    else:
        rug_under(s, centre(s), bed.rot, 2.6, 1.8, "child")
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
        if area > 20 and kind == "primary_bedroom":
            reading(s, True)
        elif area > 14:
            desk(s, small_=True) if s.rand("desk") < 0.4 else None
        if s.rand("fm") < 0.5:
            best_place(s, small(s, "floor_mirror"), lambda w, t, it: -corner(w, t, it.size[0]) * 0.3, None, 0.6)
    plant(s, "bed")
    pictures(s, 2 if area > 14 else 1, "bed")
    lights(s, at=centre(s))


def sitting(s):
    """A room too small for a bed or a sofa: a chair, a table, a shelf."""
    shelf(s, "sit")
    for key in s.choose("armchair", s.look["fabric"])[:3]:
        if in_corner(s, key, "sit"):
            break
    plant(s, "sit")
    pictures(s, 1, "sit")
    lights(s, at=centre(s))


def desk(s, small_=False):
    """A desk, its chair drawn up to it: by the window, or on a wall."""
    for key in wood(s, "desk", lambda p: p["size"][0] < (1.4 if small_ else 1.7))[:4]:
        def score(wall, t, it):
            mid = Point(it.at)
            window = min((mid.distance(LineString([q["a"], q["b"]])) for q in s.windows), default=3)
            return -0.4 * min(window, 3) - 0.2 * corner(wall, t, it.size[0])

        it = best_place(s, key, score, 0.8, 0.95)
        if not it:
            continue
        chair = s.choose("office_chair", None, None, 1)[0]
        seat = Item(chair, "office_chair", it.world(0.05, it.size[2] / 2 + size(chair)[2] / 2 - 0.12), it.rot + 180 + 12 * (s.rand("swivel") - 0.5))
        if any(o.poly.intersects(seat.poly) for o in s.solid if o is not it) or not s.floor.contains(seat.poly):
            continue
        s.put(seat)
        it.tags.pop("reach", None)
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
    d = desk(s)
    shelf(s, "office", most=3 if area > 14 else 2)
    if area > 9:
        best_place(s, small(s, "filing_cabinet"), lambda w, t, it: -it.poly.distance(d.poly) if d else 0, None, 0.5)
    if area > 13:
        reading(s, True)
    rug_under(s, centre(s), d.rot if d else facing(s.walls[0].n), 2.5, 1.9, "office")
    plant(s, "office")
    pictures(s, 2, "office")
    lights(s, at=centre(s))


def library(s):
    """Books on the walls and two chairs by a lamp."""
    area = s.floor.area
    key = s.choose("armchair", s.look["deep"], None, 0.3, "library")[0]
    c = centre(s)
    w, _, d = size(key)
    base = facing(max(s.walls, key=lambda q: q.length).n)
    side = wood(s, "side_table", lambda p: p["size"][1] < 0.62)[0]
    shelf(s, "library", most=4 if area > 16 else 3)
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
    """Basin under a mirror first, then the toilet, then the tub or the shower."""
    fin = s.look["kitchen"]
    full = s.room["kind"] == "full_bathroom"
    wash = [f"kit_{fin}_vanity80", "kit_white_vanity80"]
    def near_door(it):
        return min((Point(it.at).distance(Point(o["mid"])) for o in s.ways), default=1)

    tub = None
    if full:
        tubs = s.choose("bathtub", None, None, 1) if s.floor.area > 4.6 else []
        order = (["kit_shower90"] + tubs) if s.rand("tub") < 0.35 or s.floor.area < 4.6 else tubs + ["kit_shower90"]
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
    toilet = best_place(s, s.choose("toilet", None, None, 1)[0], lambda w, t, it: near_door(it) * 0.6 - 0.5 * min(corner(w, t, it.size[0]), 0.6) + (0.5 if corner(w, t, it.size[0]) > 0.12 else 0), 0.85, 0.5, 0.08)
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
        w_, h_, _ = size(towel)
        spots = []
        for wall in s.walls:
            for p, q in wall.free(1.5, 0.05, 0.8):
                if q - p > w_ + 0.1:
                    spots.append((wall, (p + q) / 2))
        near = tub or vanity or toilet
        for wall, t in sorted(spots, key=lambda q: Point(q[0].at(q[1])).distance(Point(near.at)) if near else 0):
            if hang(s, wall, t, towel, 1.25, "towel"):
                break
    best_place(s, small(s, "bath_cabinet"), lambda w, t, it: -corner(w, t, it.size[0]), None, 0.45) if s.floor.area > 7 else None
    in_corner(s, small(s, "laundry_basket"), "bath") if s.floor.area > 6 else None
    pictures(s, 1, "bath", 0.9)


def hallway(s):
    """Runners, a table by the door, pictures on the long walls: nothing one has to walk round."""
    x = s.floor.minimum_rotated_rectangle
    ring = list(x.exterior.coords)
    sides = sorted(((math.dist(a, b), a, b) for a, b in itertools.pairwise(ring)), key=lambda t: -t[0])
    long_ = sides[0]
    u = ((long_[2][0] - long_[1][0]) / long_[0], (long_[2][1] - long_[1][1]) / long_[0])
    key = s.choose("runner", s.look["fabric"], None, 0.5)[0]
    w, _, d = size(key)
    rot = math.degrees(math.atan2(u[1], u[0]))
    best = []
    n = (-u[1], u[0])
    c = s.floor.centroid
    for a in [k * 0.3 for k in range(-40, 41)]:
        for b in [k * 0.15 for k in range(-16, 17)]:
            it = Item(key, "rug", (c.x + u[0] * a + n[0] * b, c.y + u[1] * a + n[1] * b), rot, soft=True)
            if s.floor.buffer(-0.08).contains(it.poly):
                edge = it.poly.distance(s.floor.exterior)
                best.append((-edge, a, it))
    laid = []
    for _, _, it in sorted(best, key=lambda t: t[:2]):
        if all(it.poly.distance(o.poly) > 0.5 for o in laid):
            laid.append(s.put(it))
        if len(laid) > 2:
            break
    if s.door:
        slim = lambda p: p["size"][2] < 0.42  # noqa: E731
        near = lambda w, t, it: -0.5 * Point(it.at).distance(Point(s.door["at"]))  # noqa: E731
        it = wall_piece(s, "console_table", "entry", where=slim, prefer=near, front=0.75, mirror=True)
        rack = best_place(s, "kiln:coat_rack", lambda w, t, it: near(w, t, it) - corner(w, t, it.size[0]), None, 0.3)
        if not it or rack is None:
            best_place(s, small(s, "shoe_cabinet"), near, None, 0.7)
        plant(s, "entry")
    elif s.floor.area > 12:
        wall_piece(s, "console_table", "hall", where=lambda p: p["size"][2] < 0.42, front=0.8)
        plant(s, "hall")
    pictures(s, 2 + int(s.floor.area / 9), "hall", 1.0)


def closet(s):
    for _ in range(3):
        if not best_place(s, "kit_rail100", lambda w, t, it: -corner(w, t, it.size[0]), 1.0, 0.45, 0.0):
            break
    best_place(s, "kiln:shoe_rack", lambda w, t, it: -corner(w, t, it.size[0]), None, 0.4)


def dressing(s):
    for key in wood(s, "wardrobe")[:2]:
        for _ in range(2):
            best_place(s, key, lambda w, t, it: -corner(w, t, it.size[0]), None, 0.75, 0.0)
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


def garage(s):
    shelf(s, "garage", most=2, front=0.5, books=False)
    it = None
    for key in wood(s, "desk", lambda p: p["size"][0] < 1.4)[:2]:
        it = best_place(s, key, lambda w, t, it: -corner(w, t, it.size[0]), 0.9, 0.5)
        if it:
            break
    in_corner(s, small(s, "trash_can"), "garage")


ROOMS = {
    "living": living, "family": living, "media": living, "dining": dining_room, "kitchen": kitchen, "primary_bedroom": bedroom, "bedroom": bedroom, "office": office, "studio": office, "library": library, "music": music,
    "games": play, "gym": library, "full_bathroom": bathroom, "toilet": bathroom, "hallway": hallway, "closet": closet, "dressing": dressing, "storage": storage, "utility": laundry, "garage": garage,
}  # fmt: skip

CREDIT = {
    "abo": ("CC-BY-4.0", "https://amazon-berkeley-objects.s3.amazonaws.com/index.html", "Amazon Berkeley Objects (c) Amazon.com, CC BY 4.0, made smaller"),
    "kit": ("CC0-1.0", "tools/interiors/kitchen_kit.mjs", "Kerbside; veneers by Poly Haven (CC0)"),
    "store": ("see NOTICES", "tools/unreal/home-pieces.json", "Kerbside's own store of furniture"),
}
SEATS = {"sofa", "armchair", "dining_chair", "office_chair", "bar_stool", "bench", "ottoman", "bean_bag", "kids_chair", "toilet"}


def record(s, it, n, elevation):
    p = PIECES[it.key]
    license_, source, credit = CREDIT[p["source"]]
    on = it.on
    kind = "floor" if on is None else on if isinstance(on, str) else "object"
    under = s.room["id"] if on is None or isinstance(on, str) else on.tags["id"]
    it.tags["id"] = f"{s.room['id']}:item:{n}"
    role = {"sectional": "sofa", "single_bed": "bed"}.get(it.role, it.role)
    front = it.world(0, it.size[2] / 2 + 0.4)
    return {
        "id": it.tags["id"], "role": role, "position_m": [it.at[0], elevation + it.elev, it.at[1]], "size_m": list(it.size), "rotation_deg": it.rot % 360, "footprint": mapping(it.poly), "room_id": s.room["id"],
        "required": it.need, "support": {"kind": kind, "id": under, "surface_y_m": elevation + it.elev}, **({"soft": True} if it.soft else {}),
        "asset": {"id": it.key, "model": f"/store/homes/2/{p['file']}", "as_is": True, "license": license_, "source": source, "attribution": credit, "dimensions_m": p["size"], "role": role, "procedural": False},
        "interaction_point_m": list(front), "grade": "inferred",
    }  # fmt: skip


def furnish(house, look, storeys, plan):
    """Every room's things, written into the plan's storeys."""
    for s, out in zip(storeys, house["storeys"], strict=True):
        s["door"] = plan["door"] if s["level"] == 0 else None
        s["gate"] = plan["gate"] if s["level"] == 0 else None
        vault = house["vault"] if house.get("vault") and house["vault"]["storey"] == s["level"] else None
        for room in s["rooms"]:
            fill = ROOMS.get(room["kind"])
            if room["kind"] in ("bedroom", "primary_bedroom"):
                room["closet"] = any(q["kind"] in ("closet", "dressing") and q["extra"].get("ensuite") is room for q in s["rooms"])
            space = Space(room, s, house["id"], look, vault)
            if not fill or not space.walls:
                continue
            fill(space)
            order = sorted(space.items, key=lambda i: (not (i.on is None or isinstance(i.on, str)), i.elev))
            out["objects"] += [record(space, it, n, out["elevation_m"]) for n, it in enumerate(order)]

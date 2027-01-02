"""A fitted kitchen: one run, or two that meet or face each other, of real cabinets; an island or a table where there is room."""

from __future__ import annotations

import itertools
import math

from shapely.geometry import LineString, Point

from .space import PIECES, Item, facing

WIDE = {"fridge": 0.91, "cook": 0.69, "sink": 0.80, "dish": 0.60, "corner": 0.63}
DEEP = 0.645


def _size(key):
    return PIECES[key]["size"]


def runs(s):
    """Stretches of wall a counter can stand at: (wall, from, to)."""
    out = []
    for w in s.walls:
        for p, q in w.free(0.93, 0.0):
            # only as far as a cabinet's depth is free: a counter stops short of a doorway round the corner
            n = max(1, round((q - p) / 0.05))
            good = [s.ok(Item(None, "x", w.at(p + (q - p) * (k + 0.5) / n, DEEP / 2 + 0.006), facing(w.n), size=((q - p) / n - 0.004, 0.9, DEEP - 0.02))) for k in range(n)]
            k = 0
            for yes, same in itertools.groupby(good):
                m = len(list(same))
                if yes and (q - p) * m / n >= 0.85:
                    out.append((w, p + (q - p) * k / n, p + (q - p) * (k + m) / n))
                k += m
    return out


def legs(s, found):
    """Kitchens worth trying: one leg, two that share a corner, two across from each other."""
    for r in found:
        yield [r], None
    for a, b in itertools.permutations(found, 2):
        wa, wb = a[0], b[0]
        cross = abs(wa.n[0] * wb.n[0] + wa.n[1] * wb.n[1])
        if cross < 0.1 and abs(a[2] - wa.length) < 0.06 and b[1] < 0.06 and math.dist(wa.b, wb.a) < 0.08:
            yield [a, b], "corner"
        elif cross > 0.9 and wa.n[0] * wb.n[0] + wa.n[1] * wb.n[1] < 0 and wa.length >= wb.length:
            across = abs((wb.a[0] - wa.a[0]) * wa.n[0] + (wb.a[1] - wa.a[1]) * wa.n[1])
            if 2.25 < across < 3.9:
                yield [a, b], "across"


def fill(length):
    """Base cabinets that fill a length best, widest first; what is left is under 20 cm where it can be."""
    best = []
    for n8 in range(int(length / 0.8) + 1):
        for n6 in range(int((length - n8 * 0.8) / 0.6) + 1):
            n4 = int((length - n8 * 0.8 - n6 * 0.6 + 1e-6) / 0.4)
            used = n8 * 0.8 + n6 * 0.6 + n4 * 0.4
            best.append((round(length - used, 3), n8 + n6 + n4, [0.8] * n8 + [0.6] * n6 + [0.4] * n4))
    return min(best)[2] if best else []


def arrange(run, names, corner_end, corner_start, s, first=None):
    """Lay the named units and the cabinets between them along one leg; the best order by where the windows are."""
    wall, p, q = run
    lo = p + (WIDE["corner"] if corner_start else 0)
    hi = q - (WIDE["corner"] if corner_end else 0)
    length = hi - lo
    need = sum(WIDE[n] for n in names)
    if length < need - 0.001:
        return None
    gaps = fill(length - need)
    spare = length - need - sum(gaps)
    windows = [(a + 0.04, b - 0.04, sill) for a, b, sill, head in wall.blocks if 0.5 < sill < 2.2 and head < 5]
    best, free = None, {}
    units = [*names, *[f"b{round(g * 100)}" for g in gaps]]
    seen = set()
    for order in itertools.permutations(units) if len(units) <= 6 else _some(units):
        if order in seen:
            continue
        seen.add(order)
        t, spots, c = lo + (spare if corner_end else 0), [], 0.0
        for u in order:
            w = WIDE.get(u) or int(u[1:]) / 100
            spots.append((u, t, t + w))
            t += w
        for k, (u, a, b) in enumerate(spots):
            lit = [x for x in windows if min(b, x[1]) - max(a, x[0]) > 0.05]
            before, after = (spots[k - 1][0] if k else None), (spots[k + 1][0] if k + 1 < len(spots) else None)
            ends = (k == 0 and not corner_start) or (k == len(spots) - 1 and not corner_end)
            if u == "fridge":
                c += 0 if ends else 6
                c += 9 * (first is not None and (k == 0) != first)
                if k not in free:  # (it is deeper than the cabinets, and may not stand in a wide way)
                    d = _size("spawn_home_fridge")[2]
                    free[k] = s.ok(Item("spawn_home_fridge", "refrigerator", wall.at((a + b) / 2, d / 2 + 0.006), facing(wall.n)))
                c += 12 * (not free[k])
                at = wall.at((a + b) / 2, 0.36)  # (its bare side is not the first one sees coming in)
                c += 5 * max(0.0, 1.1 - min((math.dist(at, e) for o in s.ways if not o["bare"] for e in (o["a"], o["b"])), default=9))
                c += 30 * bool(lit)
            elif u == "cook":
                c += 9 * bool(lit) + 2.5 * ("fridge" in (before, after)) + 1.5 * (k == 0 or k == len(spots) - 1) + 1.2 * ("sink" in (before, after))
            elif u == "sink":
                c += 1.2 * (k in (0, len(spots) - 1)) + (min(abs((a + b) / 2 - (x[0] + x[1]) / 2) for x in lit) - 1.6 if lit else 0)
            elif u == "dish":
                c += 0 if "sink" in (before, after) else 3
        if best is None or c < best[0]:
            best = (c, spots)
    return best


def _some(units):
    """Orders of a long run: the named units each way round, the cabinets shared out between them."""
    named = [u for u in units if not u.startswith("b")]
    loose = [u for u in units if u.startswith("b")]
    for order in itertools.permutations(named):
        for cut in itertools.product(range(len(named) + 1), repeat=min(3, len(loose))):
            slots = [[] for _ in range(len(named) + 1)]
            for k, b in enumerate(loose):
                slots[cut[k % len(cut)]].append(b)
            yield tuple(itertools.chain.from_iterable([*slots[i], *([order[i]] if i < len(order) else [])] for i in range(len(named) + 1)))


def kitchen(s, short=False):
    """``short``: a row of under three metres in a room one lives in."""
    fin = s.look["kitchen"]
    found = runs(s)
    if short:
        found = [(w, *ends) for w, p, q in found if q - p > 1.52 for ends in ({(p, min(q, p + 2.95)), (max(p, q - 2.95), q)})]
    names = ["fridge", "cook", "sink", "dish"]
    best = None
    for group, how in [([f], None) for f in found] if short else legs(s, found):
        total = sum(q - p for _, p, q in group) - (1.26 if how == "corner" else 0)
        for need in (names, names[:3], names[1:3]):
            if total < sum(WIDE[n] for n in need):
                continue
            splits = [(need, [])] if len(group) == 1 else [(list(a), [x for x in need if x not in a]) for n in range(1, len(need)) for a in itertools.combinations(need, n)]
            for (one, two), first in itertools.product(splits, (None, True, False) if "fridge" in need else (None,)):
                a = arrange(group[0], one, how == "corner", False, s, first)
                b = arrange(group[1], two, False, how == "corner", s, first) if len(group) > 1 else (0, [])
                if not a or not b:
                    continue
                split = 3 * (("sink" in one) != ("dish" in one) and "dish" in need)
                worth = min(total, 5.4) * 2.2 - max(0, total - 6.2) * 1.5
                c = a[0] + b[0] + split - worth + (4 - len(need)) * 5 + (0 if how else 0.8)
                if best is None or c < best[0]:
                    items = build(s, group, how, [a[1], b[1]], fin)
                    if all(s.ok(i) for i in items if i.on is None) and s.walks(items):
                        best = (c, group, how, items)
                    else:
                        continue
    if best is None:
        return small_kitchen(s, fin)
    _, group, how, items = best
    s.put(*items)
    if not any(i.role == "refrigerator" for i in items):
        from .furnish import best_place

        best_place(s, "spawn_home_fridge", lambda w, t, it: -min(it.poly.distance(i.poly) for i in items), None, 0.6, 0.0, role="refrigerator") or best_place(s, "spawn_home_fridge", lambda w, t, it: -min(it.poly.distance(i.poly) for i in items), None, 0.4, 0.0, False, role="refrigerator")
        if not any(i.role == "refrigerator" for i in s.items):  # one behind a cabinet's door, where no wide one fits
            best_place(s, f"kit_{fin}_tall60", lambda w, t, it: -min(it.poly.distance(i.poly) for i in items), None, 0.45, 0.0, role="refrigerator")
        row = [i for i in items if i.tags["unit"][0] == "b" and i.tags["wide"] >= 0.6]
        if not any(i.role == "refrigerator" for i in s.items) and row:  # or in the place of a cabinet of the row, the last one if it may be
            old = max(row, key=lambda i: min(abs(i.tags["t"] - j.tags["t"]) for j in items if j is not i))
            wall, key = old.tags["wall"], f"kit_{fin}_tall60"
            new = Item(key, "refrigerator", wall.at(old.tags["t"], _size(key)[2] / 2 + 0.006), facing(wall.n), need=True)
            new.tags.update(unit="fridge", wall=wall, t=old.tags["t"], wide=0.6, reach=[new.world(0, _size(key)[2] / 2 + 0.4)])
            s.items.remove(old)
            s.solid = [i for i in s.solid if i is not old]
            items[items.index(old)] = new
            s.put(new)
    uppers(s, items, fin)
    on_top(s, items)
    if short:
        return items
    lead = group[0][0]
    eats = any(r["kind"] == "dining" and r.get("unit") == s.room.get("unit") for r in s.storey["rooms"])
    if not island(s, lead, fin) and not eats:
        breakfast(s)
    if s.high > 2.55:
        from .furnish import centre, lights, pictures

        if not any(i.on == "ceiling" for i in s.items):
            lights(s, at=centre(s))
        pictures(s, 1, "kitchen", 1.0)
    return items


def build(s, group, how, spots, fin):
    out = []
    for (wall, _, _), row in zip(group, spots, strict=False):
        for u, a, b in row:
            key = {"fridge": "spawn_home_fridge", "cook": "objaverse:9a4b89d7ff5c482dae835df596fdcc2f", "sink": f"kit_{fin}_sink80", "dish": f"kit_{fin}_dish60"}.get(u) or f"kit_{fin}_base{u[1:]}"
            role = {"fridge": "refrigerator", "cook": "cooker", "sink": "kitchen_sink", "dish": "dishwasher"}.get(u, "counter")
            d = _size(key)[2]
            it = Item(key, role, wall.at((a + b) / 2, d / 2 + 0.006), facing(wall.n), need=u in WIDE)
            it.tags.update(unit=u, wall=wall, t=(a + b) / 2, wide=b - a)
            if u in ("sink", "cook", "fridge"):
                it.tags["reach"] = [it.world(0, d / 2 + 0.4)]
            out.append(it)
    if how == "corner":
        wall, _, q = group[0]
        d = WIDE["corner"]
        it = Item(f"kit_{fin}_corner", "counter", wall.at(q - d / 2 + 0.003, d / 2 + 0.006), facing(wall.n))
        it.tags.update(unit="corner", wall=wall, t=q - d / 2, wide=d)
        out.append(it)
    return out


def uppers(s, items, fin):
    """Wall cabinets and tiles over the counter wherever there is no window, the hood over the cooker."""
    for it in items:
        u, wall, t, w = it.tags["unit"], it.tags["wall"], it.tags["t"], it.tags["wide"]
        bare = lambda low, high: any(p <= t - w / 2 + 0.03 and t + w / 2 - 0.03 <= q for p, q in wall.free(high, 0.0, low))  # noqa: E731, B023
        if u in ("fridge", "corner") or not bare(0.93, 1.43):
            continue
        tile = f"kit_{fin}_splash{60 if u == 'cook' else round(w * 100)}"
        if tile in PIECES:
            s.put(Item(tile, "backsplash", wall.at(t, 0.008), facing(wall.n), 0.915, "wall"))
        if not bare(1.42, 2.2):
            continue
        if u == "cook":
            if s.high > 2.36:
                s.put(Item("kit_hood", "range_hood", wall.at(t, 0.24), facing(wall.n), 1.58, "wall"))
        else:
            s.put(Item(f"kit_{fin}_upper{round(w * 100)}", "kitchen_upper", wall.at(t, 0.19), facing(wall.n), 1.42, "wall"))


def on_top(s, items):
    from .furnish import set_on, small

    plain = [i for i in items if i.tags["unit"][0] == "b" or i.tags["unit"] in ("dish", "corner")]
    plain.sort(key=lambda i: s.rand(f"top{i.tags['t']:.1f}"))
    things = [("toaster", 0), ("knife_block", 0.5), ("basket", 0), ("kettle", 0), ("microwave", 0), ("plant_small", 0.3), ("canister", -0.4), ("bottle", 0.6)]
    things.sort(key=lambda t: s.rand("thing" + t[0]))
    for it, (kind, fx) in zip(plain, things[: 2 + len(plain) // 2], strict=False):
        key = small(s, kind, "kitchen", lambda p: p["size"][1] < 0.42)
        if key:
            set_on(s, it, key, fx, -0.35 if kind != "microwave" else -0.5)


def island(s, lead, fin):
    """An island before the longest run, with a metre to walk all round and stools on its far side."""
    found = []
    for key in (f"kit_{fin}_island200", f"kit_{fin}_island150", f"kit_{fin}_island120"):
        w, _, d = _size(key)
        stool = s.choose("bar_stool", s.look["wood"], lambda p: 0.55 < p["size"][1] < 1.1, 0.4)[0]
        for t in [lead.length * k / 16 for k in range(2, 15)]:
            for off in (0.645 + 1.1 + d / 2, 0.645 + 0.95 + d / 2):
                it = Item(key, "kitchen_island", lead.at(t, off), facing(lead.n))
                if not s.ok(it, 0.0, keep=False) or s.shut_keep.intersects(it.rect(-0.05)):
                    continue
                round_ = it.rect(0.8)
                if round_.intersection(s.all_round).area < round_.area * 0.985 or any(o.poly.intersects(round_) for o in s.solid if o.role not in ("dining_chair",)):
                    continue
                found.append((w * 2 - abs(t - lead.length / 2), it, stool))
        if found:
            break
    for _, it, stool in sorted(found, key=lambda f: -f[0])[:4]:
        if not s.walks([it]):
            continue
        s.put(it)
        n = 3 if it.size[0] > 1.8 else 2 if it.size[2] > 0.8 else 0
        for k in range(n):
            s.try_put(Item(stool, "bar_stool", it.world((k - (n - 1) / 2) * 0.6, it.size[2] / 2 + 0.06), it.rot + 180), pad=-0.16)
        from .furnish import lights, set_on, small

        set_on(s, it, small(s, "basket" if s.rand("isl") < 0.5 else "bowl", "island"), 0.35, 0)
        for k in (-1, 1):
            pend = small(s, "pendant")
            at = it.world(k * it.size[0] * 0.27, 0)
            if s.high - _size(pend)[1] > 1.75:
                lights(s, pend, at)
        return it
    return None


def breakfast(s):
    """A small table in the kitchen itself, if it leaves room to cook."""
    from .furnish import set_on, small

    for key in sorted(s.choose("dining_table", s.look["wood"]), key=lambda k: _size(k)[0] * _size(k)[2])[:2]:
        chair = s.choose("dining_chair", s.look["wood"], None, 1)[0]
        best = None
        x0, y0, x1, y1 = s.floor.bounds
        for i in range(1, 14):
            for j in range(1, 14):
                at = (x0 + (x1 - x0) * i / 14, y0 + (y1 - y0) * j / 14)
                if not s.floor.contains(Point(at)):
                    continue
                t = Item(key, "dining_table", at, facing(s.walls[0].n))
                if not s.ok(t):
                    continue
                near = min((t.poly.distance(o.poly) for o in s.solid), default=2)
                ring = t.rect(0.62)
                lost = 1 - ring.intersection(s.floor).area / ring.area
                if near < 0.95 or lost > 0.3:
                    continue
                window = min((Point(at).distance(LineString([q["a"], q["b"]])) for q in s.windows), default=3)
                c = lost * 2 + window * 0.3
                if best is None or c < best[0]:
                    best = (c, t)
        before = s.kept()
        if best and s.try_put(best[1]):
            t = best[1]
            sat = 0
            cd = _size(chair)[2]
            for turn in (0, 90, 180, 270):
                r = math.radians(turn)
                lx, lz = -math.sin(r) * (t.size[0] / 2 + cd / 2 - 0.18), math.cos(r) * (t.size[2] / 2 + cd / 2 - 0.18)
                it = Item(chair, "dining_chair", t.world(lx, lz), t.rot + turn + 180)
                if s.floor.contains(it.poly) and not s.keep.intersects(it.poly) and not any(o is not t and o.poly.intersects(it.poly) for o in s.solid) and s.walks([it]):
                    s.put(it)
                    sat += 1
            if not sat:  # (a table nobody can sit at is in the way)
                s.back(before)
                continue
            set_on(s, t, small(s, "vase", "breakfast"), 0, 0)
            return t
    return None


def small_kitchen(s, fin):
    """No wall long enough for a run: what fits, each on its own."""
    from .furnish import best_place

    items = []
    for key, role in ((f"kit_{fin}_sink80", "kitchen_sink"), ("objaverse:9a4b89d7ff5c482dae835df596fdcc2f", "cooker"), ("spawn_home_fridge", "refrigerator"), (f"kit_{fin}_base60", "counter"), (f"kit_{fin}_base40", "counter")):
        last = items[-1] if items else None
        it = best_place(s, key, lambda w, t, it, last=last: -it.poly.distance(last.poly) if last else -t, None, 0.6, 0.0, role=role)
        if it:
            items.append(it)
    if not any(i.role == "refrigerator" for i in items) and (it := best_place(s, f"kit_{fin}_tall60", lambda w, t, it: -t, None, 0.45, 0.0, role="refrigerator")):
        items.append(it)
    return items


def laundry(s):
    """Washer and dryer side by side, a shelf of linen, a basket."""
    from .furnish import best_place, corner, in_corner, shelf, small

    wash = next((i for front in (0.6, 0.45) if (i := best_place(s, "spawn_home_washer", lambda w, t, it: -corner(w, t, it.size[0]), None, front, 0.0))), None)
    if wash:
        dry = best_place(s, "kiln:clothes_dryer", lambda w, t, it: 2 - 4 * it.poly.distance(wash.poly), None, 0.45, 0.0)
        if not dry:  # one on the other
            s.put(Item("kiln:clothes_dryer", "clothes_dryer", wash.at, wash.rot, wash.size[1], wash))
        for it in [i for i in (wash, dry) if i and dry]:  # cupboards over the machines
            s.put(Item(f"kit_{s.look['kitchen']}_upper60", "kitchen_upper", it.world(0, -it.size[2] / 2 + _size(f"kit_{s.look['kitchen']}_upper60")[2] / 2 + 0.005), it.rot, 1.45, "wall"))
    fin = s.look["kitchen"]
    sink = best_place(s, f"kit_{fin}_sink80", lambda w, t, it: -corner(w, t, it.size[0]), None, 0.6, 0.0, role="kitchen_sink") if s.floor.area > 5.5 else None
    if sink:
        best_place(s, f"kit_{fin}_tall60", lambda w, t, it: -it.poly.distance(sink.poly), None, 0.5, 0.0)
    if s.floor.area > 8 or not sink or not wash:  # linen and boxes where there is no room for more than the machines
        shelf(s, "linen", most=2, front=0.42)
    in_corner(s, small(s, "laundry_basket"), "laundry")

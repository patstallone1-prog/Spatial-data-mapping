"""A cut storey made into rooms: what the cut left over joined on, kinds given, ways through cased."""

from __future__ import annotations

import itertools
import math

from shapely.geometry import LineString, MultiLineString, box
from shapely.ops import linemerge, unary_union

from .lot import biggest, both, pieces, tidy

PUBLIC = ("living", "dining", "kitchen", "family")
SERVICE = ("full_bathroom", "toilet", "utility", "closet")


def shared(a, b):
    """The straight stretches two rooms have in common, longest first."""
    line = both(a["poly"].buffer(0.012, join_style=2), b["poly"].exterior)
    lines = [g for g in getattr(line, "geoms", [line]) if isinstance(g, LineString) and g.length > 0.05]
    if not lines:
        return []
    merged = linemerge(MultiLineString(lines)) if len(lines) > 1 else lines[0]
    out = []
    for g in getattr(merged, "geoms", [merged]):
        pts = list(g.simplify(0.012).coords)
        out += [(p, q) for p, q in itertools.pairwise(pts) if math.dist(p, q) > 0.06]
    return sorted(out, key=lambda s: -math.dist(*s))


def light(room, windows):
    """Metres of window a room has."""
    got = 0.0
    for w in windows:
        mid = ((w["a"][0] + w["b"][0]) / 2 - w["normal"][0] * 0.3, (w["a"][1] + w["b"][1]) / 2 - w["normal"][1] * 0.3)
        if room["poly"].buffer(0.05).contains(_pt(mid)):
            got += w["w"]
    return got


def _pt(p):
    from shapely.geometry import Point

    return Point(p)


def narrowest(poly):
    """The widest square's side that fits somewhere inside, near enough."""
    lo, hi = 0.0, 8.0
    for _ in range(9):
        mid = (lo + hi) / 2
        if poly.buffer(-mid / 2, join_style=2).is_empty:
            hi = mid
        else:
            lo = mid
    return lo


def join_rest(region, rooms, hall, stair):
    """Every bit of floor the cut left over goes to a room, or is one."""
    taken = [hall["poly"], *(r["poly"] for r in rooms), *([stair] if stair is not None else [])]
    rest = region.difference(unary_union([t.buffer(0.004, join_style=2) for t in taken]))
    rest = [p for p in pieces(rest) if p.area > 0.02]
    for bit in sorted(rest, key=lambda p: -p.area):
        bit = biggest(bit.buffer(0.008, join_style=2).intersection(region).difference(unary_union(taken)))
        if bit is None:
            continue
        me = {"poly": bit}
        sides = [(sum(math.dist(*s) for s in shared(me, r)), r) for r in [*rooms, hall]]
        sides = [(n, r) for n, r in sides if n > 0.3 and r["cls"] != "garage"]
        if not sides:
            continue
        wide = narrowest(bit)
        if bit.area > 7.5 and wide > 2.3:
            rooms.append({"poly": bit, "cls": "room", "extra": {"rest": True}})
            taken.append(bit)
            continue
        if bit.area > 2.8 and wide > 1.45:
            rooms.append({"poly": bit, "cls": "service", "extra": {"rest": True}})
            taken.append(bit)
            continue
        # a nook: to the room it makes the least crooked
        def crooked(r, bit=bit):
            u = r["poly"].union(bit)
            return 1 - u.area / u.envelope.area

        _, to = min(sides, key=lambda t: (crooked(t[1]) - 0.25 * (t[1] is hall) - 0.1 * min(t[0], 3)))
        to["poly"] = tidy(biggest(to["poly"].union(bit.buffer(0.006, join_style=2)).intersection(region)), 0.008)
    return rooms


def split_zone(room, windows, mouths=(), share=0.5, least=8.0):
    """An open room as two zones, cut across its long side clear of its windows."""
    p = room["poly"]
    x0, y0, x1, y1 = p.bounds
    along = x1 - x0 >= y1 - y0
    lo, hi = (x0, x1) if along else (y0, y1)
    best = None
    for k in range(31):
        t = lo + (hi - lo) * (0.28 + 0.44 * k / 30)
        bad = sum(1 for w in windows if min(w["a"][0 if along else 1], w["b"][0 if along else 1]) - 0.1 < t < max(w["a"][0 if along else 1], w["b"][0 if along else 1]) + 0.1)
        score = abs((t - lo) / (hi - lo) - share) + bad * 0.15
        for a, b in mouths:  # the hall's mouth stays whole enough for a way into one of the two
            m0, m1 = sorted((a[0 if along else 1], b[0 if along else 1]))
            if m0 < t < m1 and max(t - m0, m1 - t) < 1.1:
                score += 2
        if best is None or score < best[0]:
            best = (score, t)
    t = best[1]
    one = box(x0 - 1, y0 - 1, t, y1 + 1) if along else box(x0 - 1, y0 - 1, x1 + 1, t)
    a, b = biggest(p.intersection(one)), biggest(p.difference(one))
    return ({**room, "poly": a}, {**room, "poly": b}) if a is not None and b is not None and min(a.area, b.area) > least else None


def bare_wall(room, others, windows):
    """The longest straight stretch of a room's outline that is a wall without a window."""
    line = LineString(room["poly"].simplify(0.02).exterior.coords)
    for o in others:
        if o is not room:
            line = line.difference(o["poly"].buffer(0.05))
    for w in windows:
        line = line.difference(LineString([w["a"], w["b"]]).buffer(0.1))
    best = 0.0
    for g in getattr(line, "geoms", [line]):
        pts = list(g.coords)
        best = max([best, *(math.dist(p, q) for p, q in itertools.pairwise(pts))])
    return best


def zones(rooms, windows, street, hall=None):
    """Living, dining, kitchen (and a family room or library) among the storey's open rooms."""
    rooms = list(rooms)
    want_zones = 3 if sum(r["poly"].area for r in rooms) > 40 else 2
    while len(rooms) < want_zones:
        big = max(rooms, key=lambda r: r["poly"].area)
        rest = [r for r in rooms if r is not big]
        if big["poly"].area < 15:
            break
        cut = split_zone(big, windows, shared(big, hall) if hall else (), 0.6 if len(rooms) == 1 else 0.5)
        if not cut:
            break
        group = big.get("open") or object()
        for c in cut:
            c["open"] = group
        rooms = [*rest, *cut]
    n = len(rooms)
    if n == 1:
        rooms[0]["kind"] = "living"
        rooms[0]["studio"] = True
        return rooms
    touch = {}
    for i, j in itertools.combinations(range(n), 2):
        s = shared(rooms[i], rooms[j])
        touch[i, j] = touch[j, i] = math.dist(*s[0]) if s else 0.0
    area = [r["poly"].area for r in rooms]
    lit = [light(r, windows) for r in rooms]
    far = [r["poly"].centroid.distance(_pt(street)) if street else 0 for r in rooms]
    bare = [bare_wall(r, rooms, windows) for r in rooms]
    want = {"living": 26, "dining": 15, "kitchen": 14}
    best = None
    for pick in itertools.permutations(range(n), min(3, n)):
        names = ("living", "kitchen", "dining")[: len(pick)]
        c = 0.0
        for k, name in zip(pick, names, strict=False):
            c += abs(area[k] - want[name]) / want[name] * (2.0 if name == "living" else 1.4)
            c += {"living": 5.0, "dining": 0.8, "kitchen": 0.6}[name] * (lit[k] < 0.8)
        if len(pick) > 1:  # a kitchen needs a straight wall for its counter
            c += 2.2 * max(0.0, 3.6 - bare[pick[1]])
        if len(pick) > 2:
            liv, kit, din = pick
            c += 2.6 * (touch.get((kit, din), 0) < 1.3) + 0.8 * (touch.get((liv, din), 0) < 1.3)
        c += 0.03 * far[pick[0]]
        if best is None or c < best[0]:
            best = (c, dict(zip(pick, names, strict=False)))
    names = best[1]
    spare = ["family", "library", "office", "music", "games"]
    for i, r in sorted(enumerate(rooms), key=lambda t: -t[1]["poly"].area):
        r["kind"] = names.get(i) or next((k for k in spare if not any(q.get("kind") == k for q in rooms)), "library")
    return rooms


def private(rooms, services, windows, seed, beds=9):
    """Bedrooms: the best one the parents' room, a child's, the rest guests' or a study; dark rooms are not bedrooms."""
    lit = [r for r in rooms if light(r, windows) > 0.5]
    if not lit and rooms:  # better a bedroom without a window than none
        lit = [max(rooms, key=lambda r: r["poly"].area)]
    dark = [r for r in rooms if r not in lit]
    lit.sort(key=lambda r: -(r["poly"].area + 5 * any(s["extra"].get("ensuite") is r for s in services)))
    for k, r in enumerate(lit):
        r["kind"] = "primary_bedroom" if k == 0 else "bedroom"
        r["use"] = None
    for k, r in enumerate(lit[1:]):
        r["use"] = ("child", "guest", "child", "guest")[(k + seed) % 4]
    # more rooms than one household sleeps in: a study, a playroom, and so on
    more = ["office", "games", "library", "music", "studio"]
    more = more[seed % 2 :] + more[: seed % 2]
    keep = max(1, min(beds, len(lit) if len(lit) < 4 else len(lit) - 1))
    for k, r in enumerate(lit[keep:]):
        r["kind"], r["use"] = more[k % len(more)], None
    spare = ["media", "library", "office", "games", "dressing"] if seed % 2 else ["office", "media", "library", "games", "dressing"]
    for k, r in enumerate(sorted(dark, key=lambda r: -r["poly"].area)):
        r["kind"] = spare[k % len(spare)]


def serve(services, rooms, hall, name, seed):
    """Bathrooms, a laundry, closets. Each floor's first bathroom is off the hall."""
    hallside = [s for s in services if any(math.dist(*t) > 0.95 for t in shared(s, hall)) and not s["extra"].get("ensuite")]
    own = [s for s in services if s not in hallside]
    for s in own:
        s["kind"] = "full_bathroom" if s["poly"].area > 3.4 else "closet"
        s["own"] = True
    hallside.sort(key=lambda s: abs(s["poly"].area - 5.5))
    if name == "public":
        order = ["toilet", "utility", "closet", "pantry", "closet"]
    elif name == "ground":
        order = ["full_bathroom", "utility", "closet", "storage", "closet"]
    else:
        order = ["full_bathroom", "utility", "full_bathroom", "closet", "closet"]
    for k, s in enumerate(hallside):
        s["kind"] = order[min(k, len(order) - 1)]
        if s["kind"] in ("closet", "pantry", "storage") and s["poly"].area > 4:
            s["kind"] = "office" if s["poly"].area > 6.8 and narrowest(s["poly"]) > 2.1 else "dressing"
        # a second bathroom beside the parents' room is theirs
        if s["kind"] == "full_bathroom" and k > 0:
            for r in rooms:
                if r.get("kind") == "primary_bedroom" and any(math.dist(*t) > 1.0 for t in shared(s, r)):
                    s["own"], s["extra"]["ensuite"] = True, r

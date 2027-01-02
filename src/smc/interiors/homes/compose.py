"""The plan put together: flats inside storeys, ways through, walls, stairs, the vault's spot (docs/230-homes.md)."""

from __future__ import annotations

import math

from shapely.geometry import LineString, Point, box
from shapely.ops import unary_union

from . import finish as F
from . import plan as P
from .lot import Frame, biggest, pieces, tidy

NIB = 0.13  # of wall left beside a way through
WIDE = {"living", "dining", "kitchen", "family", "library", "music", "games"}
OPEN = {"living", "dining", "kitchen", "family"}
PRIVATE = {"primary_bedroom", "bedroom", "full_bathroom", "toilet", "closet", "garage"}


def world_rooms(rooms, frame):
    for r in rooms:
        r["poly"] = frame.world_poly(r["poly"])
    return rooms


def small(region, windows, door, seed):
    """A floor too small or too odd for a hall: one open room, and a bathroom in its darkest corner."""
    frame = Frame(list(region.exterior.coords))
    local = tidy(frame.local_poly(region), 0.01)
    x0, y0, x1, y1 = local.bounds
    at = frame.local(door["at"]) if door else None
    wins = [P.local_window(w, frame) for w in windows]
    best = None
    for w, d in ((2.3, 1.9), (1.9, 2.3), (1.7, 1.7)):
        for i in range(13):
            for j in range(13):
                x, y = x0 + (x1 - x0 - w) * i / 12, y0 + (y1 - y0 - d) * j / 12
                b = box(x, y, x + w, y + d)
                part = b.intersection(local)
                if part.area < b.area * 0.97:
                    continue
                left = pieces(local.difference(b))
                if not left or left[0].area < 9 or sum(g.area for g in left) - max(g.area for g in left) > 1.2:
                    continue
                c = F.light({"poly": b}, wins) * 2 - b.boundary.intersection(local.boundary.buffer(0.03)).length + (3 if at and b.distance(Point(at)) < 1.3 else 0) - w * d * 0.3
                if best is None or c < best[0]:
                    best = (c, b)
        if best:
            break
    main = {"poly": local, "cls": "room", "extra": {}, "kind": "living", "studio": True, "unit": None}
    if not best:
        return world_rooms([main], frame), frame
    bath = {"poly": best[1], "cls": "service", "extra": {"ensuite": main}, "own": True, "kind": "full_bathroom", "unit": None}
    main["poly"] = biggest(local.difference(best[1]))
    zoned = F.zones([main], wins, at) if main["poly"].area > 24 else [main]
    for z in zoned:
        z.setdefault("unit", None)
    touching = max(zoned, key=lambda z: sum(math.dist(*s) for s in F.shared(bath, z)))
    bath["extra"]["ensuite"] = touching
    return world_rooms([*zoned, bath], frame), frame


def storeys(home):
    """Every storey: {level, elevation, height, rooms, openings, walls, windows, frame}, and the stairs."""
    plan = P.plan_house(home)
    heights, out = plan["heights"], []
    # bedrooms: as many as one household of this size has, over all its private storeys
    beds = max(2, min(6, round(plan["region"].area * len(heights) / 75)))
    door = plan["door"]
    for level, height in enumerate(heights):
        rooms, stair = [], None
        frame = Frame(home["footprint"]["coordinates"][0])
        if not plan["parts"]:
            got, frame = small(plan["region"], plan["windows"][level], door if level == 0 else None, plan["seed"])
            rooms += got
        for k, part in enumerate(plan["parts"]):
            if k and part.get("level") != level:
                continue
            at, name = (level, plan["names"][level]) if not k else (0, part["name"])
            here, box_ = P.rooms_of(part, at, name, door["at"] if door and level == 0 else None, plan["seed"] + level * 3, beds=max(1, beds))
            if name in ("private", "flat"):
                beds -= sum(1 for r in here if r.get("kind") in ("primary_bedroom", "bedroom"))
            if box_ is not None:
                stair = part["frame"].world_poly(box_)
            rooms += world_rooms(here, part["frame"])
        if plan["names"][level] == "flats":
            tenants(rooms, plan, level)
        rooms = [x for r in rooms for x in (flat_rooms(r, rooms, plan, level) if r["cls"] == "flat" else [r])]
        for i, r in enumerate(rooms):
            r["id"] = f"{home['id']}:L{level}:{'hall' if r['cls'] == 'hall' and i == 0 else f'R{i}'}"
        s = {"level": level, "elevation": sum(heights[:level]), "height": height, "rooms": rooms, "windows": plan["windows"][level], "frame": frame, "stair": stair, "name": plan["names"][level]}
        ways(s, plan, home)
        while s["closed"] and join_closed(s):
            ways(s, plan, home)
        out.append(s)
    return out, plan


def tenants(rooms, plan, level):
    """What the cut of a storey of flats left over: a studio where there is a window, else what the whole house shares."""
    spare = ["utility", "office", "library", "games", "office", "library"]
    left = [r for r in rooms if r["cls"] == "room" and r.get("kind") in ("utility", "garage", "storage")]
    for r in sorted(left, key=lambda r: -r["poly"].area):
        lit = P.within(plan["windows"][level], r["poly"])
        hall = next(q for q in rooms if q["cls"] == "hall")
        if F.narrowest(r["poly"]) < 2.2 and r["poly"].area > 5 and F.shared(r, hall):  # a strip by the stair: a wider landing
            hall["poly"] = tidy(biggest(hall["poly"].union(r["poly"].buffer(0.006, join_style=2)).intersection(plan["region"])), 0.008)
            rooms[:] = [q for q in rooms if q is not r]
            continue
        if lit and r["poly"].area > 21 and F.narrowest(r["poly"]) > 3.0:
            r["cls"], r["kind"] = "flat", None
        elif level or lit:
            r["kind"] = spare.pop(0) if spare else "office"
            if r["kind"] == "utility" and r["poly"].area > 13:
                r["kind"] = spare.pop(0)


def flat_rooms(flat, rooms, plan, level):
    """A flat's own rooms, off the building's hall."""
    hall = max((r for r in rooms if r["cls"] == "hall"), key=lambda h: sum(math.dist(*s) for s in F.shared(flat, h)))
    sides = F.shared(flat, hall)
    windows = P.within(plan["windows"][level], flat["poly"])
    unit = f"{level}{chr(65 + sum(1 for r in rooms if r.get('numbered')) % 26)}"
    flat["numbered"] = True
    best = None
    if sides:
        (a, b) = sides[0]
        length = math.dist(a, b)
        ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
        n = (-uy, ux)
        mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        if not flat["poly"].contains(Point(mid[0] + n[0] * 0.3, mid[1] + n[1] * 0.3)):
            n = (uy, -ux)
        for t in sorted({max(0.7, min(length - 0.7, length * k)) for k in (0.1, 0.35, 0.65, 0.9)}):
            p = (a[0] + ux * t, a[1] + uy * t)
            got = P.solve(list(flat["poly"].exterior.coords), [windows], ["flat"], [3.0], [(p, n, None)], deep=1)
            if got and (best is None or got["cost"] < best[0]["cost"]):
                best = (got, p)
    if best is None:
        got, _ = small(flat["poly"], windows, None, plan["seed"])
        for r in got:
            r["unit"] = unit
        return got
    got, p = best
    here, _ = P.rooms_of(got, 0, "flat", p, plan["seed"] + len(rooms), unit)
    return world_rooms(here, got["frame"])


def passing(r, q):
    """What it costs to reach ``r`` through ``q`` when no hall serves it."""
    if r.get("unit") != q.get("unit") and (q["cls"] != "hall" or q.get("unit") is not None):
        return None  # never through a neighbour's flat
    if q["cls"] == "hall":
        return 0
    return {"full_bathroom": 9, "toilet": 9, "closet": 8, "primary_bedroom": 6, "bedroom": 6, "garage": 5}.get(q["kind"], 1)


def reach_all(s, rooms, index, between, cut, reached):
    """No room that has a side to be entered by is left without a way in."""
    for _ in range(3 * len(rooms)):
        got = reached()
        options = []
        for r in (r for r in rooms if id(r) not in got):
            for q in rooms:
                if id(q) in got and between(r, q) and (c := passing(r, q)) is not None:
                    length = math.dist(*between(r, q)[0])
                    if length < 0.75 + 2 * NIB:
                        continue
                    first = 0 if r["cls"] == "hall" else 0.5 if r["kind"] in OPEN else 1.5 if r["kind"] not in PRIVATE else 3
                    options.append((c + first - min(length, 3) * 0.1, index[id(r)], index[id(q)]))
        if not options or not cut(rooms[min(options)[1]], rooms[min(options)[2]], 0.9):
            break
    got = reached()
    s["closed"] = [r for r in rooms if id(r) not in got]


def join_closed(s):
    """A room no way fits into becomes part of the room it has the longest side with."""
    rooms = s["rooms"]
    for r in s["closed"]:
        near = [(sum(math.dist(*t) for t in F.shared(r, q)) - (3 if q["kind"] in PRIVATE and r["kind"] not in PRIVATE else 0) - (50 if q.get("unit") != r.get("unit") else 0), k) for k, q in enumerate(rooms) if q is not r and F.shared(r, q)]
        if not near:
            continue
        q = rooms[max(near)[1]]
        big, little = (q, r) if q not in s["closed"] or q["poly"].area >= r["poly"].area else (r, q)
        big["poly"] = tidy(biggest(unary_union([big["poly"].buffer(0.006, join_style=2), little["poly"].buffer(0.006, join_style=2)]).buffer(-0.006, join_style=2)), 0.008)
        s["rooms"] = [x for x in rooms if x is not little]
        for x in s["rooms"]:
            if x["extra"].get("ensuite") is little:
                x["extra"]["ensuite"] = big
        return True
    return False


def ways(s, plan, home):
    """The ways through, and the walls that are left."""
    rooms = s["rooms"]
    halls = [r for r in rooms if r["cls"] == "hall"]
    sides = {}
    for i, a in enumerate(rooms):
        for j in range(i + 1, len(rooms)):
            got = F.shared(a, rooms[j])
            if got:
                sides[i, j] = got
    made = []
    index = {id(r): i for i, r in enumerate(rooms)}

    def between(a, b):
        i, j = index[id(a)], index[id(b)]
        return sides.get((min(i, j), max(i, j)), [])

    def cut(a, b, width, kind="doorway", bare=False, seg=None):
        """A way through the longest side two rooms share: near the end of it, or wide ones in its middle."""
        lines = [seg] if seg else between(a, b)
        for p, q in lines:
            length = math.dist(p, q)
            w = min(width, length - 2 * NIB) if not bare else length
            if w < 0.74:
                continue
            ux, uy = (q[0] - p[0]) / length, (q[1] - p[1]) / length
            if bare or w > 1.3:
                t = (length - w) / 2
            else:
                options = [NIB, length - w - NIB, (length - w) / 2]
                centre = unary_union([h["poly"] for h in halls]).centroid if halls else a["poly"].centroid

                def near(t):
                    m = Point(p[0] + ux * (t + w / 2), p[1] + uy * (t + w / 2))
                    return centre.distance(m) + (1.2 if t == options[2] else 0) + sum(4 for o in made if Point(o["mid"]).distance(m) < (o["width"] + w) / 2 + 0.25)

                t = min(options, key=near)
            m0, m1 = (p[0] + ux * t, p[1] + uy * t), (p[0] + ux * (t + w), p[1] + uy * (t + w))
            made.append({"rooms": (a, b), "a": m0, "b": m1, "width": w, "type": "full_access" if w > 1.5 else "doorway", "bare": bare, "mid": ((m0[0] + m1[0]) / 2, (m0[1] + m1[1]) / 2)})
            return True
        return False

    joined = {id(r) for r in halls[:1]} or {id(min(rooms, key=lambda r: r["poly"].distance(Point(plan["door"]["at"])) if plan["door"] and s["level"] == 0 else -r["poly"].area))}
    # halls that meet (a wing's, a flat's with the building's) run into one another
    todo = halls[1:]
    for _ in range(len(todo) + 1):
        for h in list(todo):
            for g in halls:
                if id(g) in joined and between(h, g):
                    flat = h.get("unit") != g.get("unit")
                    if cut(h, g, 1.0 if flat else 9, bare=not flat):
                        joined.add(id(h))
                        todo.remove(h)
                        break
    spec = [r for r in rooms if r["cls"] != "hall"]
    # the open rooms: to each other without a wall where they are one space, else by a wide cased way
    for i, a in enumerate(spec):
        for b in spec[i + 1 :]:
            if a["kind"] in WIDE and b["kind"] in WIDE and a.get("unit") == b.get("unit") and between(a, b):
                length = math.dist(*between(a, b)[0])
                one = a.get("open") is not None and a.get("open") is b.get("open")
                if length < 1.0 or not ((a["kind"] in OPEN and b["kind"] in OPEN) or one):
                    continue
                loose = one or ({a["kind"], b["kind"]} == {"kitchen", "dining"} and plan["seed"] % 3 != 0) or ({a["kind"], b["kind"]} == {"living", "dining"} and plan["seed"] % 3 == 1)
                cut(a, b, min(2.6, length - 0.5), bare=loose and length > 1.6)
    for r in spec:
        if r.get("own"):
            continue
        for h in halls:
            if h.get("unit") != r.get("unit") or id(h) not in joined:
                continue
            length = math.dist(*between(r, h)[0]) if between(r, h) else 0
            if length < 0.95:
                continue
            width = {"closet": 0.8, "toilet": 0.8, "full_bathroom": 0.84, "garage": 0.9}.get(r["kind"], 0.9)
            if r["kind"] in WIDE and length > 2.0:
                width = min(2.2, length - 0.5) if r["kind"] in OPEN else 1.4
            if cut(r, h, width):
                joined.add(id(r))
                break
    # what the hall does not reach: through a room one may walk through; a bathroom or closet from its bedroom
    def reached():
        got = set(joined)
        grew = True
        while grew:
            grew = False
            for o in made:
                a, b = (id(x) for x in o["rooms"])
                if (a in got) != (b in got):
                    got |= {a, b}
                    grew = True
        return got

    for strict in (True, False):
        for _ in range(4):
            got = reached()
            for r in spec:
                if id(r) in got:
                    continue
                to = r["extra"].get("ensuite")
                near = sorted(((math.dist(*between(r, q)[0]), k, q) for k, q in enumerate(rooms) if q is not r and between(r, q) and id(q) in got), key=lambda t: -t[0])
                near = [(n, q) for n, _, q in near if n > 0.95 and q["kind"] not in ("full_bathroom", "toilet", "closet", "garage", "utility") or q is to]
                if to is not None and any(q is to for _, q in near):
                    near = [(n, q) for n, q in near if q is to]
                elif strict and not r.get("own") and r["cls"] not in ("service", "closet"):
                    near = [(n, q) for n, q in near if q["kind"] in P.THROUGH]
                for n, q in near:
                    private = q["kind"] in PRIVATE
                    if private and r["cls"] == "room" and r["kind"] not in OPEN:
                        r["kind"] = "dressing"  # a bedroom's own sitting room, wide open to it
                    if cut(r, q, (1.7 if r["cls"] == "room" and n > 2.4 else 0.86)):
                        got = reached()
                        break
    reach_all(s, rooms, index, between, cut, reached)
    s["openings"] = made
    if s["stair"] is not None:
        s["stair_room"] = {"poly": s["stair"], "cls": "stair", "kind": "stair", "unit": None, "extra": {}, "id": f"{home['id']}:L{s['level']}:stair"}
    # walls: along every side two rooms share, less the ways through it
    walls = []
    full = [*rooms, *([s["stair_room"]] if s["stair"] is not None else [])]
    for i, a in enumerate(full):
        for b in full[i + 1 :]:
            if {"stair", "hall"} == {a["cls"], b["cls"]} and a.get("unit") == b.get("unit"):
                continue
            for p, q in F.shared(a, b):
                line = LineString([p, q])
                for o in made:
                    if {id(x) for x in o["rooms"]} == {id(a), id(b)}:
                        line = line.difference(LineString([o["a"], o["b"]]).buffer(0.02, cap_style=2).buffer(1e-6))
                for g in getattr(line, "geoms", [line]):
                    if g.length > 0.03:
                        walls.append({"a": g.coords[0], "b": g.coords[-1], "rooms": (a, b)})
    s["walls"] = walls

"""The plan put together: flats inside storeys, ways through, walls, stairs, the vault's spot (docs/230-homes.md)."""

from __future__ import annotations

import itertools
import math

from shapely import affinity
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

from . import finish as F
from . import household
from . import names as N
from . import plan as P
from .lot import Frame, biggest, both, less, pieces, tidy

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
                c = F.light({"poly": b}, wins) * 2 - b.boundary.intersection(local.boundary.buffer(0.03)).length + (3 if at and b.distance(Point(at)) < 1.3 else 0) - w * d * 0.3 - 0.6 * left[0].buffer(-1.1, join_style=2).area  # (what is left is one room, not a ring about it)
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
        settle(rooms)
        necks(rooms, stair)
        settle(rooms)
        ends(rooms, stair, plan["windows"][level], door if level == 0 else None)
        strips(rooms)
        if plan["names"][level] == "flats" and level == 0:
            car_park(rooms, plan["windows"][level])
        sized(rooms, plan["windows"][level])
        household.complete(rooms, plan["windows"][level], split, alone=(len(heights) == 1 or (not plan["parts"] and not level)) and plan["names"][level] != "flats", open_=plan["names"][level] in ("public", "flat"))
        for r in rooms:
            if r["poly"].area < 3.2 and r["cls"] not in ("hall", "closed") and r["kind"] not in ("toilet", "full_bathroom", "closet"):
                r["kind"] = "closet"
        for i, r in enumerate(rooms):
            r["id"] = f"{home['id']}:L{level}:{'hall' if r['cls'] == 'hall' and i == 0 else f'R{i}'}"
        s = {"level": level, "elevation": sum(heights[:level]), "height": height, "ceiling": ceiling_of(plan["windows"][level], height), "rooms": rooms, "windows": plan["windows"][level], "frame": frame, "stair": stair, "name": plan["names"][level]}
        ways(s, plan, home)
        while s["closed"] and join_closed(s):
            ways(s, plan, home)
        for r in rooms:  # (what took in a shut neighbor may be far too large for what it is called)
            if r["cls"] == "service" and r["poly"].area > 1.3 * LARGEST.get(r["kind"], math.inf):
                r["kind"] = fitting(r, bool(P.within(plan["windows"][level], r["poly"])))
                r["cls"] = "room"
        if s["name"] == "flats" and level == 0:
            cellars(s, plan["gate"])
        shut(s, len(heights) > 1 and stair is None and level > 0)
        out.append(s)
    N.named(out, plan, plan["seed"])
    return out, plan


def ceiling_of(windows, height, usual=2.75, over=0.22):
    """How high a storey's ceiling hangs over its floor. The storeys are as far apart as the front's windows say, 3.5 m and more
    in many an old house: rooms that high look empty whatever stands in them. Hung at a usual height, and over every window's head
    with its curtain rod; the stair goes up through it."""
    full = height - 0.15
    want = max(usual, *(w["head"] + over for w in windows)) if windows else usual
    return full if full - want < 0.2 else round(want, 3)


def cellars(s, gate, most=45.0):
    """Under a house of flats the cars stand behind the one wide door. Another hall as large, with no way in for a car, would be an empty
    one: it is walled off, as the tenants' cellars are, unless somebody has to go through it."""
    parks = [r for r in s["rooms"] if r.get("kind") == "garage" and r.get("unit") is None]
    cars = min(parks, key=lambda r: r["poly"].distance(Point(gate["at"]))) if parks and gate else None
    for r in sorted(parks, key=lambda r: -r["poly"].area):
        if r is cars or r["poly"].area <= most:
            continue
        kept = [o for o in s["openings"] if all(q is not r for q in o["rooms"])]
        lost = reached(s, s["openings"]) - reached(s, kept)
        behind = [q for q in s["rooms"] if id(q) in lost]
        # (a second laundry behind it goes with it)
        washes = [q for q in s["rooms"] if q.get("kind") == "utility" and id(q) not in lost]
        if all(q is r or (q.get("unit") is None and q.get("kind") in ("garage", "storage", "closet", "utility") and (washes or q["kind"] != "utility")) for q in behind):
            s["openings"] = [o for o in kept if not any(id(q) in lost for q in o["rooms"])]
            s["closed"] += behind


def reached(s, openings):
    """The rooms one gets to from the storey's hall, by their ids in memory."""
    got, todo = set(), [next((r for r in s["rooms"] if r["cls"] == "hall"), s["rooms"][0])]
    while todo:
        r = todo.pop()
        if id(r) not in got:
            got.add(id(r))
            todo += [q for o in openings if any(x is r for x in o["rooms"]) for q in o["rooms"] if q is not r]
    return got


def shut(s, whole=False):
    """What nobody can get to (behind a neighbour's shut flat, past a corner, or a storey no stair goes to) is no room of the
    home: walls stand about it and its curtains are drawn."""
    for r in s["rooms"] if whole else s["closed"]:
        r["cls"], r["kind"] = "closed", "closed"
    if whole:
        s["openings"] = [o for o in s["openings"] if all(q["cls"] != "closed" for q in o["rooms"])]


def settle(rooms, least=0.7):
    """Parts of a room too thin to stand in go to the neighbor they lie along; no two rooms lie over one another."""
    for r in rooms:
        for q in rooms:
            if q is not r and q["poly"].intersects(r["poly"]) and (over := q["poly"].intersection(r["poly"]).area) > 1e-4:
                big = r if r["poly"].area > q["poly"].area else q
                other = q if big is r else r
                del over
                big["poly"] = biggest(less(big["poly"].buffer(0), other["poly"].buffer(0.001, join_style=2))) or big["poly"]
    for r in rooms:
        poly = r["poly"].buffer(0)
        core = biggest(both(poly.buffer(-least / 2, join_style=2).buffer(least / 2 + 0.002, join_style=2), poly))
        if core is None or core.area < 0.5 * poly.area:
            continue
        for bit in pieces(less(poly, core)):
            box_ = bit.minimum_rotated_rectangle.exterior.coords
            long = max(math.dist(p, q) for p, q in itertools.pairwise(box_))
            if long < 0.45 or (bit.area / long > 0.3 and bit.area < 0.12):
                continue
            me = {"poly": bit}
            near = [(sum(math.dist(*t) for t in F.shared(me, q)), -k) for k, q in enumerate(rooms) if q is not r and q["cls"] != "garage" and F.shared(me, q)]
            left = biggest(less(r["poly"], bit.buffer(0.001, join_style=2)))
            if not near or left is None or left.area < 0.8 * r["poly"].area:
                continue
            q = rooms[-max(near)[1]]
            joined = biggest(unary_union([q["poly"].buffer(0.006, join_style=2), bit.buffer(0.006, join_style=2)]).buffer(-0.006, join_style=2))
            if joined is not None:
                r["poly"], q["poly"] = tidy(left, 0.008), tidy(joined, 0.008)


def main_floor(r, stair=None):
    """The part of a room's floor where one can stand that the rest of it hangs on: by the stair in a hall, else the largest."""
    poly = r["poly"] if stair is None else less(r["poly"], stair)
    parts = pieces(poly.buffer(-0.32, join_style=2))
    if not parts:
        return None
    if r["cls"] == "hall" and stair is not None and r.get("unit") is None and r["poly"].distance(stair) < 0.05:
        parts = [p for p in parts if p.distance(stair) < 0.6] or parts
    return max(parts, key=lambda p: p.area)


def necks(rooms, stair, wide=0.98):
    """A neck too narrow to walk through is widened from the room beside it; what stays cut off is a room by itself."""
    for r in [r for r in rooms if r["cls"] != "garage"]:
        poly = r["poly"].buffer(0)
        core = biggest(both(poly.buffer(-wide / 2, join_style=2).buffer(wide / 2 + 0.002, join_style=2), poly))
        if core is None:
            continue
        for bit in pieces(less(poly, core)):
            box_ = bit.minimum_rotated_rectangle.exterior.coords
            long = max(math.dist(p, q) for p, q in itertools.pairwise(box_))
            thin = bit.area / long
            if bit.area < 0.3 or long < 0.45 or thin < 0.25:
                continue
            grown = bit.buffer(wide - thin + 0.01, join_style=2)
            for q in sorted((q for q in rooms if q is not r and q["cls"] != "hall" and q["poly"].intersects(grown)), key=lambda q: -both(q["poly"], grown).area):
                left = biggest(less(q["poly"], grown))
                if left is None or left.area < 0.72 * q["poly"].area or F.narrowest(left) < (1.45 if q["poly"].area > 3.4 else 0.75):
                    continue
                more = biggest(unary_union([r["poly"].buffer(0.006, join_style=2), both(q["poly"], grown).buffer(0.006, join_style=2)]).buffer(-0.006, join_style=2))
                if more is not None:
                    r["poly"], q["poly"] = tidy(more, 0.008), tidy(left, 0.008)
                break
    for r in list(rooms):
        main = main_floor(r, stair)
        for part in pieces(r["poly"].buffer(-0.32, join_style=2)) if main is not None else ():
            if part.equals(main) or part.area < 0.2:
                continue
            new = biggest(both(part.buffer(0.34, join_style=2), r["poly"]))
            left = biggest(less(r["poly"].buffer(0), new.buffer(0.001, join_style=2))) if new is not None else None
            if left is None or not left.intersects(main):
                continue
            r["poly"] = tidy(left, 0.008)
            if new.area < 3:  # a pocket: to whom it lies open
                me = {"poly": new}
                near = [(sum(math.dist(*t) for t in F.shared(me, q)), -k) for k, q in enumerate(rooms) if q is not r and q["cls"] != "garage" and q.get("unit") == r.get("unit") and F.shared(me, q)]
                if near:
                    q = rooms[-max(near)[1]]
                    q["poly"] = tidy(biggest(unary_union([q["poly"].buffer(0.006, join_style=2), new.buffer(0.006, join_style=2)]).buffer(-0.006, join_style=2)) or q["poly"], 0.008)
                    continue
            big = new.area > 7.5 and F.narrowest(new) > 2.2
            rooms.append({"poly": tidy(new, 0.008), "cls": "room" if big else "service", "kind": "office" if big else "closet" if new.area < 4 else "dressing", "unit": r.get("unit"), "extra": {}})


#: A room may grow to this, m2, by the end of a hall it takes.
GROWN = {"primary_bedroom": 25.0, "bedroom": 21.0, "living": 42.0, "family": 34.0, "dining": 26.0, "kitchen": 24.0, "office": 18.0, "library": 28.0, "music": 26.0, "games": 28.0, "studio": 20.0}


def ends(rooms, stair, windows, door=None):
    """A hall goes no further than its last door: the rest of it, and the window there, is the room's beside it."""
    for _ in range(6):
        best = None
        for hall in (r for r in rooms if r["cls"] == "hall"):
            for r in rooms:
                if r.get("unit") != hall.get("unit") or r["cls"] in ("hall", "closed") or r["kind"] not in GROWN:
                    continue
                for a, b in F.shared(r, hall)[:2]:
                    length = math.dist(a, b)
                    if length < 1.6:
                        continue
                    nx, ny = -(b[1] - a[1]) / length, (b[0] - a[0]) / length
                    if not hall["poly"].buffer(0.02).contains(Point((a[0] + b[0]) / 2 + nx * 0.3, (a[1] + b[1]) / 2 + ny * 0.3)):
                        nx, ny = -nx, -ny
                    sweep = Polygon([(a[0] - nx * 0.05, a[1] - ny * 0.05), (b[0] - nx * 0.05, b[1] - ny * 0.05), (b[0] + nx * 3.4, b[1] + ny * 3.4), (a[0] + nx * 3.4, a[1] + ny * 3.4)])
                    strip = biggest(both(hall["poly"], sweep))
                    if strip is None or not 2.5 < strip.area < 13 or r["poly"].area + strip.area > GROWN[r["kind"]] or not P.within(windows, strip):
                        continue
                    left = pieces(hall["poly"].difference(strip.buffer(0.01, join_style=2)).buffer(-0.02, join_style=2).buffer(0.02, join_style=2))
                    if len([g for g in left if g.area > 0.3]) != 1 or left[0].area < 3.0 or (door and left[0].distance(Point(door["at"])) > 0.35 > hall["poly"].distance(Point(door["at"]))):
                        continue
                    short, whole = {**hall, "poly": tidy(left[0], 0.008)}, tidy(biggest(unary_union([r["poly"].buffer(0.006, join_style=2), strip.buffer(0.006, join_style=2)]).buffer(-0.006, join_style=2)), 0.008)
                    grown = {**r, "poly": whole}
                    box_ = whole.minimum_rotated_rectangle.area
                    if whole.area < 0.86 * box_ or max((math.dist(*q) for q in F.shared(grown, short)), default=0) < 1.06:
                        continue
                    others = [q for q in rooms if q is not r and q is not hall and max((math.dist(*t) for t in F.shared(q, hall)), default=0) > 1.06]
                    if any(max((math.dist(*t) for t in F.shared(q, short)), default=0) < 1.06 for q in others) or (stair is not None and stair.distance(short["poly"]) > 0.02) or (stair is not None and stair.intersection(whole.buffer(-0.01)).area > 0.01):
                        continue
                    if stair is not None and both(short["poly"].buffer(0.02), stair.buffer(1.0)).area < 0.9 * both(hall["poly"].buffer(0.02), stair.buffer(1.0)).area:
                        continue  # the landing stays as it is
                    worth = strip.area + 3 * len(P.within(windows, strip))
                    if best is None or worth > best[0]:
                        best = (worth, hall, r, short["poly"], whole)
        if best is None:
            return
        best[1]["poly"], best[2]["poly"] = best[3], best[4]


def split(room, windows, mouths=(), share=0.5, least=8.0):
    """split_zone for a room that lies in the city as it does: cut square to its own walls."""
    ring = list(room["poly"].minimum_rotated_rectangle.exterior.coords)
    a, b = max(itertools.pairwise(ring), key=lambda q: math.dist(*q))
    turn = -math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))

    def at(p):
        return affinity.rotate(Point(p), turn, origin=(0, 0)).coords[0]

    two = F.split_zone({**room, "poly": affinity.rotate(room["poly"], turn, origin=(0, 0))}, [{**w, "a": at(w["a"]), "b": at(w["b"])} for w in windows], [(at(p), at(q)) for p, q in mouths], share, least)
    return two and tuple({**r, "poly": affinity.rotate(r["poly"], -turn, origin=(0, 0))} for r in two)


#: The most a room of a kind may have, m2, and what it is when it has more.
LARGEST = {"closet": 5.5, "dressing": 9.0, "utility": 8.5, "storage": 4.0, "toilet": 4.2, "full_bathroom": 9.5, "office": 18.5, "bedroom": 21.0, "primary_bedroom": 25.5, "games": 28.0, "library": 28.0, "family": 34.0, "media": 28.0}


def fitting(r, lit):
    """What a room too large for its name is good for."""
    area, wide = r["poly"].area, F.narrowest(r["poly"])
    if r["kind"] == "toilet" and area <= 9.5:
        return "full_bathroom"
    if r["kind"] in ("closet", "storage") and area <= 9.0:
        return "dressing"
    if r["kind"] in ("closet", "storage", "dressing", "utility", "toilet", "full_bathroom"):
        return "office" if area < 15 or wide < 2.7 else "library"
    if r["kind"] in ("office", "bedroom", "primary_bedroom") and r["kind"] != "primary_bedroom":
        return "library" if area <= 28 else r["kind"]
    return r["kind"]


def strips(rooms, narrow=1.9, least=9.0):
    """A place to eat or sit that came out as a strip beside the kitchen or the living room is a part of that, not a room where nothing fits."""
    for r in [r for r in rooms if r["cls"] == "room" and r.get("kind") in ("dining", "living")]:
        if r["poly"].area >= least or F.narrowest(r["poly"]) >= narrow:
            continue
        best = None
        for q in rooms:
            sides = F.shared(r, q) if q is not r and q["cls"] == "room" and q.get("unit") == r.get("unit") and q.get("kind") in ("kitchen", "dining", "living") else ()
            if not sides or max(math.dist(*t) for t in sides) < 1.6:
                continue
            one = biggest(unary_union([q["poly"].buffer(0.006, join_style=2), r["poly"].buffer(0.006, join_style=2)]).buffer(-0.006, join_style=2))
            if one is None or one.area < 0.99 * (q["poly"].area + r["poly"].area):
                continue
            # (to the one it makes wider, not the one it hangs on as an alley)
            gain = one.buffer(-0.9, join_style=2).area - q["poly"].buffer(-0.9, join_style=2).area
            if best is None or gain > best[0]:
                best = (gain, one, q)
        if best:
            _, one, q = best
            q["poly"] = tidy(one, 0.008)
            for x in rooms:
                if (x.get("extra") or {}).get("ensuite") is r:
                    x["extra"]["ensuite"] = q
            rooms[:] = [x for x in rooms if x is not r]


def car_park(rooms, windows):
    """Under a house of flats what has no window is one room for the cars, not a dozen."""
    for r in rooms:
        if r["cls"] == "room" and r.get("unit") is None and r["kind"] != "utility" and r["poly"].area > 9 and not P.within(windows, r["poly"]):
            r["kind"] = "garage"
    merged = True
    while merged:
        merged = False
        cars = sorted((r for r in rooms if r.get("kind") == "garage" and r.get("unit") is None), key=lambda r: (r["cls"] != "garage", -r["poly"].area))
        for a, b in itertools.combinations(cars, 2):
            sides = F.shared(a, b)
            one = biggest(unary_union([a["poly"].buffer(0.006, join_style=2), b["poly"].buffer(0.006, join_style=2)]).buffer(-0.006, join_style=2)) if sides and max(math.dist(*q) for q in sides) > 2.4 else None
            if one is not None and one.area > 0.99 * (a["poly"].area + b["poly"].area):
                a["poly"] = tidy(one, 0.008)
                rooms[:] = [r for r in rooms if r is not b]
                merged = True
                break


def sized(rooms, windows):
    """No room larger than its name can fill: it is cut in two, or is called what its size is good for."""
    for _ in range(12):
        big = next((r for r in rooms if r["cls"] != "hall" and not r.get("whole") and r["poly"].area > LARGEST.get(r.get("kind"), math.inf)), None)
        if big is None:
            return
        most, area = LARGEST[big["kind"]], big["poly"].area
        here = P.within(windows, big["poly"])
        mouths = [t for q in rooms if q["cls"] == "hall" and q.get("unit") == big.get("unit") for t in F.shared(big, q)]
        owner = big["extra"].get("ensuite") if big.get("extra") else None
        mouths += F.shared(big, owner) if owner is not None and any(q is owner for q in rooms) else []
        share = min(0.72, max(0.3, most * 0.9 / area))
        two = split(big, here, mouths, share, 4.2) if area > most + 4.2 or (big["kind"] in ("dressing", "utility", "toilet", "full_bathroom") and area > 12) else None
        good = two and min(F.narrowest(t["poly"]) for t in two) > 1.45
        if not good:
            kind = fitting(big, bool(here))
            if kind == big["kind"] or big["poly"].area > LARGEST.get(kind, 99):
                big["whole"] = True
            big["kind"] = kind if big["poly"].area <= LARGEST.get(kind, 99) * 1.25 else big["kind"]
            continue
        # the part that keeps the name is the one with a way in from where the whole had it
        two = sorted(two, key=lambda t: (-sum(math.dist(*q) for h in rooms if h["cls"] == "hall" or h is owner for q in F.shared(t, h)) > -1.0, abs(t["poly"].area - most * 0.9)))
        keep, rest = two
        big["poly"] = keep["poly"]
        a, lit = rest["poly"].area, bool(P.within(windows, rest["poly"]))
        bed = big["kind"] in ("bedroom", "primary_bedroom")
        by_hall = any(math.dist(*q) > 1.1 for h in rooms if h["cls"] == "hall" and h.get("unit") == big.get("unit") for q in F.shared(rest, h))
        kind = ("dressing" if a <= 9 else "office") if bed and not by_hall else "bedroom" if lit and by_hall and a > 9.5 and F.narrowest(rest["poly"]) > 2.6 and bed else "dressing" if a < 5.5 else "office" if a <= 18.5 else "library"
        if big["kind"] in ("dressing", "full_bathroom", "toilet") and kind == "dressing":
            kind = "utility" if by_hall and not any(q.get("kind") == "utility" and q.get("unit") == big.get("unit") for q in rooms) else "dressing"
        rooms.append({**rest, "kind": kind, "cls": "service" if kind in ("dressing", "utility") else "room", "extra": {"ensuite": big} if bed and not by_hall else {}, "own": bed and not by_hall, "open": None})


def tenants(rooms, plan, level):
    """What the cut of a storey of flats left over: a studio where there is a window, else what the whole house shares."""
    left = [r for r in rooms if r["cls"] == "room" and r.get("kind") in ("utility", "garage", "storage")]
    for r in sorted(left, key=lambda r: -r["poly"].area):
        lit = P.within(plan["windows"][level], r["poly"])
        hall = next(q for q in rooms if q["cls"] == "hall")
        if F.narrowest(r["poly"]) < 2.2 and r["poly"].area > 5 and F.shared(r, hall):  # a strip by the stair: a wider landing
            hall["poly"] = tidy(biggest(hall["poly"].union(r["poly"].buffer(0.006, join_style=2)).intersection(plan["region"])), 0.008)
            rooms[:] = [q for q in rooms if q is not r]
            continue
        if lit and r["poly"].area > 17 and F.narrowest(r["poly"]) > 2.8:
            r["cls"], r["kind"] = "flat", None
        elif not level and not any(q is not r and q.get("kind") == "utility" and q.get("unit") is None for q in rooms):
            r["kind"] = "utility"
        elif level or lit:  # behind a wall without a door: shafts, tanks and what else a house this deep has
            r["cls"], r["kind"] = "closed", "closed"
    # no more laundry than one needs: the rest is where the bicycles stand
    for r in [r for r in rooms if r.get("kind") == "utility" and r.get("unit") is None and r["cls"] != "hall" and r["poly"].area > 9.5]:
        hall = next(q for q in rooms if q["cls"] == "hall")
        if r["poly"].area < 14:
            r["kind"] = "garage"
            continue
        two = split(r, plan["windows"][level], F.shared(r, hall), max(0.3, min(0.5, 7.5 / r["poly"].area)), least=5.0)
        r["kind"] = "garage"
        if two:
            two = sorted(two, key=lambda t: t["poly"].area)
            r["poly"] = two[1]["poly"]
            rooms.append({"poly": two[0]["poly"], "cls": "service", "kind": "utility", "unit": None, "extra": {}})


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
        for r in (r for r in rooms if id(r) not in got and r["cls"] != "closed"):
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
    s["closed"] = [r for r in rooms if id(r) not in got and r["cls"] != "closed"]


def join_closed(s):
    """A room no way fits into becomes part of the room it has the longest side with."""
    rooms = s["rooms"]
    for r in s["closed"]:
        near = [(sum(math.dist(*t) for t in F.shared(r, q)) - (3 if q["kind"] in PRIVATE and r["kind"] not in PRIVATE else 0) - (50 if q.get("unit") != r.get("unit") else 0), k) for k, q in enumerate(rooms) if q is not r and q["cls"] != "closed" and F.shared(r, q)]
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
    room_for = {id(r): main_floor(r, s["stair"]) for r in rooms}

    def stands(m, a, b):  # somebody can stand on both sides of the way
        return all(room_for[id(x)] is not None and room_for[id(x)].distance(Point(m)) < 0.34 for x in (a, b))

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
                if not stands((p[0] + ux * length / 2, p[1] + uy * length / 2), a, b):
                    if bare or length < 1.0 + 2 * NIB:
                        continue
                    w = 0.9
            if bare or w > 1.3:
                pass
            else:
                options = [NIB, length - w - NIB, (length - w) / 2]
                centre = unary_union([h["poly"] for h in halls]).centroid if halls else a["poly"].centroid

                def view(m, ux=ux, uy=uy):  # how far one sees on coming in, straight ahead
                    got = 9.0
                    for x in (a, b):
                        if x["cls"] != "hall":
                            for side in (1, -1):
                                ray = LineString([(m.x + uy * 0.06 * side, m.y - ux * 0.06 * side), (m.x + uy * 2.6 * side, m.y - ux * 2.6 * side)]).intersection(x["poly"])
                                ray = next((g for g in getattr(ray, "geoms", [ray]) if g.distance(m) < 0.1), None)
                                if ray is not None and ray.length > 0.2:
                                    got = min(got, ray.length)
                    return got

                def near(t, p=p, ux=ux, uy=uy, w=w, centre=centre, options=options):
                    m = Point(p[0] + ux * (t + w / 2), p[1] + uy * (t + w / 2))
                    return centre.distance(m) + 3 * max(0.0, 1.8 - view(m)) + (1.2 if t == options[2] else 0) + sum(4 for o in made if Point(o["mid"]).distance(m) < (o["width"] + w) / 2 + 0.25)

                free = [t for t in options if stands((p[0] + ux * (t + w / 2), p[1] + uy * (t + w / 2)), a, b)]
                if not free:
                    steps = [NIB + (length - w - 2 * NIB) * k / 8 for k in range(1, 8)]
                    free = [t for t in steps if stands((p[0] + ux * (t + w / 2), p[1] + uy * (t + w / 2)), a, b)]
                if not free:
                    continue
                t = min(free, key=near)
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
    spec = [r for r in rooms if r["cls"] not in ("hall", "closed")]
    # the open rooms: to each other without a wall where they are one space, else by a wide cased way
    for i, a in enumerate(spec):
        for b in spec[i + 1 :]:
            if a["kind"] in WIDE and b["kind"] in WIDE and a.get("unit") == b.get("unit") and between(a, b):
                length = math.dist(*between(a, b)[0])
                one = a.get("open") is not None and a.get("open") is b.get("open")
                if length < 1.0 or not ((a["kind"] in OPEN and b["kind"] in OPEN) or one):
                    continue
                loose = one or ({a["kind"], b["kind"]} == {"kitchen", "dining"} and plan["seed"] % 3 != 0) or ({a["kind"], b["kind"]} == {"living", "dining"} and plan["seed"] % 3 == 1)
                wide = min(2.6, length - 0.5)
                if "kitchen" in (a["kind"], b["kind"]):  # a stretch of wall is left that a row of cabinets fits on
                    k = a if a["kind"] == "kitchen" else b
                    others = [r for r in rooms if r is not k and any(k in o["rooms"] and r in o["rooms"] for o in made)]
                    if not loose and F.bare_wall(k, others, s["windows"]) < 3.7:
                        wide = min(wide, 1.2)
                cut(a, b, wide, bare=loose and length > 1.6)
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
            if r["kind"] == "kitchen" and any("kitchen" in (x["kind"] for x in o["rooms"]) for o in made):
                pass  # (it opens to the dining room already: its other walls are for the cabinets)
            elif r["kind"] in WIDE and length > 2.0:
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
                near = [(n, q) for n, _, q in near if (n > 0.95 and q["kind"] not in ("full_bathroom", "toilet", "closet", "garage", "utility")) or q is to]
                if to is not None and any(q is to for _, q in near):
                    near = [(n, q) for n, q in near if q is to]
                elif strict and not r.get("own") and r["cls"] not in ("service", "closet"):
                    near = [(n, q) for n, q in near if q["kind"] in P.THROUGH]
                for n, q in near:
                    private = q["kind"] in PRIVATE and q["kind"] != "garage"
                    if private and r["cls"] == "room" and r["kind"] not in OPEN:
                        r["kind"] = "dressing" if r["poly"].area < 9 else "office" if r["poly"].area < 15 else "library"  # a bedroom's own: clothes, a desk or books, by its size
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

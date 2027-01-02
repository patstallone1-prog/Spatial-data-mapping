"""A whole house's rooms: the hall and stair that serve every storey best, then each storey's rooms, kinds and ways through."""

from __future__ import annotations

import itertools
import math

from shapely.geometry import Point, Polygon, box
from shapely.ops import linemerge

from . import cells as C
from . import finish as F
from .lot import Frame, G, Lot, biggest, inside_of, pieces, tidy

RISER, TREAD = 0.18, 0.28
LIVING = ("living", "dining", "kitchen")
#: kinds one may walk through to another room
THROUGH = {"hallway", "living", "dining", "kitchen", "family", "library"}


def risers(height):
    return math.ceil(height / RISER - 1e-6)


def street_door(home, region):
    """Where the street door lets in: its middle on the inner wall, and the way in (world metres)."""
    at = home["envelope"].get("entrance") or home.get("door")
    if not at:
        return None
    ring = home["footprint"]["coordinates"][0]
    best = None
    for (x0, y0), (x1, y1) in itertools.pairwise(ring):
        length = math.hypot(x1 - x0, y1 - y0)
        if length < 1.25:
            continue
        t = max(0.62, min(length - 0.62, ((at[0] - x0) * (x1 - x0) + (at[1] - y0) * (y1 - y0)) / length))
        px, py = x0 + (x1 - x0) * t / length, y0 + (y1 - y0) * t / length
        d = math.hypot(px - at[0], py - at[1])
        if best is None or d < best[0]:
            best = (d, (px, py), ((x1 - x0) / length, (y1 - y0) / length))
    _, p, along = best
    for n in ((-along[1], along[0]), (along[1], -along[0])):
        q = (p[0] + n[0] * 0.145, p[1] + n[1] * 0.145)
        if region.buffer(0.03).contains(Point(q[0] + n[0] * 0.15, q[1] + n[1] * 0.15)):
            return {"at": q, "way": n, "outline": p, "along": along}
    return None


def garage_door(env, outline):
    for g in env.get("garages") or []:
        a, b = g["a"], g["b"]
        length = math.hypot(b[0] - a[0], b[1] - a[1]) or 1
        ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
        t = g["u"] + g["w"] / 2
        p = (a[0] + ux * t, a[1] + uy * t)
        n = (-uy, ux) if outline.contains(Point(p[0] - uy * 0.3, p[1] + ux * 0.3)) else (uy, -ux)
        return {"at": (p[0] + n[0] * 0.145, p[1] + n[1] * 0.145), "way": n, "outline": p, "along": (ux, uy), "w": g["w"], "h": g["h"], "id": g["id"]}
    return None


def programs(count, low, area):
    """What each storey is for, from the ground up. ``low``: the cars stand on the ground floor, or it has no windows: one lives above."""
    if units(area, count):
        return ["flats"] * count
    if count == 1:
        return ["flat"]
    if count == 2:
        return ["ground", "flat"] if low else ["public", "private"]
    rest = ["public", "private"] + ["private"] * (count - 3)
    return ["ground", *rest] if low else ["public", *(["private"] * (count - 1))]


def program(name, area):
    big = max(0.0, min(1.0, (area - 120) / 160))
    if name == "private":
        return C.Program(name, 9.5, 14 + 4 * big, 21 + 6 * big, 1 + round(area / 85), 4.0 + big)
    if name == "public":
        return C.Program(name, 11, 20 + 8 * big, 36 + 12 * big, 1 + (area > 110) + (area > 190), 7.0 + 2 * big)
    if name == "ground":
        return C.Program(name, 9.5, 15 + 4 * big, 24 + 6 * big, 2 + (area > 170), 5.0 + big)
    if name == "flats":
        return C.Program(name, 9.5, 15, 25, 0, 5.0)
    return C.Program(name, 9.5, 15 + 4 * big, 25 + 6 * big, 1 + round(area / 85), 5.0 + big)


def cores(lot, heights):
    """Every hall and stair worth trying on this frame."""
    n = max((risers(h) for h in heights[:-1]), default=0)
    wide = C.HALL
    us = [lot.u0 + (lot.u1 - lot.u0) * k / 8 for k in range(1, 8)]
    lows = sorted(s[0][0] for s in lot.spans if s)
    highs = sorted(s[-1][1] for s in lot.spans if s)
    edges = {round(lows[len(lows) * k // 5], 1) for k in range(1, 5)} | {round(lows[-1], 1)}
    tops = {round(highs[len(highs) * k // 5], 1) for k in range(1, 5)} | {round(highs[0], 1)}
    mids = [lot.v0 + 1.6 + 0.6 * k for k in range(int((lot.v1 - lot.v0 - 3.2 - wide) / 0.6) + 1)]
    if not n:
        for vh in sorted({*edges, *(t - wide for t in tops), *mids}):
            yield C.Core(lot, vh)
        return
    straight = (n - 1) * TREAD
    if straight < lot.u1 - lot.u0 - 2 * C.LANDING:
        for u in us:
            a = lot.u0 + round((u - straight / 2 - lot.u0) / lot.step) * lot.step
            # on the outside wall as it stands along this very stretch, so that no strip is lost behind the stair
            beside = [lot.spans[i] for i in range(max(0, lot.index(a)), min(lot.n, lot.index(a + straight) + 1)) if i < lot.n and lot.spans[i]]
            if not beside:
                continue
            e, t = max(s[0][0] for s in beside), min(s[-1][1] for s in beside)
            lost = sum(s[0][0] for s in beside) / len(beside), sum(s[-1][1] for s in beside) / len(beside)
            if e - lost[0] < 0.25:
                yield C.Core(lot, e + C.FLIGHT, wide, "straight", -1, a, a + straight, C.FLIGHT)
            if lost[1] - t < 0.25:
                yield C.Core(lot, t - C.FLIGHT - wide, wide, "straight", 1, a, a + straight, C.FLIGHT)
    first = math.ceil(n / 2)
    depth = (max(first, n - first) - 1) * TREAD + C.LANDING
    width = 2 * C.FLIGHT + 0.1
    starts = [lot.u0 + round((u - width / 2 - lot.u0) / lot.step) * lot.step for u in us]
    if lot.u1 - lot.u0 < 9:  # (in a small house no strip beside the stair is to spare: against either end of it too)
        starts = sorted({round(a, 4) for a in [*starts, lot.u0, lot.u1 - width] if lot.u0 - 0.01 <= a <= lot.u1 - width + 0.01})
    for a in starts:
        for vh in mids:
            for side in (-1, 1):
                yield C.Core(lot, vh, wide, "return", side, a, a + width, depth)
        for e in edges:
            yield C.Core(lot, e + depth, wide, "return", -1, a, a + width, depth)
        for t in tops:
            yield C.Core(lot, t - depth - wide, wide, "return", 1, a, a + width, depth)


def moved(lot, core):
    """The same core on another grid (a finer one, or another storey's)."""
    return C.Core(lot, core.vh, core.hw, core.stair, core.side, core.u0, core.u1, core.depth)


class Coarse(Lot):
    """The same floor on a grid twice as wide, to look over many halls quickly."""

    def __init__(self, region, windows):
        super().__init__(region, windows)
        self.n = max(1, round((self.u1 - self.u0) / (2 * G)))
        self.step = (self.u1 - self.u0) / self.n
        self.spans = [self.cut(self.u0 + (i + 0.5) * self.step) for i in range(self.n)]


def parted(region, loose=False):
    """An L or T of a house as its main part and its wing: cut at a corner that turns in."""
    whole = region.area / region.envelope.area
    if (whole > 0.74 and not loose) or region.area < 110:
        return None
    ring = list(region.exterior.coords)
    x0, y0, x1, y1 = region.bounds
    best = None
    for p in ring[:-1]:
        for line in (box(x0 - 1, y0 - 1, p[0], y1 + 1), box(x0 - 1, y0 - 1, x1 + 1, p[1])):
            a, b = pieces(region.intersection(line)), pieces(region.difference(line))
            a, b = [g for g in a if g.area > 0.5], [g for g in b if g.area > 0.5]
            if len(a) != 1 or len(b) != 1 or min(a[0].area, b[0].area) < 42:
                continue
            a, b = a[0], b[0]
            fill = (a.area / a.envelope.area * a.area + b.area / b.envelope.area * b.area) / region.area
            thin = min(min(g.bounds[2] - g.bounds[0], g.bounds[3] - g.bounds[1]) for g in (a, b))
            if thin < 4.6:
                continue
            if best is None or fill > best[0]:
                best = (fill, a, b)
    return best[1:] if best and best[0] > whole + (0.03 if loose else 0.12) else None


def units(area, count):
    """Whether a building is flats off a common hall, and not one household's house."""
    return (area > 215 and count >= 3) or area > 330


def solve(ring, windows, names, heights, doors, car=None, deep=5, dry=False, keep=None):
    """The best hall, stair and cut of one region (world metres) for all its storeys.
    ``keep``: a street door no hall comes to: the stair stays clear of it all the same.
    ``doors``: (middle on the inner wall, way in, level or None for every storey)."""
    region_w = Polygon(ring).buffer(0)
    tried = []
    for turn in (0, 1):
        frame = Frame(ring, turn)
        region = tidy(frame.local_poly(region_w), 0.01)
        wins = [[local_window(w, frame) for w in level] for level in windows]
        at = [[(frame.local(p), frame.local(n)) for p, n, lv in doors if lv is None or lv == i] for i in range(len(heights))]
        cars = (frame.local(car[0]), frame.local(car[1]), car[2]) if car else None
        rough = [Coarse(region, w) for w in wins]
        levels = sorted({0, min(1, len(heights) - 1)})
        for core in cores(rough[0], heights):
            cost = 0.0
            for level in levels:
                prog = program(names[level], region.area)
                cut = C.Cutter(rough[level], moved(rough[level], core), prog, at[level], cars if level == 0 else None)
                if not cut.ok and level == 0 and cars:
                    cut = C.Cutter(rough[level], moved(rough[level], core), prog, at[level])
                    cost += 6
                done = cut.solve() if cut.ok and not (keep and blocks(cut, frame.local(keep))) else None
                if not done:
                    cost = None
                    break
                cost += done.cost
            if cost is not None:
                tried.append((cost, frame, region, wins, at, cars, core))
    tried.sort(key=lambda t: t[0])
    if dry:
        return tried[0][0] if tried else None
    best = None
    for _, frame, region, wins, at, cars, core in tried[:deep]:
        total, cuts = 0.0, []
        for level in range(len(heights)):
            lot, prog = Lot(region, wins[level]), program(names[level], region.area)
            cut = C.Cutter(lot, moved(lot, core), prog, at[level], cars if level == 0 else None)
            if not cut.ok and level == 0 and cars:
                cut = C.Cutter(lot, moved(lot, core), prog, at[level])
                total += 6
            done = cut.solve() if cut.ok else None
            if not done:
                break
            total += done.cost
            cuts.append((done, cut))
        if len(cuts) == len(heights) and (best is None or total < best["cost"]):
            best = {"cost": total, "lost": max(c.lost for _, c in cuts), "frame": frame, "region": region, "windows": wins, "core": core, "cuts": cuts}
    return best


def blocks(cut, at):
    """Whether one would come in at ``at`` and stand against the stair."""
    return bool(cut.core.stair) and cut.stair_box.distance(Point(at)) < 0.85


def local_window(w, frame):
    return {**w, "a": frame.local(w["a"]), "b": frame.local(w["b"]), "normal": frame.local(w["normal"])}


def storey_windows(env, level, heights):
    """The windows of one storey, on the inner wall (world metres)."""
    base = sum(heights[:level])
    out = []
    for w in env["windows"]:
        if not base - 0.3 <= w["v"] < base + heights[level] - 0.6:
            continue
        a, b = w["a"], w["b"]
        length = math.hypot(b[0] - a[0], b[1] - a[1]) or 1
        ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
        nx, ny = w["normal"]
        p = [(a[0] + ux * (w["u"] + t) - nx * 0.145, a[1] + uy * (w["u"] + t) - ny * 0.145) for t in (0, w["w"])]
        out.append({"id": w["id"], "a": p[0], "b": p[1], "normal": (nx, ny), "w": w["w"], "sill": w["v"] - base, "head": w["v"] - base + w["h"]})
    return out


def within(windows, poly):
    near = poly.buffer(0.1)
    return [w for w in windows if near.contains(Point((w["a"][0] + w["b"][0]) / 2 - w["normal"][0] * 0.25, (w["a"][1] + w["b"][1]) / 2 - w["normal"][1] * 0.25))]


def rooms_of(got, level, name, street, seed, unit=None, beds=9):
    """One storey's rooms from its cut, in world metres, with their kinds and ways through."""
    cut, cutter = got["cuts"][level]
    frame, region, windows = got["frame"], got["region"], got["windows"][level]
    hall = {"poly": cut.hall, "cls": "hall", "kind": "hallway", "extra": {}}
    rooms = [{"poly": p, "cls": cls, "extra": dict(extra)} for cls, p, extra in cut.cells]
    for r in rooms:
        if "ensuite" in r["extra"]:
            r["extra"]["ensuite"] = rooms[r["extra"]["ensuite"]]
    stair = cutter.stair_box if got["core"].stair else None
    F.join_rest(region, rooms, hall, stair)
    # closets in a row are one or two closets, and a wider hall
    shut = sorted((r for r in rooms if r["cls"] == "closet"), key=lambda r: -r["poly"].area)
    for r in shut[2:]:
        if F.shared(r, hall):
            hall["poly"] = tidy(biggest(hall["poly"].union(r["poly"].buffer(0.006, join_style=2)).intersection(region)), 0.008)
            rooms.remove(r)
    for r in [r for r in rooms if r["cls"] == "room" and r["poly"].area > 36 and name in ("private", "flats")]:
        two = F.split_zone(r, windows, F.shared(r, hall), 0.6)
        if two:
            touching = [bool(F.shared(t, hall)) for t in two]
            main, other = (two[0], two[1]) if touching[0] else (two[1], two[0])
            rooms[next(i for i, q in enumerate(rooms) if q is r)] = main
            for q in rooms:
                if q["extra"].get("ensuite") is r:
                    q["extra"]["ensuite"] = main
            other["extra"] = {} if all(touching) else {"ensuite": main}
            rooms.append(other)
    flats = [r for r in rooms if r["cls"] == "flat"]
    living = [r for r in rooms if r["cls"] == "room"]
    services = [r for r in rooms if r["cls"] in ("service", "closet")]
    for r in rooms:
        if r["cls"] == "garage":
            r["kind"] = "garage"
    at = frame.local(street) if street else None
    if name == "public" and living:
        living = F.zones(living, windows, at, hall)
    elif name == "flat" and living:
        front = pick_public(living, windows, at, hall)
        zoned = F.zones(front, windows, at, hall)
        rest = [r for r in living if r not in front]
        living = [*zoned, *rest]
        F.private(rest, services, windows, seed, beds)
    elif name == "flats":
        for k, r in enumerate(living):
            r["kind"] = "utility" if k == 0 else "garage"  # the laundry, and where the tenants park
    elif name == "ground":
        lit = [r for r in living if F.light(r, windows) > 0.5]
        kinds = ["family", "bedroom", "office", "games", "library"]
        for k, r in enumerate(sorted(lit, key=lambda r: -r["poly"].area)):
            r["kind"], r["use"] = kinds[k % 5], "guest"
        for k, r in enumerate(sorted((r for r in living if r not in lit), key=lambda r: -r["poly"].area)):
            r["kind"] = ("media", "games", "library", "office")[k % 4]
    else:
        F.private(living, services, windows, seed, beds)
    F.serve(services, living, hall, "private" if name == "flat" else name, seed)
    for r in services:
        if r["cls"] == "closet":
            r["kind"] = "closet"
    tiny(name, hall, living, services, windows)
    living, services = capped(living, services, hall, windows)
    everything = [hall, *living, *services, *(r for r in rooms if r["cls"] == "garage"), *flats]
    for r in everything:
        r["unit"] = unit
    return everything, stair


#: No larger than this, m2: what is over goes to a closet and a bath of its own (or is a room itself).
MOST = {"primary_bedroom": 25.0, "bedroom": 21.0, "office": 18.0, "games": 26.0, "library": 28.0}


def capped(living, services, hall, windows):
    """A room past its size gives up an end of itself: another room off the hall, else its own closet and bath."""
    out, served = [], list(services)
    for r in living:
        most = MOST.get(r.get("kind"))
        two = F.split_zone(r, windows, F.shared(r, hall), 0.64, least=5.0) if most and r["poly"].area > most else None
        if not two:
            out.append(r)
            continue
        two = sorted(two, key=lambda t: -t["poly"].area)
        for q in two:
            q["hallside"] = bool((got := F.shared(q, hall)) and math.dist(*got[0]) > 1.05)
        main, rest = two if two[0]["hallside"] or not two[1]["hallside"] else (two[1], two[0])
        r["poly"] = main["poly"]
        out.append(r)
        if rest["hallside"] and rest["poly"].area > 9 and F.light(rest, windows) > 0.5:
            out.append({"poly": rest["poly"], "cls": "room", "extra": {}, "kind": "office" if r["kind"] != "office" else "bedroom", "use": "guest"})
            continue
        bits = F.split_zone(rest, windows, (), 0.5, least=3.9) if rest["poly"].area > 9 else None
        for k, b in enumerate(bits or [rest]):
            touches = any(math.dist(*t) > 0.95 for t in F.shared(b, r))
            served.append({"poly": b["poly"], "cls": "service", "extra": {"ensuite": r} if touches or not k else {}, "own": True, "kind": "dressing" if k == 0 else "full_bathroom"})
    for s in [s for s in served if s.get("kind") == "full_bathroom" and s["poly"].area > 9.5]:
        owner = s["extra"].get("ensuite") or hall
        two = F.split_zone(s, windows, F.shared(s, owner), 0.56, least=3.9)
        if not two:
            continue
        near = [t for t in two if (got := F.shared(t, owner)) and math.dist(*got[0]) > 1.05]
        if not near:
            continue
        # the walk-in closet is passed on the way to the bath when only one of them has the door
        bath = max(near, key=lambda t: t["poly"].area) if len(near) > 1 else next(t for t in two if t is not near[0])
        other = next(t for t in two if t is not bath)
        if owner is hall and len(near) < 2:
            continue
        s["poly"] = bath["poly"]
        closet = {"poly": other["poly"], "cls": "service", "extra": {"ensuite": owner} if owner is not hall else {}, "own": owner is not hall, "kind": "dressing"}
        if len(near) < 2:
            s["extra"]["ensuite"], s["own"] = closet, True
        served.append(closet)
    return out, served


def tiny(name, hall, living, services, windows):
    """A floor too small for a room of its own beside the hall: the hall is the living room, the best of the rest the kitchen or bed."""
    if name in ("flats", "ground") or any(r.get("kind") in ("living", "primary_bedroom") for r in living):
        return
    spare = sorted((r for r in services if r["cls"] != "closet" and not r["extra"].get("ensuite")), key=lambda r: -r["poly"].area)
    want = ["kitchen", "full_bathroom"] if name in ("public", "flat") else ["primary_bedroom", "full_bathroom"]
    if name in ("public", "flat") and hall["poly"].area > 7:
        hall["kind"] = "living"
    for r, kind in zip([*sorted(living, key=lambda r: -r["poly"].area), *spare], want, strict=False):
        if kind != "primary_bedroom" or r["poly"].area > 6.5:
            r["kind"] = kind


def pick_public(rooms, windows, street, hall):
    """Which rooms of a flat are its living room, kitchen and dining room: together at the brighter end."""
    total = sum(r["poly"].area for r in rooms)
    best = None
    for axis in (0, 1):
        for sign in (1, -1):
            order = sorted(rooms, key=lambda r: sign * r["poly"].centroid.coords[0][axis])
            area, take = 0.0, []
            for r in order:
                if take and (area >= max(30, 0.4 * total) or (len(rooms) - len(take) <= 1)):
                    break
                take.append(r)
                area += r["poly"].area
            linked = sum(1 for a, b in itertools.combinations(take, 2) if (s := F.shared(a, b)) and math.dist(*s[0]) > 1.3)
            lit = sum(F.light(r, windows) for r in take)
            big = max(r["poly"].area for r in take)
            # somebody sleeps here too: a room with a window is left for it
            sleeps = any(r["poly"].area > 8.5 and F.light(r, windows) > 0.5 for r in rooms if not any(r is t for t in take))
            left = sum(1 for r in rooms if r["poly"].area > 29 and not any(r is t for t in take))
            c = (0 if sleeps else 12) + 2.5 * left - 1.4 * min(linked, len(take) - 1) - 0.35 * min(lit, 6) - 0.08 * min(big, 30) + abs(area - 0.42 * total) * 0.06 + (0.05 * take[0]["poly"].centroid.distance(Point(street)) if street else 0)
            if best is None or c < best[0]:
                best = (c, take)
    return best[1]


def near_door(home, region):
    """A hall of a building on one floor: the home is the 18 x 14 m of it behind its street door."""
    door = street_door(home, region)
    at, way = (Point(door["at"]), door["way"]) if door else (region.exterior.interpolate(0), (0, 1))
    across = (-way[1], way[0])
    best = None
    for shift in (0, -4, 4, -7, 7):
        pts = [(at.x + across[0] * (shift + a) + way[0] * b, at.y + across[1] * (shift + a) + way[1] * b) for a, b in ((-9, -1), (9, -1), (9, 14), (-9, 14))]
        part = biggest(Polygon(pts).intersection(region))
        if part is not None and (best is None or part.area > best.area + 1):
            best = part
    return tidy(best, 0.02) if best is not None and best.area > 60 else region


def plan_house(home):
    """Every storey's rooms and the stair, world metres. ``None`` only where a house has no floor to plan on."""
    env = home["envelope"]
    outline = biggest(Polygon(home["footprint"]["coordinates"][0]).buffer(0))
    region = inside_of(outline)
    heights = [s["height_m"] for s in env["storeys"]]
    n = len(heights)
    if n == 1 and region.area > 600:
        region = near_door(home, region)
    seed = int(str(home["osm_id"]).strip("-")) % 997
    windows = [storey_windows(env, i, heights) for i in range(n)]
    door, gate = street_door(home, region), garage_door(env, outline) if n > 1 else None
    dark = n > 1 and not windows[0] and bool(windows[1])
    names = programs(n, bool(gate) or dark, region.area)
    doors = [(door["at"], door["way"], 0)] if door else []
    car = (gate["at"], gate["way"], gate["w"]) if gate else None
    parts = [(region, doors)]
    frame = Frame(home["footprint"]["coordinates"][0])
    cut = parted(frame.local_poly(region))
    got = None
    if cut:
        got = with_wing(frame, cut, windows, names, heights, door, doors, car)
    if not got:
        ring = list(region.exterior.coords)
        one = solve(ring, windows, names, heights, doors, car) or solve(ring, windows, names, heights, doors, None, 40) or (door and solve(ring, windows, names, heights, [], None, 40, keep=door["at"]))
        if not one and not (door and region.area < 30):  # (so small, and the stair would stand in the door: one open room, the floor above shut)
            one = solve(ring, windows, names, heights, [], None, 40)
        got = [one] if one else []
        if one and one["lost"] > 28 and (cut := parted(frame.local_poly(region), True)):
            two = with_wing(frame, cut, windows, names, heights, door, doors, car)
            if two and sum(p["cost"] for p in two) < one["cost"] + 8 * n:
                got = two
    del parts
    return {"region": region, "heights": heights, "names": names, "door": door, "gate": gate, "windows": windows, "parts": got, "seed": seed, "outline": outline}


def with_wing(frame, cut, windows, names, heights, door, doors, car):
    """The main part (with the street door and the stair) and a wing reached by an arm of its hall."""
    world = [frame.world_poly(c) for c in cut]
    if (door and world[0].distance(Point(door["at"])) > world[1].distance(Point(door["at"]))) or (not door and world[0].area < world[1].area):
        world.reverse()
    main, wing = world
    line = main.buffer(0.02).intersection(wing.exterior)
    lines = [g for g in getattr(line, "geoms", [line]) if g.geom_type == "LineString"]
    joint = linemerge(lines) if len(lines) > 1 else lines[0] if lines else None
    if joint is None:
        return None
    if joint.geom_type != "LineString":
        joint = max(joint.geoms, key=lambda g: g.length)
    (x0, y0), (x1, y1) = joint.coords[0], joint.coords[-1]
    length = math.hypot(x1 - x0, y1 - y0)
    if length < 1.6:
        return None
    ux, uy = (x1 - x0) / length, (y1 - y0) / length
    n = (-uy, ux)
    if not wing.contains(Point((x0 + x1) / 2 + n[0] * 0.3, (y0 + y1) / 2 + n[1] * 0.3)):
        n = (uy, -ux)
    mine = [within(w, main) for w in windows]
    theirs = [within(w, wing) for w in windows]
    top = names[-1] if names[-1] in ("flats",) else "private"
    options = []
    for t in sorted({max(0.75, min(length - 0.75, length * k)) for k in (0.08, 0.3, 0.5, 0.7, 0.92)}):
        p = (x0 + ux * t, y0 + uy * t)
        c = solve(list(wing.exterior.coords), [theirs[-1]], [top if wing.area > 100 else "private"], [heights[-1]], [(p, n, None)], dry=True)
        if c is not None:
            options.append((c, p))
    for _, p in sorted(options)[:4]:
        a = solve(list(main.exterior.coords), mine, names, heights, [*doors, (p, (-n[0], -n[1]), None)], car)
        if not a:
            continue
        out = [a]
        for level in range(len(heights)):
            kind = "flats" if names[level] == "flats" and wing.area > 150 else "flat" if names[level] == "flats" else "private"
            b = solve(list(wing.exterior.coords), [theirs[level]], [kind], [heights[level]], [(p, n, None)], deep=2)
            if not b:
                break
            b["level"], b["name"] = level, kind
            out.append(b)
        if len(out) == len(heights) + 1:
            return out
    return None

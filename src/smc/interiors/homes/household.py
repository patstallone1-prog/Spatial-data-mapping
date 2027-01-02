"""Every household has what one lives by (docs/230-homes.md): a bath, a kitchen, a bed, and a place to sit.

The cut of a floor names its rooms by what fits; of a flat's three rooms none may come out a bedroom. Here each home's rooms are counted
before the ways are cut, and what is missing is given to the room best fit for it, cut from a large one, or put into the one room there is.
"""

from __future__ import annotations

import itertools
import math

from shapely.affinity import rotate
from shapely.geometry import LineString, box
from shapely.ops import unary_union

from . import finish as F
from . import plan as P
from .lot import biggest, tidy

BEDS = {"primary_bedroom", "bedroom"}
#: What gives way, the first before the last.
SPARE = ("office", "media", "games", "library", "music", "studio", "family", "dining")
SLEEPS = {"bed", "single_bed", "bunk_bed", "daybed"}
EATS = {"dining_table", "kitchen_island", "island", "bar_stool"}


def complete(rooms, windows, split, alone=False, open_=False):
    """Gives each household on a storey what it lacks. ``alone``: the storey is the whole of a home without flats; ``open_``: it is the one of
    a home's storeys where one cooks and sits."""
    tiny(rooms)
    for unit in dict.fromkeys(r.get("unit") for r in rooms):
        if unit is None and not (alone or open_):
            continue
        one(rooms, [r for r in rooms if r.get("unit") == unit and r["cls"] not in ("closed", "garage")], windows, split, unit is not None or alone)


def tiny(rooms, least=14.5):
    """A flat with too little room to cook, sleep and sit in goes to the one beside it, as its bedroom."""
    for unit in [u for u in dict.fromkeys(r.get("unit") for r in rooms) if u]:
        mine = [r for r in rooms if r.get("unit") == unit and r["cls"] not in ("closed", "garage")]
        lived = [r for r in mine if r["cls"] == "room"]
        if sum(r["poly"].area for r in lived) >= least or not lived:
            continue
        near = {}
        for r in mine:
            for q in rooms:
                if q.get("unit") and q["unit"] != unit and q["cls"] in ("room", "hall") and "room" in (r["cls"], q["cls"]):
                    far = max((math.dist(*t) for t in F.shared(r, q)), default=0.0)
                    if far > 1.4:
                        near[q["unit"]] = max(near.get(q["unit"], 0), far + (3 if q["cls"] == "hall" else 0))
        if not near:
            continue
        to = max(sorted(near), key=near.get)
        slept = any(r.get("kind") in BEDS for r in rooms if r.get("unit") == to)
        for r in mine:
            r["unit"] = to
            if r["cls"] == "room":
                big = r["poly"].area >= 8 and F.narrowest(r["poly"]) >= 2.4
                r["kind"], r["open"], r["use"] = ("bedroom" if slept else "primary_bedroom") if big else "office", None, None
                slept = slept or big
                r.pop("studio", None)
                r.pop("also", None)


def one(rooms, mine, windows, split, whole=True):
    hall = next((r for r in mine if r["cls"] == "hall"), None)
    has = lambda *kinds: [r for r in mine if r.get("kind") in kinds]  # noqa: E731
    lit = lambda r: F.light({"poly": r["poly"]}, P.within(windows, r["poly"])) > 0.5  # noqa: E731
    touch = lambda a, b: max((math.dist(*t) for t in F.shared(a, b)), default=0.0)  # noqa: E731

    def part(r, kind, share, least, smaller=True, light=False):
        """A piece cut off ``r``, as a room of its own."""
        two = split(r, P.within(windows, r["poly"]), F.shared(r, hall) if hall else (), share, least)
        if not two or min(F.narrowest(t["poly"]) for t in two) < 1.3:
            return None
        new, rest = sorted(two, key=lambda t: t["poly"].area, reverse=not smaller)
        if light and not lit(new) and lit(rest) and rest["poly"].area > least:
            new, rest = rest, new
        r["poly"] = rest["poly"]
        made = {"poly": new["poly"], "cls": "service" if kind == "full_bathroom" else "room", "kind": kind, "extra": {}, "unit": r.get("unit"), "open": None}
        rooms.append(made)
        mine.append(made)
        return made

    def turn(r, kind):
        r["kind"], r["cls"], r["open"], r["use"] = kind, "service" if kind == "full_bathroom" else "room", None, None
        r.pop("studio", None)
        return r

    if not [r for r in mine if r["cls"] != "hall"]:
        return
    if whole and not has("full_bathroom"):
        fit = [r for r in has("closet", "utility", "dressing", "storage", "toilet") if 2.6 <= r["poly"].area <= 9.5 and F.narrowest(r["poly"]) >= 1.1]
        if fit:
            turn(min(fit, key=lambda r: (r["kind"] == "utility", abs(r["poly"].area - 5))), "full_bathroom")
        else:
            for big in sorted((r for r in mine if r["cls"] == "room" and r["poly"].area > 10.5), key=lambda r: -r["poly"].area):
                if any(part(big, "full_bathroom", max(0.16, min(0.45, want / big["poly"].area)), 3.2) for want in (4.6, 5.6, 7.0)):
                    break
            else:  # no clean cut anywhere: the corner of a room one goes through
                for big in sorted((r for r in mine if r["cls"] == "room" and r["poly"].area > 9.5), key=lambda r: (r["kind"] == "kitchen", -r["poly"].area)):
                    if cut := cornered(big["poly"], P.within(windows, big["poly"]), [q["poly"] for q in mine if q is not big]):
                        big["poly"] = cut[1]
                        made = {"poly": cut[0], "cls": "service", "kind": "full_bathroom", "extra": {}, "unit": big.get("unit"), "open": None}
                        rooms.append(made)
                        mine.append(made)
                        break
    if mine[0].get("unit") and not has("full_bathroom"):
        for r in mine:  # too small for a flat of its own: nobody lives there, and walls stand about it
            r["cls"], r["kind"] = "closed", "closed"
        return
    if not has("living", "family"):
        fit = [r for r in has(*SPARE) if r["poly"].area > 9 and F.narrowest(r["poly"]) > 2.5]
        if fit:
            turn(max(fit, key=lambda r: (lit(r), r["poly"].area)), "living")
    living = max(has("living", "family"), key=lambda r: r["poly"].area, default=None)
    if not has("kitchen"):
        fit = [r for r in has(*SPARE) if 6 <= r["poly"].area <= 26 and F.narrowest(r["poly"]) > 1.75]
        near = [r for r in fit if living is None or touch(r, living) > 1.3] or fit
        if near and (len([r for r in fit if r["poly"].area > 8.5]) > 1 or has(*BEDS)):
            turn(min(near, key=lambda r: (r["kind"] != "dining", abs(r["poly"].area - 12))), "kitchen")
        elif living is not None and living["poly"].area > 25:
            part(living, "kitchen", max(0.3, min(0.45, 10.5 / living["poly"].area)), 8.0)
    if whole and not has(*BEDS):
        fit = [r for r in has(*SPARE) if r["poly"].area >= 8 and F.narrowest(r["poly"]) >= 2.5]
        if fit:
            turn(max(fit, key=lambda r: (lit(r), -abs(min(r["poly"].area, 22) - 15))), "primary_bedroom")
        elif living is not None and living["poly"].area > 26:
            part(living, "primary_bedroom", 0.45, 10.0, light=True)
    # a bedroom cut so full of baths and closets that no bed stands in it takes one of them back
    beds = has(*BEDS)
    if beds and not any(roomy(r) for r in beds):
        for r in sorted(beds, key=lambda r: -r["poly"].area):
            baths = len(has("full_bathroom"))
            near = [q for q in has("dressing", "closet", "utility", "full_bathroom") if touch(r, q) > 1.2 and (q["kind"] != "full_bathroom" or baths > 1)]
            good = [(one_, q) for q in near if (one_ := joined(r, q)) is not None and roomy({"poly": one_}) and one_.area < 26]
            if good:
                r["poly"], gone = min(good, key=lambda t: (t[1]["kind"] == "full_bathroom", t[0].area))
                for x in rooms:
                    if (x.get("extra") or {}).get("ensuite") is gone:
                        x["extra"]["ensuite"] = r
                rooms[:] = [x for x in rooms if x is not gone]
                mine[:] = [x for x in mine if x is not gone]
                break
    # one room for everything, where there is no other
    if whole and living is None and has("kitchen") and not has(*BEDS):
        living = turn(has("kitchen")[0], "living")
    if living is not None:
        also = [w for w, yes in (("kitchen", not has("kitchen")), ("bed", whole and not has(*BEDS))) if yes]
        if also:
            living["also"] = also
    if not whole:
        return
    # not three baths for two people
    baths, most = has("full_bathroom"), max(1, len(has(*BEDS))) + (sum(r["poly"].area for r in mine) > 75)
    for r in sorted(baths, key=lambda r: (bool((r.get("extra") or {}).get("ensuite")), r["poly"].area))[: max(0, len(baths) - most)]:
        if (r.get("extra") or {}).get("ensuite") is None:
            r["kind"] = "utility" if not has("utility") and r["poly"].area <= 8.5 and r["poly"].area > 3.2 else "closet" if r["poly"].area <= 5.5 else r["kind"]


def cornered(poly, windows, others):
    """A bath of two by two meters in a dark corner of a room, so that the rest stays one room: (bath, rest), or none."""
    ring = list(poly.minimum_rotated_rectangle.exterior.coords)
    a, b = max(itertools.pairwise(ring), key=lambda q: math.dist(*q))
    turn = math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
    flat = rotate(poly, -turn, origin=(0, 0))
    lights = [rotate(LineString([w["a"], w["b"]]), -turn, origin=(0, 0)) for w in windows]
    x0, y0, x1, y1 = flat.bounds
    best = None
    for w, d in ((2.3, 1.9), (1.9, 2.3), (1.75, 2.1), (2.1, 1.75), (1.7, 1.7)):
        for i, j in itertools.product(range(13), range(13)):
            x, y = x0 + (x1 - x0 - w) * i / 12, y0 + (y1 - y0 - d) * j / 12
            cell = box(x, y, x + w, y + d)
            bath = cell.intersection(flat)
            if bath.geom_type != "Polygon" or bath.area < cell.area * 0.96 or any(bath.buffer(0.1).intersection(v).length > 0.3 for v in lights):
                continue
            rest = flat.difference(cell)
            keep = biggest(rest)
            if keep is None or keep.area < 7 or rest.area - keep.area > 0.6 or F.narrowest(keep) < 1.5:
                continue
            c = -cell.boundary.intersection(flat.boundary.buffer(0.03)).length
            if best is None or c < best[0]:
                best = (c, bath, keep)
        if best:
            return tidy(rotate(best[1], turn, origin=(0, 0)), 0.008), tidy(rotate(best[2], turn, origin=(0, 0)), 0.008)
    return None


def roomy(r):
    """Whether a bed and the way round it fit."""
    return not r["poly"].buffer(-1.2).is_empty


def joined(a, b):
    """Two rooms as one, or none when they do not make a whole."""
    one_ = biggest(unary_union([a["poly"].buffer(0.006, join_style=2), b["poly"].buffer(0.006, join_style=2)]).buffer(-0.006, join_style=2))
    return tidy(one_, 0.008) if one_ is not None and one_.area > 0.99 * (a["poly"].area + b["poly"].area) else None


def lacks(house):
    """What a finished plan's households do not have (for the checks): [(household, what)]. Under 11 m2 it is a shed."""
    flats = any(r.get("unit") for s in house["storeys"] for r in s["rooms"])
    of, have, area = {}, {}, {}
    for s in house["storeys"]:
        for r in s["rooms"]:
            if r.get("unit") or not flats:
                of[r["id"]] = r.get("unit")
                have.setdefault(r.get("unit"), set())
                area[r.get("unit")] = area.get(r.get("unit"), 0) + r["area_m2"]
        for o in s["objects"]:
            if o["room_id"] in of:
                have[of[o["room_id"]]].add(o["role"])
    want = {"bed": SLEEPS, "cooker": {"cooker"}, "refrigerator": {"refrigerator"}, "toilet": {"toilet"}, "basin": {"bath_sink"}, "seat": {"sofa", "sectional", "armchair"}, "table": EATS}
    return [(unit, what) for unit, got in have.items() if area[unit] > 11 for what, any_ in want.items() if not got & any_]


__all__ = ["complete", "lacks"]

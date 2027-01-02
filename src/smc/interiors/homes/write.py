"""A composed home as the plan file the page, the export and the editor read (docs/230-homes.md)."""

from __future__ import annotations

import math

from shapely.geometry import LineString, Point, Polygon, mapping, shape
from shapely.ops import unary_union

from . import compose
from . import looks as L
from .lot import biggest
from .plan import Frame
from .stairs import stairs_of

INFERRED = {"grade": "inferred", "confidence": 0.25, "measured": False, "freshness": None, "corroboration_count": 0}
WALL = 0.10
WAY_HIGH = 2.1
DOOR_WIDE = 0.96
#: Where a vault's door is least in the way.
VAULT = {"storage": 0, "closet": 0.5, "dressing": 0.5, "utility": 1, "office": 1.5, "library": 2, "media": 2, "gym": 2, "garage": 2.5, "hallway": 3, "primary_bedroom": 3.5, "bedroom": 4, "family": 5, "dining": 6, "living": 6, "kitchen": 9}


def line(a, b):
    return {"type": "LineString", "coordinates": [list(a), list(b)]}


def curtained(env, storeys):
    """The envelope, with ``shut`` on every window before a room nobody can get to: its curtains stay drawn."""
    out = []
    for w in env["windows"]:
        s = next((s for s in storeys if s["elevation"] - 0.3 <= w["v"] < s["elevation"] + s["height"] - 0.6), None)
        if s and w.get("a"):
            length = math.dist(w["a"], w["b"]) or 1.0
            t = (w["u"] + w["w"] / 2) / length
            at = Point(w["a"][0] + (w["b"][0] - w["a"][0]) * t, w["a"][1] + (w["b"][1] - w["a"][1]) * t)
            near = min(s["rooms"], key=lambda r: r["poly"].distance(at), default=None)
            if near is not None and near["cls"] == "closed":
                w = {**w, "shut": True}
        out.append(w)
    return {**env, "windows": out}


def _clear(a, b, deep, side=0):
    """The floor in front of (and behind) a way that stays empty."""
    return mapping(LineString([a, b]).buffer(deep, cap_style=2))


def _side(wall, poly):
    """Which face of a wall, going a to b, a room is on: 0 the left one."""
    (ax, ay), (bx, by) = wall
    length = math.dist(*wall) or 1
    m = ((ax + bx) / 2 - (by - ay) / length * 0.12, (ay + by) / 2 + (bx - ax) / length * 0.12)
    return 0 if poly.buffer(0.02).contains(Point(m)) else 1


def street_opening(home_id, room, door, kind="single_door", width=DOOR_WIDE, height=2.1, n=0):
    at, along = door["outline"], door["along"]
    a, b = ([at[i] + along[i] * width / 2 * s for i in (0, 1)] for s in (-1, 1))
    return {
        "id": f"{home_id}:L0:door:{n}", "rooms": [room["id"], "outside"], "type": kind, "segment": line(a, b), "width_m": width, "height_m": height,
        "leaf_count": 1, "material": "painted_timber", "swing_into": room["id"], "clearance": _clear(a, b, 1.1), "entrance": True,
        "appearance": {"design": "glazed_entry", "timber": "#71503d", "frame": "#f3f0e8", "hardware": "#a68b52", "panel_count": 2, "glass": "clear"}, **INFERRED,
    }  # fmt: skip


def vault_spot(storeys, home):
    """One metre of inner wall in a corner nothing else wants, free in front."""
    best = None
    for s in storeys:
        ways = [LineString([o["a"], o["b"]]).buffer(0.75) for o in s["openings"]]
        if s["level"] == 0 and home.get("_door"):
            ways.append(Point(home["_door"]["at"]).buffer(1.5))
        wells = [s["stair"].buffer(0.9)] if s["stair"] is not None else []
        for w in s["walls"]:
            length = math.dist(w["a"], w["b"])
            if length < 1.15:
                continue
            for r in w["rooms"]:
                if r["kind"] not in VAULT or r["cls"] == "stair" or r.get("unit") not in (None, next((q.get("unit") for q in s["rooms"] if q.get("unit")), None)):
                    continue
                left = _side((w["a"], w["b"]), r["poly"]) == 0
                p, q = (w["a"], w["b"]) if left else (w["b"], w["a"])
                ux, uy = (q[0] - p[0]) / length, (q[1] - p[1]) / length
                n = (-uy, ux)
                for t in (0.08, length - 1.08):
                    a, b = ((p[0] + ux * k + n[0] * WALL / 2, p[1] + uy * k + n[1] * WALL / 2) for k in (t, t + 1.0))
                    free = Polygon([a, b, (b[0] + n[0] * 1.1, b[1] + n[1] * 1.1), (a[0] + n[0] * 1.1, a[1] + n[1] * 1.1)])
                    if free.intersection(r["poly"]).area < free.area * 0.985 or any(free.intersects(z) for z in [*ways, *wells]):
                        continue
                    cost = VAULT[r["kind"]] + 0.4 * s["level"] + (1.5 if r["poly"].area < 5 else 0)
                    if best is None or cost < best[0]:
                        best = (cost, {"storey": s["level"], "room": r["id"], "a": list(a), "b": list(b), "normal": list(n), "elevation_m": round(s["elevation"], 4), "height_m": 2.2, "free": mapping(free)})
    return best[1] if best else None


def house_of(home: dict, furnish=None) -> dict:
    """The whole plan of one home; ``furnish(house, storeys, look)`` puts the things in."""
    storeys, plan = compose.storeys(home)
    hid, look, door = home["id"], L.look_of(home["id"]), plan["door"]
    styles = {None: look}  # (each flat is somebody else's: its own paints, boards and woods)
    home["_door"] = door
    stairs = stairs_of(plan, door)
    out = []
    for s in storeys:
        level, h = s["level"], s["height"]
        wall_high = round(h - 0.15, 4)
        rooms, paint = [], {}
        full = [*s["rooms"], *([s["stair_room"]] if s["stair"] is not None else [])]
        for r in full:
            if r["cls"] == "closed":  # (walls stand about it, and nobody gets in)
                paint[id(r)] = L.materials(look, {**r, "kind": "hallway"}, hid)
                continue
            own = styles.setdefault(r.get("unit"), L.look_of(f"{hid}:{r.get('unit')}"))
            paint[id(r)] = L.materials(own, r if r["cls"] != "stair" else {**r, "kind": "hallway"}, hid)
            rooms.append({"id": r["id"], "kind": r["kind"], "materials": paint[id(r)], "polygon": mapping(r["poly"]), "area_m2": round(r["poly"].area, 3), **({"use": r["use"]} if r.get("use") else {}), **({"unit": r["unit"]} if r.get("unit") else {}), **({"studio": True} if r.get("studio") else {}), **INFERRED})
        # the open rooms and the hall are one paint: what one sees through a wide way matches
        openings = []
        for k, o in enumerate(s["openings"]):
            a, b = o["rooms"]
            openings.append({
                "id": f"{hid}:L{level}:way:{k}", "rooms": [a["id"], b["id"]], "type": o["type"], "segment": line(o["a"], o["b"]), "width_m": round(o["width"], 3),
                "height_m": wall_high if o["bare"] else min(WAY_HIGH if o["width"] < 1.5 else 2.3, wall_high - 0.12), "leaf_count": 0, "material": "painted_timber", "swing_into": None, "bare": o["bare"],
                "clearance": _clear(o["a"], o["b"], 0.7), "appearance": {"design": "cased_opening", "frame": "#f3f0e8"}, **INFERRED,
            })  # fmt: skip
        if level == 0 and door:
            inner = min(s["rooms"], key=lambda r: r["poly"].distance(Point(door["at"])) - (0.2 if r["cls"] == "hall" else 0))
            openings.append(street_opening(hid, inner, door))
        if level == 0 and plan["gate"]:
            g = next((r for r in s["rooms"] if r["kind"] == "garage"), None)
            if g:
                openings.append(street_opening(hid, g, plan["gate"], "garage_door", min(plan["gate"]["w"], 4.8), 2.2, 1))
        walls = []
        for w in s["walls"]:
            a, b = w["rooms"]
            first, second = (a, b) if _side((w["a"], w["b"]), a["poly"]) == 0 else (b, a)
            colors = [paint[id(first)]["wall"], paint[id(second)]["wall"]]
            to = wall_high if "stair" in (a["cls"], b["cls"]) else min(wall_high, s["ceiling"] + 0.03)  # (the stair goes up past the ceiling)
            walls.append({"segment": line(w["a"], w["b"]), "thickness_m": WALL, "height_m": round(to, 4), "materials": colors, "side_materials": colors, "rooms": [x["id"] for x in (first, second) if x["cls"] != "closed"], **INFERRED})
        holes = [x["footprint"] for x in stairs if x["to_level"] == level]
        slab = plan["region"].difference(unary_union([shape(x["slab_opening"]) for x in stairs if x["to_level"] == level])).buffer(0)
        out.append({"level": level, "elevation_m": round(s["elevation"], 4), "height_m": h, "ceiling_m": round(s["ceiling"], 4), "footprint": home["footprint"], "inside": mapping(plan["region"]), "slab": mapping(slab), "slab_holes": holes, "rooms": rooms, "openings": openings, "walls": walls, "objects": [], **INFERRED})
    house = {
        "schema": "kerbside.inferred_house/1", "engine": "kerbside-homes/2", "id": hid, "units": "metres",
        "coordinates": "local XY floor plane; object position is [x, elevation, y]", **INFERRED,
        "input_evidence": {"origin_lon_lat": home["origin_lon_lat"]},
        "provenance": {"footprint": "Kerbside published OSM footprint, local tangent-plane metres", "layout": "made by rules, not a survey", "engine": "kerbside-homes/2", "not_an_as_built_survey": True},
        "envelope": curtained(home["envelope"], storeys),
        "style": {"id": look["id"], "name": look["name"], "style": look["id"], "walls": [look["wall"], *look["quiets"]], "wood": look["wood"], "fabric": look["fabric"], "accent": look["deep"], "metal": look["metal"], "stone": "#e9e6df", "tier": "standard", "kitchen": look["kitchen"]},
        "storeys": out, "stairs": stairs, "total_height_m": sum(plan["heights"]), "vault": vault_spot(storeys, home), "name": home["name"],
        "validation": {"passed": True, "errors": [], "warnings": [], "metrics": {}},
    }  # fmt: skip
    home.pop("_door", None)
    if furnish:
        furnish(house, look, storeys, plan)
    return house


__all__ = ["Frame", "biggest", "house_of", "vault_spot"]

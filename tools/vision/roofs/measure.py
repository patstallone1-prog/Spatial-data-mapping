"""One building in, one roof layout out: everything that can be measured without a model.

``look`` finds the building on both photographs by itself (first pass); ``measure`` then uses what the
neighbours agree on, reads the surface and the colours, fits the closed lists and returns the layout of
the contract (``kerbside.roof_layout/1``). Every fact says how it is known: ``measured`` (LiDAR or
pixels), ``read`` (a model looked), ``inferred`` (follows from other facts by a rule), with a confidence
and its source.
"""

from __future__ import annotations

import math

import cv2
import numpy as np

import colour
import fit
import place
import surface
from windows import CELL, FLIGHTS, Frame, Store

SCHEMA = "kerbside.roof_layout/1"
CHANGED_DE = 14.0
LIDAR = "usgs-3dep-2023"
SOURCES = {
    LIDAR: {"name": "USGS 3DEP CA_SanFrancisco_1_B23, spring 2023", "cell_m": 0.25, "licence": "public domain"},
    "noaa-2022": {"name": "NOAA NGS mosaic, 4 to 7 August 2022", "gsd_m": 0.25, "licence": "CC0-1.0"},
    "noaa-2025": {"name": "NOAA NGS mosaic, 5 to 8 February 2025", "gsd_m": 0.25, "licence": "CC0-1.0"},
}
#: What a quarter-metre pixel cannot show, whatever reads it.
BLIND = ["shingle courses, tile profile and metal seams", "gravel against mineral cap sheet",
         "pipes and flashings under about 0.4 m", "railing type (glass, wire or bars)",
         "whether a small raised box is a hatch, a skylight or a duct, unless it was read"]


def frame_for(building: dict) -> Frame:
    return Frame(building["utm"], (building.get("front") or {}).get("bearing"))


def look(store: Store, building: dict) -> dict | None:
    """First pass: height over the street and this building's own match on both photographs."""
    frame = frame_for(building)
    h = store.heights(frame)
    if h is None:
        return None
    z = surface.fill(h["mid"], h["valid"])
    out = surface.polygon_mask(frame, frame.ring)
    if not out.any():
        return None
    ground = np.percentile(h["ground"], 40) if h["ground"].size else np.percentile(z, 2)
    row = {"id": building["id"], "at": [round(float(v), 2) for v in frame.origin], "height": round(float(np.median(z[out]) - ground), 2)}
    around = cv2.dilate(out.astype(np.uint8), np.ones((25, 25), np.uint8)) > 0
    dx, dy, gain = surface.outline_offset(frame, z)
    e, n = frame.u * dx + frame.v * dy
    row["outline"] = {"e": round(float(e), 2), "n": round(float(n), 2), "gain": round(gain, 3)}
    for key in FLIGHTS:
        photo = store.photo(key, frame)
        if photo is None:
            continue
        cover = float(photo["covered"][out].mean())
        got = colour.lean(photo["rgb"], z, out)
        e, n = frame.u * got["dx"] + frame.v * got["dy"]
        row[key] = {"e": round(float(e), 2), "n": round(float(n), 2), "clear": got["clear"], "peak": got["peak"], "cover": round(cover, 3)}
        if got["clear"] > 0.08:
            moved = store.photo(key, frame, (got["dx"], got["dy"]))
            light = colour.to_lab(moved["rgb"])[..., 0]
            row[key]["sun"] = colour.find_sun(light, z, around, colour.DAY[key], frame.bearing)
    return row


def _photo(store: Store, frame: Frame, key: str, rows: list[dict], me: dict, z, outline, gains: dict) -> dict | None:
    rule = place.expected_lean(rows, key, me["at"], me["height"])
    whole = store.photo(key, frame)
    if whole is None:
        return None
    if rule:
        expect = (float(rule[0] @ frame.u), float(rule[0] @ frame.v))
        got = colour.lean(whole["rgb"], z, outline, expect)
        # Where the match by itself is unclear the neighbours' rule stands.
        trust = min(1.0, max(0.0, (got["peak"] - 0.12) / 0.2))
        shift = (expect[0] + (got["dx"] - expect[0]) * trust, expect[1] + (got["dy"] - expect[1]) * trust)
        agree = rule[1]
    else:
        got = colour.lean(whole["rgb"], z, outline)
        shift, agree = (got["dx"], got["dy"]), 0.0
    photo = store.photo(key, frame, shift)
    lab = colour.to_lab(photo["rgb"], gains.get(key, (1, 1, 1)))
    hour = place.expected_hour(rows, key, me["at"])
    dark = None
    if hour:
        azimuth, up = colour.sun_at(colour.DAY[key], hour[0])
        dark = colour.shadow(z, colour.frame_angle(azimuth, frame.bearing), up)
    red, nir = photo["rgb"][..., 0].astype(np.float32), photo["nir"].astype(np.float32)
    return {"lab": lab, "rgb": photo["rgb"], "covered": photo["covered"], "dark": dark, "ndvi": (nir - red) / np.maximum(nir + red, 1),
            "shift": [round(float(v), 2) for v in shift], "agree": round(agree, 2), "peak": got["peak"],
            "sun": [round(azimuth), round(up)] if hour else None}


def _fact(value, how: str, sure: float, source: str) -> dict:
    return {"value": value, "how": how, "confidence": round(float(sure), 2), "source": source}


def zones(frame: Frame, s: dict) -> list[dict]:
    """The roof's parts that may differ in covering: flat levels, pitched faces together, steep faces, rooms."""
    out = []
    body = s["body"]
    flats = sorted((f for f in body if f["pitch_deg"] < surface.FLAT_DEG), key=lambda f: -f["z"])
    groups: list[list[dict]] = []
    for f in flats:
        if groups and abs(groups[-1][-1]["z"] - f["z"]) < surface.LEVEL_GAP_M:
            groups[-1].append(f)
        else:
            groups.append([f])
    for g in groups:
        out.append(("flat", g))
    pitched = [f for f in body if surface.FLAT_DEG <= f["pitch_deg"] < surface.STEEP_DEG]
    steep = [f for f in body if f["pitch_deg"] >= surface.STEEP_DEG]
    # A pitched strip along the street is often tiled while the rest is not: it is its own part.
    front = [f for f in pitched if surface._turn(f["falls"]) == "front" and _depth(s, f, frame) < 3.6]
    pitched = [f for f in pitched if f not in front]
    for name, g in (("front_strip", front), ("pitched", pitched), ("steep", steep)):
        if g:
            out.append((name, g))
    parts = []
    for name, g in out:
        at = np.isin(s["owner"], [f["label"] for f in g]) & s["work"] & ~s["rooms_at"]
        if at.sum() * CELL**2 < 2.0:
            continue
        area = np.array([f["area_m2"] for f in g])
        parts.append({"kind": name, "mask": at, "facets": g, "z": float(np.average([f["z"] for f in g], weights=area)),
                      "pitch_deg": float(np.average([f["pitch_deg"] for f in g], weights=area))})
    if s["rooms_at"].sum() * CELL**2 >= 4:
        parts.append({"kind": "room_top", "mask": s["rooms_at"], "facets": [], "z": float(np.median(s["z"][s["rooms_at"]])), "pitch_deg": 2.0})
    return parts


def _whole(at: np.ndarray) -> np.ndarray:
    """The part without the pinholes and hairs that small things on it leave."""
    at = cv2.morphologyEx(at.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
    return cv2.morphologyEx(at, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0


def _depth(s: dict, f: dict, frame: Frame) -> float:
    ys = np.nonzero(s["labels"] == f["label"])[0]
    return (ys.max() - ys.min() + 1) * CELL if ys.size else 0.0


def _colours(photos: dict, at: np.ndarray) -> tuple[dict, str | None, np.ndarray | None]:
    """Sunlit colour of a part on each photograph, and which photograph to believe."""
    seen = {}
    for key, p in photos.items():
        here = at & p["covered"]
        lit = colour.lit_cells(p["lab"], here, p["dark"])
        if lit.sum() < 12:
            continue
        mid = np.median(p["lab"][lit], 0)
        seen[key] = {"lab": [round(float(v), 1) for v in mid], "hex": colour.to_hex(mid), "lit": round(float(lit.sum() / max(at.sum(), 1)), 2),
                     "grain": colour.texture(p["lab"], lit), "_at": lit}
    if not seen:
        return {}, None, None
    # August's high sun shows more and truer; but where the two differ by a new covering's worth and February
    # sees the part in the sun too, the roof was done over in between and the newer photograph is the roof.
    best = max(seen, key=lambda k: min(seen[k]["lit"], 0.5) + (0.12 if k == "noaa-2022" else 0))
    if len(seen) == 2 and seen["noaa-2025"]["lit"] > 0.15 and colour.delta_e(seen["noaa-2022"]["lab"], seen["noaa-2025"]["lab"]) > CHANGED_DE and not _shade_like(seen["noaa-2025"]["lab"], seen["noaa-2022"]["lab"]):
        best = "noaa-2025"
    at_best = seen[best]["_at"]
    for v in seen.values():
        v.pop("_at")
    return seen, best, at_best


def solar(frame: Frame, h: dict, s: dict, photos: dict) -> list[dict]:
    """Solar arrays, from three independent signs that shade, dark glass and tar do not share:
    blue-black in the sun on every photograph that sees them lit, yet strong in the laser (panels send back
    two to four times what dark membrane does at 1064 nm), and standing a little off the roof or tilted."""
    if not photos:
        return []
    roof = s["work"] | s["rooms_at"]
    if not roof.any():
        return []
    lit_in, seen_in = np.zeros(roof.shape, np.uint8), np.zeros(roof.shape, np.uint8)
    for key, p in photos.items():
        lab = p["lab"]
        dark = cv2.dilate(p["dark"].astype(np.uint8), np.ones((3, 3), np.uint8)) > 0 if p["dark"] is not None else np.zeros(roof.shape, bool)
        base = np.median(lab[roof & ~dark], 0) if (roof & ~dark).sum() > 20 else np.array([60, 0, 4])
        soft = cv2.blur(lab, (3, 3))
        bare = cv2.blur(p["ndvi"].astype(np.float32), (3, 3)) < 0.2
        if key == "noaa-2022":
            like = (soft[..., 0] < max(60, base[0] - 26)) & (soft[..., 2] < min(base[2] - 2.5, 1.5))
        else:   # the low winter sun glances off panels: paler, but still bluer than the roof
            like = ((soft[..., 0] < max(52, base[0] - 26)) & (soft[..., 2] < min(base[2] - 2.5, 1.5))) | (
                (soft[..., 0] < base[0] - 8) & (soft[..., 2] < base[2] - 4))
        lit_in += (like & bare & ~dark).astype(np.uint8)
        seen_in += (~dark).astype(np.uint8)
    # One photograph is enough only where the laser also finds a rack or a tilted table there.
    racked = (s["above"] > 0.1) & (s["above"] < 1.4)
    for f in s["planes"]:
        if 4 < f["pitch_deg"] < 35 and f["area_m2"] < 0.4 * s["total_m2"]:
            racked |= s["labels"] == f["label"]
    racked = cv2.morphologyEx(racked.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)) > 0
    ok = roof & ((lit_in >= np.maximum(seen_in, 1)) | ((lit_in >= 1) & racked))
    strong = cv2.medianBlur(np.clip(h["strength"], 0, 32000).astype(np.uint16), 5) > 2600
    ok &= strong & (s["above"] > -0.12)
    ok = cv2.morphologyEx(ok.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    ok = cv2.morphologyEx(ok, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0
    out = []
    for part in surface.components(ok, int(2.6 / CELL**2)):
        box = surface.box_of(part, frame)
        if box["fills"] < 0.6 or box["size"][1] < 0.9:
            continue
        host = next((f for f in s["body"] if f["label"] == np.bincount(s["owner"][part]).argmax()), None)
        if host and host["pitch_deg"] > 12 and (box["area_m2"] < 5 or lit_in[part].mean() < 1.5):
            continue   # on a slope a chimney's shadow looks alike
        over = float(np.median(s["above"][part]))
        own = next((f["pitch_deg"] for f in s["planes"] if (s["labels"][part] == f["label"]).mean() > 0.5), 0.0)
        stands = 0.04 < over < 1.4 or own > 4
        both = float((lit_in[part] >= 2).mean())
        if over > 1.6 or not stands and both < 0.5:
            continue
        out.append({**box, "mask": part, "ring": surface.outline_of(part, frame), "height_m": round(over, 2),
                    "confidence": round(0.35 + 0.2 * both + (0.2 if stands else 0) + 0.15 * (box["fills"] > 0.75), 2)})
    return out


def _on_parapet(line: dict, walls: list, ring: np.ndarray) -> bool:
    """A rail line that only follows a side already measured as a parapet says nothing new."""
    mid = (np.array(line["from"]) + np.array(line["to"])) / 2
    way = np.array(line["to"]) - np.array(line["from"])
    for w in walls:
        if w.get("share", 0) < 0.4:
            continue
        a, b = ring[w["side"]], ring[(w["side"] + 1) % len(ring)]
        side = (b - a) / max(float(np.hypot(*(b - a))), 1e-6)
        off = mid - a
        if abs(off[0] * side[1] - off[1] * side[0]) < 1.1 and abs(way @ side) > 0.9 * float(np.hypot(*way)):
            return True
    return False


def _grain(thing: dict, s: dict) -> bool:
    """On a slope, a bump under 0.3 m is the laser's grain or a lifted shingle."""
    if thing["height_m"] >= 0.3:
        return False
    here = np.bincount(s["owner"][thing["mask"] & (s["owner"] > 0)]) if (s["owner"][thing["mask"]] > 0).any() else []
    label = int(np.argmax(here)) if len(here) else 0
    return any(f["label"] == label and f["pitch_deg"] > surface.PITCHED_DEG for f in s["body"])


def _line_gap(line: dict, points: np.ndarray) -> np.ndarray:
    a, b = np.asarray(line["from"], float), np.asarray(line["to"], float)
    t = np.clip((points - a) @ (b - a) / max(float((b - a) @ (b - a)), 1e-6), 0, 1)
    return np.hypot(*(points - (a + t[:, None] * (b - a))).T)


def _side_of(line: dict, things: list) -> bool:
    """A railing that is only the edge of a box, a dormer or a room already found."""
    from shapely.geometry import LineString, Polygon

    rail = LineString([line["from"], line["to"]])
    boxes = [Polygon(t["ring"]).buffer(0.6) for t in things
             if t["area_m2"] >= 1.5 and t["ring"] is not None and len(t["ring"]) > 2 and t.get("kind") != "platform"]
    return any(rail.intersection(b).length > 0.6 * rail.length for b in boxes)


def _is_post(thing: dict, lines: list) -> bool:
    return any(_line_gap(r, np.asarray([thing["at"]], float))[0] < 0.5 for r in lines)


def _shade_like(lab, other=None) -> bool:
    """Skylight alone lights a shaded roof: dark and blue, whatever its covering."""
    if lab[0] < 24 and lab[2] < -6:
        return True
    return other is not None and lab[0] < other[0] - 15 and lab[2] < other[2] - 5


def _confirmed(photos: dict, best: str, piece: np.ndarray, part: np.ndarray, base) -> float | None:
    """A patch is a patch when the other photograph shows it too: shade and furniture move, coverings do not.
    Returns how sure, or None when the other photograph saw it lit and found nothing there."""
    seen = photos[best]
    if seen["dark"] is not None and seen["dark"][piece].mean() > 0.3:
        return None
    step = np.median(seen["lab"][piece], 0) - base
    for key, p in photos.items():
        if key == best:
            continue
        dark = p["dark"] if p["dark"] is not None else np.zeros(piece.shape, bool)
        lit, rest = piece & ~dark & p["covered"], part & ~piece & ~dark & p["covered"]
        if lit.sum() < 0.4 * piece.sum() or rest.sum() < 20:
            return 0.35
        other = np.median(p["lab"][lit], 0) - np.median(p["lab"][rest], 0)
        same = float(step @ other) / max(float(np.linalg.norm(step) * np.linalg.norm(other)), 1e-3)
        return 0.7 if same > 0.6 and np.linalg.norm(other) > 0.35 * np.linalg.norm(step) else None
    return 0.35


def measure(store: Store, building: dict, rows: list[dict], me: dict, vocabulary: dict, gains: dict) -> dict:
    frame = frame_for(building)
    h = store.heights(frame)
    z = surface.fill(h["mid"], h["valid"])
    move = outline_move(rows, me, frame, z)
    shift = np.array([float(move @ frame.u), float(move @ frame.v)])
    ring = frame.ring + shift
    s = surface.read_surface(frame, h, ring)
    lon, lat = building["lonlat"]
    base = {"schema": SCHEMA, "building_id": building["id"], "district": building["district"], "block": building.get("block"),
            "place": {"lon": lon, "lat": lat, "origin_utm10n": [round(float(v), 2) for v in frame.origin + move], "crs": "EPSG:6339",
                      "street_side_faces_deg": round(frame.bearing, 1), "street": (building.get("front") or {}).get("street"),
                      "outline_moved_m": [round(float(v), 2) for v in move]},
            "frame": "metres; x to the right along the street side, y from the street to the rear, origin at the middle of the outline",
            "outline": np.round(frame.ring, 2).tolist(), "sources": {LIDAR: SOURCES[LIDAR]}}
    if s is None:
        return base | {"state": "no_roof", "why": "no surface above the ground inside the outline: new, removed or underground"}
    # All positions below are given from the moved outline's middle, as the outline is.
    def home(xy):
        return [round(float(xy[0] - shift[0]), 2), round(float(xy[1] - shift[1]), 2)]

    def homes(r):
        return [home(p) for p in r] if r else None

    photos = {}
    for key in FLIGHTS:
        if me.get(key, {}).get("cover", 0) < 0.6:
            continue
        p = _photo(store, frame, key, rows, me, z, s["outline"], gains)
        if p:
            photos[key] = p
            base["sources"][key] = SOURCES[key] | {"offset_m": p["shift"], "neighbours_agree": p["agree"], "match": p["peak"], "sun": p["sun"]}
    walls = surface.parapets(frame, ring, s)
    things = [t for t in surface.small_things(frame, h, s) if not surface.crumb(t["ring"]) and not _grain(t, s)]
    rail_at, rail_lines = surface.rails(frame, h, s)
    rail_lines = [r for r in rail_lines if not _on_parapet(r, walls, ring) and not _side_of(r, things + s["rooms"])]
    things = [t for t in things if not (t["kind"] == "vent" and _is_post(t, rail_lines))]
    numbers = surface.describe(frame, h, s, ring, walls, things)
    shape = fit.fit_shape(vocabulary, numbers)
    explained = float(np.isin(s["labels"], [f["label"] for f in s["planes"]]).sum() / max(int(s["work"].sum()), 1))
    sure = min(0.95, 0.35 + 0.6 * shape["score"]) * (0.6 + 0.4 * min(1.0, explained / 0.8))
    margin = shape["score"] - shape["runner_up"]["score"]

    panels = solar(frame, h, s, photos)
    covered = np.zeros(z.shape, bool)
    for a in panels:
        covered |= a["mask"]
    covered = cv2.dilate(covered.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0

    parts_out = []
    patches = []
    main_area = 0.0
    main = None
    for k, part in enumerate(zones(frame, s), 1):
        bare = part["mask"] & ~covered   # the roof's colour is not its panels' colour
        seen, best, lit_at = _colours(photos, bare if bare.sum() >= 24 else part["mask"])
        area = float(part["mask"].sum()) * CELL**2
        strength = float(np.median(h["strength"][part["mask"] & h["valid"]])) if (part["mask"] & h["valid"]).any() else None
        entry = {"id": f"p{k}", "kind": part["kind"], "area_m2": round(area, 1), "pitch_deg": round(part["pitch_deg"], 1),
                 "height_m": round(part["z"] - s["ground"], 2), "ring": homes(surface.outline_of(_whole(part["mask"]), frame, 0.4)),
                 "lidar_strength": round(strength) if strength is not None else None}
        if best:
            p = photos[best]
            image, found = colour.clusters(p["lab"], lit_at)
            spread = None
            shaded = _shade_like(found[0]["lab"] if found else seen[best]["lab"])
            if len(seen) == 2:
                spread = round(colour.delta_e(seen["noaa-2022"]["lab"], seen["noaa-2025"]["lab"]), 1)
            entry["colour"] = {"lab": found[0]["lab"] if found else seen[best]["lab"], "hex": found[0]["hex"] if found else seen[best]["hex"],
                               "how": "measured", "source": best, "sunlit_share": seen[best]["lit"], "two_dates_differ_de00": spread, "covered_anew": bool(spread and spread > CHANGED_DE and best == "noaa-2025"),
                               "confidence": round(min(0.95, 0.45 + 0.5 * min(seen[best]["lit"] / 0.4, 1)) * (0.75 if spread and spread > CHANGED_DE else 1), 2),
                               "all": found, "by_date": {q: v["hex"] for q, v in seen.items()}}
            if shaded:   # seen only in the shade: the colour is the sky's, so neither it nor a material is claimed
                entry["colour"].update(how="inferred", confidence=0.1, only_in_shade=True)
            material = colour.fit_material(vocabulary["materials"], entry["colour"]["lab"], part["pitch_deg"], seen[best]["grain"], strength)
            entry["material"] = {**material, "how": "inferred", "source": best, "grain": seen[best]["grain"],
                                 "confidence": 0.1 if shaded else round(0.75 * material["score"] * (0.55 + 0.45 * min(material["family_margin"] / 0.25, 1)), 2)}
            # On slopes the two sides differ by their light alone, so patches are only read on flat parts.
            for n, c in enumerate(found[1:] if part["pitch_deg"] < surface.FLAT_DEG else [], 2):
                for piece in surface.components(cv2.morphologyEx((image == n).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0,
                                                int(2.0 / CELL**2)):
                    gap = colour.delta_e(c["lab"], found[0]["lab"])
                    if piece.sum() > 0.85 * part["mask"].sum() or gap < 9:
                        continue
                    sure_patch = _confirmed(photos, best, piece, part["mask"], np.array(found[0]["lab"]))
                    if sure_patch is None:
                        continue
                    here = colour.fit_material(vocabulary["materials"], c["lab"], part["pitch_deg"], seen[best]["grain"], None, skip=("solar", "glazed"))
                    patches.append({"kind": "patch", **surface.box_of(piece, frame), "ring": homes(surface.outline_of(piece, frame)), "on": entry["id"],
                                    "colour": {"lab": c["lab"], "hex": c["hex"]}, "material": here["id"], "how": "measured", "source": best,
                                    "differs_de00": round(gap, 1), "confidence": sure_patch})
        parts_out.append(entry)
        if part["kind"] != "room_top" and area > main_area:
            main_area, main = area, entry

    features = []

    def add(kind: str, box: dict, how: str, sure_: float, source: str, **more):
        box = {k: v for k, v in box.items() if k not in ("mask", "kind", "confidence", "ring", "flatness_m", "enclosed", "depth_m")}
        box["at"] = home(box["at"])
        features.append({"id": f"f{len(features) + 1}", "kind": kind, **box, **more, "how": how, "confidence": round(float(sure_), 2), "source": source})

    for w in s["wells"]:
        if w["skylight"]:
            add("skylight", {k: v for k, v in w.items() if k not in ("skylight", "kerb_m")}, "measured", 0.7, LIDAR, height_m=w["kerb_m"],
                note="the laser went through it")
            continue
        w = {k: v for k, v in w.items() if k not in ("skylight", "kerb_m")}
        add("light_well", w, "measured", 0.85, LIDAR, ring=homes(w["ring"]), depth_m=w["depth_m"], enclosed=bool(w["enclosed"]))
    for w in surface.notches(z, s["outline"], frame):
        add("light_well", w, "measured", 0.75, LIDAR, ring=homes(w["ring"]), depth_m=w["depth_m"], enclosed=False, cut_into_outline=True)
    for r in s["rooms"]:
        add("stair_room" if r["area_m2"] <= 16 else "roof_room", r, "measured", 0.8, LIDAR, ring=homes(r["ring"]))
    for a in panels:
        add("solar_array", a, "inferred", a["confidence"], "+".join(photos))
    for t in things:
        if any(np.hypot(t["at"][0] - a["at"][0], t["at"][1] - a["at"][1]) < max(a["size"]) / 2 and t["area_m2"] < 1.6 * a["area_m2"] for a in panels):
            continue
        kind, sure_ = t["kind"], t["confidence"]
        look_ = _seen_on(photos, t["mask"], s)
        if kind == "raised_box" and look_ and 0.45 <= t["area_m2"] <= 16 and t["fills"] >= 0.6 and t["height_m"] <= 0.95 and t["size"][1] >= 0.5:
            glassy = look_["differs"] > 7
            features_kind, sure_ = ("skylight", 0.5 if glassy else 0.4) if t["flatness_m"] < 0.22 else ("raised_box", 0.6)
            kind = features_kind
        ring_ = homes(t["ring"])
        more = {"ring": ring_} if ring_ else {}
        if look_:
            more["hex"] = look_["hex"]
        add(kind, t, "measured" if kind in ("raised_box", "vent") else "inferred", sure_, LIDAR, **more)
    for line in rail_lines:
        features.append({"id": f"f{len(features) + 1}", "kind": "railing", "from": home(line["from"]), "to": home(line["to"]),
                         "height_m": line["height_m"], "how": "measured", "confidence": round(0.35 + 0.4 * line["seen"], 2), "source": LIDAR})
    decks = _decks(frame, s, photos, rail_at, vocabulary)
    for deck in decks + _terraces(frame, s, things, rail_at, walls, ring, decks, main["height_m"] if main else 0.0):
        add("deck", deck, "inferred", deck["confidence"], "+".join([LIDAR, *photos]), ring=homes(deck["ring"]), hex=deck.get("hex"))
    for g in _green(frame, s, photos):
        add("planter", g, "measured", g["confidence"], "+".join(photos), ring=homes(g["ring"]))
    if s["leafy"].sum() * CELL**2 > 2:
        for part in surface.components(s["leafy"], int(2 / CELL**2)):
            green = max((float(np.median(p["ndvi"][part])) for p in photos.values()), default=1.0)
            if green < 0.12:   # the laser goes through it but it is not green: glasshouse, trellis, furniture
                box = surface.box_of(part, frame)
                if box["area_m2"] >= 3 and box["fills"] > 0.7 and box["size"][1] > 1.2 and surface.polygon_erode(s["outline"], 0.6)[part].mean() > 0.7:
                    add("raised_box", box, "measured", 0.4, LIDAR, ring=homes(surface.outline_of(part, frame)), see_through=True)
                continue
            add("tree_over", surface.box_of(part, frame), "measured", 0.7, LIDAR, ring=homes(surface.outline_of(part, frame)))
    for w in walls:
        if w.get("share", 0) >= 0.4:
            a, b = ring[w["side"]], ring[(w["side"] + 1) % len(ring)]
            features.append({"id": f"f{len(features) + 1}", "kind": "parapet", "side": w["side"], "faces": surface.side_of(ring, w["side"]),
                             "from": home(a), "to": home(b), "height_m": w["height_m"], "along": w["share"], "how": "measured",
                             "confidence": round(0.4 + 0.5 * w["share"] * w["seen"], 2), "source": LIDAR})
    for p in patches:
        p["at"] = home(p["at"])
        features.append({"id": f"f{len(features) + 1}", **p})

    # No thing is surer than its kind has proved to be: "real" counts those judged by eye on 44 roofs.
    proved = {k["id"]: (k["real"][0] + 1) / (k["real"][1] + 2) for k in vocabulary["features"] if "real" in k}
    for f in features:
        f["confidence"] = round(min(f["confidence"], proved.get(f["kind"], 1.0)), 2)

    return base | {
        "state": "measured", "ground_height_navd88_m": round(s["ground"], 2),
        "roof_area_m2": round(float(s["roof"].sum()) * CELL**2, 1), "roof_edge": homes(surface.outline_of(_whole(s["roof"]), frame, 0.35)),
        "shape": {**shape, "how": "measured", "confidence": round(sure, 2), "margin": round(margin, 3), "source": LIDAR,
                  "coarse": fit.coarse(shape["id"]), "numbers": numbers, "planes_explain": round(explained, 2)},
        "height_m": {"main": round((main["height_m"] if main else 0.0), 2),
                     "top": round(float(np.percentile(s["z"][s["work"] | s["rooms_at"]], 99.5)) - s["ground"], 2)},
        "facets": [{"pitch_deg": round(f["pitch_deg"], 1), "falls": round(f["falls"]), "area_m2": round(f["area_m2"], 1),
                    "height_m": round(f["z"] - s["ground"], 2), "ring": homes(surface.outline_of(_whole(s["owner"] == f["label"]), frame, 0.4))}
                   for f in sorted(s["body"], key=lambda f: -f["area_m2"])],
        "main_part": main["id"] if main else None, "parts": parts_out, "features": features, "not_resolvable": BLIND, "model": None}


def _seen_on(photos: dict, at: np.ndarray, s: dict) -> dict | None:
    """The thing's own colour and how far it is from the roof round it (the sunnier photograph)."""
    best = None
    for p in photos.values():
        dark = p["dark"] if p["dark"] is not None else np.zeros(at.shape, bool)
        lit = at & ~dark & p["covered"]
        if lit.sum() < max(2, 0.4 * at.sum()):
            continue
        rim = (cv2.dilate(at.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0) & ~(cv2.dilate(at.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0) & s["work"] & ~dark
        mine = np.median(p["lab"][lit], 0)
        round_ = np.median(p["lab"][rim], 0) if rim.sum() >= 8 else mine
        got = {"hex": colour.to_hex(mine), "differs": colour.delta_e(mine, round_), "lit": int(lit.sum())}
        if best is None or got["lit"] > best["lit"]:
            best = got
    return best


def _decks(frame: Frame, s: dict, photos: dict, rail_at: np.ndarray, vocabulary: dict) -> list[dict]:
    """Decks: a flat rectangle that is timber-coloured, or closed in by a railing. Both together are sure."""
    out = []
    flat = np.isin(s["owner"], [f["label"] for f in s["body"] if f["pitch_deg"] < surface.FLAT_DEG]) & s["work"]
    flat &= ~(cv2.dilate((s["wells_at"] | s["breaks"]).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0)
    if not flat.any():
        return out
    wood = np.zeros(flat.shape, np.uint8)
    colour_of = {}
    for key, p in photos.items():
        lab = p["lab"]
        dark = p["dark"] if p["dark"] is not None else np.zeros(flat.shape, bool)
        here = flat & ~dark & (lab[..., 1] > 3.5) & (lab[..., 2] > 9) & (lab[..., 2] < 30) & (lab[..., 0] > 28) & (lab[..., 0] < 72) & (p["ndvi"] < 0.12)
        wood += cv2.morphologyEx(here.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        colour_of[key] = lab
    need = 2 if len(photos) == 2 else 1
    woody = cv2.morphologyEx((wood >= need).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)) > 0
    if woody.sum() < 0.65 * flat.sum():
        for part in surface.components(woody & flat, int(4 / CELL**2)):
            box = surface.box_of(part, frame)
            if box["fills"] < 0.6 or box["size"][1] < 1.4:
                continue
            fenced = float((surface._ring_round(part, 3) & rail_at).sum()) / max(int(surface._ring_round(part, 1).sum()), 1)
            mid = np.median(next(iter(colour_of.values()))[part], 0)
            out.append({**box, "ring": surface.outline_of(part, frame), "hex": colour.to_hex(mid), "confidence": min(0.85, 0.45 + fenced)})
    # Closed in by railings: the ground inside a loop of rail lines, walls and outline.
    if rail_at.sum() >= 24:
        barrier = cv2.dilate(rail_at.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
        barrier |= cv2.dilate(s["rooms_at"].astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
        for part in surface.components(flat & ~barrier & surface.polygon_erode(s["outline"], 0.3), int(4 / CELL**2)):
            rim = surface._ring_round(part, 2)
            closed = float((rim & barrier).sum()) / max(int(rim.sum()), 1)
            area = part.sum() * CELL**2
            fenced = float((rim & (cv2.dilate(rail_at.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0)).sum()) / max(int(rim.sum()), 1)
            if closed < 0.55 or fenced < 0.35 or area > 0.6 * s["total_m2"]:
                continue
            if any(np.hypot(d["at"][0] - surface.box_of(part, frame)["at"][0], d["at"][1] - surface.box_of(part, frame)["at"][1]) < 2 for d in out):
                continue
            out.append({**surface.box_of(part, frame), "ring": surface.outline_of(part, frame), "confidence": min(0.75, 0.3 + 0.5 * closed)})
    return out


def _terraces(frame: Frame, s: dict, things: list, rail_at: np.ndarray, walls: list, ring, decks: list, main_m: float) -> list[dict]:
    """A lower flat part beside the top floor, of a size to stand on, that is furnished, fenced or paved: a
    terrace. It is called a deck with little confidence unless its boards or its railing were seen."""
    out = []
    for f in s["body"]:
        at = s["owner"] == f["label"]
        area = float(at.sum()) * CELL**2
        if f["pitch_deg"] >= surface.FLAT_DEG or not 5 <= area <= 70 or f["z"] - s["ground"] > main_m - 1.9 or f["z"] - s["ground"] < 2.2:
            continue
        inner = surface.polygon_erode(at, 0.5)
        busy = float((s["above"][inner] > 0.2).mean()) if inner.any() else 0.0
        fenced = float((surface._ring_round(at, 3) & rail_at).sum() > 6)
        wall = any(w.get("share", 0) > 0.5 and w.get("height_m", 0) > 0.7 for w in walls)
        if busy < 0.08 and not fenced and not wall:
            continue
        box = surface.box_of(at, frame)
        if any(np.hypot(d["at"][0] - box["at"][0], d["at"][1] - box["at"][1]) < max(2, 0.5 * max(box["size"])) for d in decks):
            continue
        out.append({**box, "ring": surface.outline_of(_whole(at), frame, 0.4), "confidence": round(0.35 + 0.15 * (busy >= 0.08) + 0.15 * fenced + 0.1 * wall, 2)})
    return out


def _green(frame: Frame, s: dict, photos: dict) -> list[dict]:
    if not photos:
        return []
    votes = sum(((p["ndvi"] > 0.17) & (p["lab"][..., 0] > 18)).astype(np.uint8) for p in photos.values())
    at = (votes >= min(2, len(photos))) & (s["work"] | s["rooms_at"])
    at = cv2.morphologyEx(at.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)) > 0
    return [{**surface.box_of(part, frame), "ring": surface.outline_of(part, frame), "height_m": round(float(np.percentile(s["above"][part], 80)), 2),
             "confidence": 0.6 if len(photos) == 2 else 0.4} for part in surface.components(at, int(0.75 / CELL**2))]


def outline_move(rows: list[dict], me: dict, frame: Frame, z: np.ndarray) -> np.ndarray:
    """How far the mapped outline is moved onto the measured edges: this building's own best move, with the
    neighbours' usual move as the starting belief (the map is mostly off by one amount along a street)."""
    near = [r for r in rows if "outline" in r and math.hypot(r["at"][0] - me["at"][0], r["at"][1] - me["at"][1]) < 90]
    usual = np.zeros(2)
    if len(near) >= 5:
        moves = np.array([[r["outline"]["e"], r["outline"]["n"]] for r in near])
        weight = np.array([min(1.0, r["outline"]["gain"] + 0.1) for r in near])
        usual = np.array([place._weighted_median(moves[:, k], weight) for k in (0, 1)])
    dx, dy, _ = surface.outline_offset(frame, z, usual=(float(usual @ frame.u), float(usual @ frame.v)))
    return dx * frame.u + dy * frame.v

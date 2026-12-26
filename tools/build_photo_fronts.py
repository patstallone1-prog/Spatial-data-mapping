"""The fronts read off photographs (vision-1223/facades: 1,449 walls) as house fits the page already draws, for Unreal's tiles.

Each wall's windows, garages and front door are put on the house's own outline, in metres along its front and up from its
foot, in the page's own record (``kerbside.facade_fits/1``: frontageFitFor). Only what was read well is taken:
where and what kind each opening is, and the wall's and the garage door's colour as seen (``colour``). Not bays.

    python tools/build_photo_fronts.py <facades folder> <imagery folder> <vocab.json> [--write]
    python tools/build_photo_fronts.py <facades folder> --colours     (only the colours, on the fits already made)

Houses that have a fit already keep it, and buildings of shops keep their shop fronts. A house whose measured roof
ends its walls lower (docs/sf-corridor-measured-roofs.json) is fitted at that height.
"""

from __future__ import annotations

import glob
import hashlib
import json
import math
import sys
from collections import Counter, defaultdict
from itertools import pairwise
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from tile_frontage_fits import MANIFEST, TILE_DEG

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
REGION = "sf-photo-fronts"
#: The imagery run's own frame (tools/vision/imagery/common.py): metres from this point.
LAT0, LON0 = 37.798, -122.43
M_LAT = math.pi * 6378137.0 / 180
M_LON = M_LAT * math.cos(math.radians(LAT0))
#: How far a wall's ends may stand off the outline edge they are laid on (m), and how much of the wall that edge must be.
OFF_M, SHARE = 1.6, 0.35
#: A wall seen this well at least; an opening at least this sure, and no smaller than this either way (m).
VIEW, SURE, LEAST_M = 0.5, 0.3, 0.25
#: Wider fronts than this wait: on them the boxes came out wider than the building (seen on two of twelve, 24 December).
WIDEST_M = 12.0
STAIRS = {"tunnel_stair": "long_stair", "tunnel_stair_arched": "long_stair", "long_stair": "long_stair",
          "long_stair_side": "long_stair", "stoop": "short_stair"}
ALCOVES = {"recessed_porch", "arched_recess", "shallow_alcove", "portico_columns", "shared_lobby", "shop_recessed"}
#: Where a stair's top was not seen: the middle one of the 154 long and 575 short stairs measured here before (m).
THRESHOLD_M = {"long_stair": 2.17, "short_stair": 0.7}
GRIDS = {"sectional_small", "sectional_lights", "carriage_lights", "large_wood_panels"}


#: A colour read less surely than this is left to the street's own (115 of 895 walls; looked at on 40 houses beside their photographs).
COLOUR_SURE = 0.45


def lab(hex_: str) -> tuple[float, float, float]:
    r, g, b = (c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (int(hex_[i : i + 2], 16) / 255 for i in (1, 3, 5)))
    x, y, z = ((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505, 0.2126 * r + 0.7152 * g + 0.0722 * b, (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089)
    x, y, z = (c ** (1 / 3) if c > 0.008856 else 7.787 * c + 16 / 116 for c in (x, y, z))
    return 116 * y - 16, 500 * (x - y), 200 * (y - z)


def hexed(light: float, a: float, b: float) -> str:
    y = (light + 16) / 116
    x, y, z = (c**3 if c**3 > 0.008856 else (c - 16 / 116) / 7.787 for c in (y + a / 500, y, y - b / 200))
    x, z = x * 0.9505, z * 1.089
    rgb = (3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z)
    return "#" + "".join(f"{round(255 * max(0, min(1, 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055))):02x}" for c in rgb)


def colour(read: dict | None) -> str | None:
    """The paint a photograph shows. What was seen (``hex``) has the right hue; the reading's own correction for the light
    (``paint_hex``) often has not, so it only steadies the lightness, and the hue of a wall in the shade, which is blue."""
    if not read or not read.get("hex") or (read.get("confidence") or 0) < COLOUR_SURE:
        return None
    seen, put = lab(read["hex"]), lab(read.get("paint_hex") or read["hex"])
    shade = bool(read.get("shade"))
    k = 0.5 if shade else 0.0 if abs(put[0] - seen[0]) > 30 else 0.25
    h = 0.3 if shade else 0.0
    return hexed(min(93.0, seen[0] * (1 - k) + put[0] * k), *(seen[i] * (1 - h) + put[i] * h for i in (1, 2)))


def flat(p) -> tuple[float, float]:
    return (p[0] - LON0) * M_LON, (p[1] - LAT0) * M_LAT


def lonlat(p) -> list[float]:
    return [round(LON0 + p[0] / M_LON, 8), round(LAT0 + p[1] / M_LAT, 8)]


def front(points: list, wall: dict, facts: dict) -> tuple[list, list, float] | None:
    """The wall's two ends on the outline's own line (left and right as seen from the street), and its length there."""
    moved = facts.get("frame_moved_m") or [0, 0, 0, 0]
    left, right = wall["left"], wall["right"]
    L = math.dist(left, right)
    if L < 1:
        return None
    t = ((right[0] - left[0]) / L, (right[1] - left[1]) / L)
    left = [left[0] + t[0] * moved[0], left[1] + t[1] * moved[0]]
    L = facts["wall_m"][0]
    ring, best, spans = [flat(p) for p in points], None, []
    for a, b in pairwise(ring):
        e = math.dist(a, b)
        if e < 0.5 or abs(((b[0] - a[0]) * t[0] + (b[1] - a[1]) * t[1]) / e) < 0.985:
            continue
        off = abs((a[0] - left[0]) * -t[1] + (a[1] - left[1]) * t[0])
        s = sorted(((p[0] - left[0]) * t[0] + (p[1] - left[1]) * t[1]) for p in (a, b))
        on = min(L, s[1]) - max(0, s[0])
        if off <= OFF_M and on > 0:
            spans.append((max(0, s[0]), min(L, s[1])))
            if best is None or on > best[0]:
                best = (on, a, b, e)
    # (A front with bays is several short edges, one behind another: together they are the wall.)
    seen, end = 0.0, 0.0
    for x0, x1 in sorted(spans):
        seen, end = seen + max(0.0, x1 - max(x0, end)), max(end, x1)
    if best is None or seen < SHARE * L:
        return None
    _, a, b, e = best
    u = ((b[0] - a[0]) / e, (b[1] - a[1]) / e)
    if u[0] * t[0] + u[1] * t[1] < 0:
        u = (-u[0], -u[1])
    k = (left[0] - a[0]) * u[0] + (left[1] - a[1]) * u[1]
    A = (a[0] + u[0] * k, a[1] + u[1] * k)
    return lonlat(A), lonlat((A[0] + u[0] * L, A[1] + u[1] * L)), L


def bars(draw: dict) -> tuple[list, list]:
    """The lines that go right across a kind of window, as the page takes them: from its left, and from its top."""
    up, over = set(), set()
    for line in [*draw["lines"], *draw["heavy"]]:
        if isinstance(line, str):
            continue
        x0, y0, x1, y1 = line
        if x0 == x1 and abs(y1 - y0) >= 0.95:
            up.add(round(x0, 3))
        if y0 == y1 and abs(x1 - x0) >= 0.95:
            over.add(round(1 - y0, 3))
    return sorted(up), sorted(over)


def rect(box: list, L: float, top: float) -> dict | None:
    """A box [left, foot, right, head] held to the wall, or None where too little of it is left."""
    x0, y0, x1, y1 = max(0.08, box[0]), max(0.0, box[1]), min(L - 0.08, box[2]), min(top - 0.12, box[3])
    if x1 - x0 < LEAST_M or y1 - y0 < LEAST_M or (x1 - x0) * (y1 - y0) < 0.7 * (box[2] - box[0]) * (box[3] - box[1]):
        return None
    return {"u": round(x0, 3), "v": round(y0, 3), "w": round(x1 - x0, 3), "h": round(y1 - y0, 3)}


def across(a: dict, b: dict) -> bool:
    return (min(a["u"] + a["w"], b["u"] + b["w"]) - max(a["u"], b["u"]) > 0.05
            and min(a["v"] + a["h"], b["v"] + b["h"]) - max(a["v"], b["v"]) > 0.05)


def fit(feature: dict, wall: dict, facts: dict, kinds: dict, height: float) -> dict | str:
    placed = front(feature["points"], wall, facts)
    if placed is None:
        return "not on its outline"
    a, b, L = placed
    openings, doors = [], []
    for g in facts["garages"]:
        at = rect(g["box"], L, height)
        if at and g["confidence"] >= SURE and 1.8 <= at["w"] <= 7 and at["v"] < 0.8 and not any(across(at, o) for o in openings):
            openings.append({**at, "kind": "garage_candidate", "role": "garage", "render_allowed": True, "confidence": g["confidence"],
                             "role_certainty": "high" if g["confidence"] >= 0.85 else "medium",
                             "design": {"shape": "standard", "vertical_bars": [], "horizontal_bars": [],
                                        "panel_style": "sectional_grid" if g["type"] in GRIDS else "horizontal_sections",
                                        **({"colour": c} if (c := colour(g.get("paint"))) else {})}})
    for e in sorted(facts["entrances"], key=lambda e: -e["confidence"]):
        at = rect(e["box"], L, height)
        if at and e["type"] != "side_gate" and not any(across(at, o) for o in openings):
            doors.append((e, at))
            openings.append({**at, "kind": "door", "role": "entrance", "render_allowed": False, "confidence": e["confidence"],
                             "role_certainty": "medium", "design": {"shape": "tall", "vertical_bars": [], "horizontal_bars": []}})
    n = 0
    for w in facts["windows"]:
        at = rect(w["box"], L, height)
        if at is None or w["confidence"] < SURE or any(across(at, o) for o in openings):
            continue
        kind = kinds.get(w["type"])
        up, over = bars(kind["draw"]) if kind else ([], [0.5])
        arched = bool(kind) and kind["draw"]["shape"] in ("arched", "segmental", "fanlight", "gothic")
        design = {"shape": "arched" if arched else "tall" if at["h"] > 1.6 * at["w"] else "standard", "style": "divided_panes",
                  "vertical_bars": up, "horizontal_bars": over, "panes_basis": f"read:{w['type']}"}
        if arched:
            design["arch_spring_fraction"] = round(min(0.85, max(0.35, 1 - at["w"] / 2 / at["h"])), 3)
        openings.append({**at, "kind": "window", "role": "window", "role_certainty": "high", "confidence": w["confidence"], "design": design})
        n += 1
    if n < 2 and not doors:
        return "too little on it"
    for i, o in enumerate(openings):
        o["id"] = f"opening-{i}"
    source = facts["picture"]
    out = {"building_id": str(feature["osm_id"]), "region": REGION, "address": feature.get("address") or {}, "a": a, "b": b,
           "width_m": round(L, 3), "height_m": round(height, 3), "canonical_footprint": feature["points"],
           "canonical_geometry_modified": False, "conflicts": [], "review_status": "auto_accepted_visual_parameters",
           "openings": openings,
           "appearance": {"colour": c, "colour_basis": "seen in the photograph"} if (c := colour((facts.get("colours") or {}).get("wall"))) else {},
           "details": [], "certainty": {"tier": "low", "ai_review_required": True},
           "inch_accuracy_verified": False, "attribution": source.get("attribution"), "license_id": source.get("licence"),
           "source_locator": f"{source.get('source')}:{source.get('source_id')}"}
    if doors:
        e, at = doors[0]
        kind = STAIRS.get(e["type"], "flat_alcove" if e["type"] in ALCOVES else "flush")
        leaf = e.get("door_box") if e.get("door") != "hidden" else None
        entry = {"door_id": next(o["id"] for o in openings if o["kind"] == "door"), "kind": kind, "u": at["u"], "w": at["w"], "threshold_m": 0.0}
        if leaf and leaf[2] - leaf[0] > 0.6 and leaf[0] >= 0 and leaf[2] <= L:
            entry.update(u=round(leaf[0], 3), w=round(leaf[2] - leaf[0], 3))
        if kind in THRESHOLD_M:
            seen = leaf[1] if leaf else 0
            entry["threshold_m"] = round(seen if seen > 0.3 else THRESHOLD_M[kind], 3)
            entry["recess_width_m"] = at["w"]
        elif kind == "flat_alcove":
            entry["alcove"] = {"u": at["u"], "width_m": at["w"], "depth_m": round(min(1.8, max(0.6, e.get("depth_m") or 1.2)), 2),
                               "depth_basis": "inferred", "width_basis": "read"}
        if e.get("door") in ("metal_gate", "wood_gate") and kind != "flush":
            entry["gate"] = {"basis": "read", "colour": None, "opens": True, "style": "bars" if e["door"] == "metal_gate" else "boards",
                             "u": at["u"], "w": at["w"], "h": min(2.2, at["h"])}
        out["primary_entry"] = entry
    return out


def write(fits: dict, manifest: dict) -> None:
    kept = [t for t in manifest["tiles"] if t["region"] != REGION]
    cells = defaultdict(dict)
    for key, f in sorted(fits.items()):
        cells[math.floor(f["a"][0] / TILE_DEG), math.floor(f["a"][1] / TILE_DEG)][key] = f
    folder = DOCS / "fits" / REGION
    folder.mkdir(parents=True, exist_ok=True)
    for old in folder.glob("*.json"):
        old.unlink()
    tiles = []
    for (i, j), houses in sorted(cells.items()):
        body = json.dumps({"schema": "kerbside.facade_fits/1", "buildings": houses}, separators=(",", ":"), sort_keys=True).encode()
        sha = hashlib.sha256(body).hexdigest()
        path = f"fits/{REGION}/{i}_{j}-{sha[:12]}.json"
        (DOCS / path).write_bytes(body)
        xs, ys = zip(*(p for f in houses.values() for p in f["canonical_footprint"]), strict=True)
        tiles.append({"region": REGION, "cell": [i, j], "bbox": [min(xs), min(ys), max(xs), max(ys)], "count": len(houses),
                      "path": path, "sha256": sha, "bytes": len(body)})
    manifest["tiles"] = kept + tiles
    manifest["houses"] = sum(t["count"] for t in manifest["tiles"])
    manifest["version"] = hashlib.sha256("".join(t["sha256"] for t in manifest["tiles"]).encode()).hexdigest()[:16]
    (DOCS / MANIFEST).write_text(json.dumps(manifest, indent=1) + "\n")
    print(f"{len(tiles)} tiles, {sum(t['bytes'] for t in tiles) / 1e6:.1f} MB")


def paint(fits: dict, facades: Path) -> Counter:
    """The colours of the photograph each fit was read from, put on the fit; its openings stay as they are."""
    n = Counter()
    for key, f in fits.items():
        for path in glob.glob(str(facades / f"walls/{key}-*.json")):
            facts = json.loads(Path(path).read_text())
            source = facts.get("picture") or {}
            if f"{source.get('source')}:{source.get('source_id')}" != f["source_locator"] or abs(facts["wall_m"][0] - f["width_m"]) > 0.05:
                continue
            wall = colour((facts.get("colours") or {}).get("wall"))
            f["appearance"] = {"colour": wall, "colour_basis": "seen in the photograph"} if wall else {}
            n["walls" if wall else "walls left"] += 1
            for o in f["openings"]:
                g = next((g for g in facts["garages"] if o["role"] == "garage" and abs(max(0.08, g["box"][0]) - o["u"]) < 0.02), None)
                if g and (c := colour(g.get("paint"))):
                    o["design"]["colour"] = c
                    n["garage doors"] += 1
            break
    return n


def main() -> None:
    if "--colours" in sys.argv:
        manifest = json.loads((DOCS / MANIFEST).read_text())
        fits = {k: f for t in manifest["tiles"] if t["region"] == REGION for k, f in json.loads((DOCS / t["path"]).read_text())["buildings"].items()}
        print(dict(paint(fits, Path(sys.argv[1]))))
        write(fits, manifest)
        return
    facades, imagery = Path(sys.argv[1]), Path(sys.argv[2])
    kinds = {e["id"]: e for e in json.loads(Path(sys.argv[3]).read_text())["windows"]}
    walls: dict[str, dict] = {}
    for f in glob.glob(str(imagery / "run*/shards/*.json")):
        walls.update({w["wall_id"]: w for w in json.loads(Path(f).read_text()).get("walls") or []})
    manifest = json.loads((DOCS / MANIFEST).read_text())
    kept = [t for t in manifest["tiles"] if t["region"] != REGION]
    have = {b for t in kept for b in json.loads((DOCS / t["path"]).read_text())["buildings"]}
    ways = {str(w["osm_id"]): w for w in json.loads((DOCS / "sf-corridor-3d.json").read_text())["ways"] if w.get("kind") == "building"}
    eaves = json.loads((DOCS / "sf-corridor-measured-roofs.json").read_text())["buildings"]
    read = sorted((json.loads(Path(f).read_text()) for f in glob.glob(str(facades / "walls/*.json"))),
                  key=lambda x: -((x.get("view") or {}).get("score") or 0))
    why, fits = Counter(), {}
    for facts in read:
        key = str(facts["building_id"])
        feature = ways.get(key)
        if not facts["usable"]:
            why["photo refused"] += 1
        elif key in have:
            why["fitted before"] += 1
        elif key in fits:
            why["another wall of it taken"] += 1
        elif feature is None or facts["wall_id"] not in walls:
            why["not in the city"] += 1
        elif feature.get("shops") or feature.get("shape"):
            why["shops, or drawn in parts"] += 1
        elif facts["wall_m"][0] > WIDEST_M:
            why["too wide to trust"] += 1
        elif facts["view"]["score"] < VIEW:
            why["seen badly"] += 1
        else:
            made = fit(feature, walls[facts["wall_id"]], facts, kinds, (eaves.get(key) or {}).get("eave_m") or float(feature["height_m"]))
            if isinstance(made, str):
                why[made] += 1
            else:
                fits[key] = made
                why["fitted"] += 1
    n = Counter(o["role"] for f in fits.values() for o in f["openings"])
    print(dict(why), "| openings", dict(n), "| doors", dict(Counter((f.get("primary_entry") or {}).get("kind") for f in fits.values())),
          "| under measured roofs", sum(k in eaves for k in fits))
    if "--write" not in sys.argv:
        return
    write(fits, manifest)


if __name__ == "__main__":
    main()

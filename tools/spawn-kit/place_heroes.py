"""Where each hero building stands on Kerbside's streets (docs/heroes.json, docs/162-hero-buildings.md).

    python tools/spawn-kit/place_heroes.py <rows.json> <glb dir> [--write]

``rows.json``: the Spawn world's own list of its landmarks, read as numbers (id, name, lat, lon,
turn, level, clear: the outline it takes, in metres in its own frame). For each one this finds

* the houses it takes the place of: every building of the page's payload with a third of its
  footprint (or of the hero's outline) inside the hero's outline;
* the turn, where the one told plainly does not lie on that footprint;
* how far to move it so that it stands on the footprint the city's map gives that building, not
  across the pavement or in the road: the shift, of up to MOVE_MOST_M, that puts most of its
  outline inside the footprints it replaces;
* how high its floor stands: the ground along its front, from the page's own terrain;
* what is still wrong: how much of the outline lies in a carriageway, on a neighbour, and how
  far the ground falls away along it.
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
import sys
from pathlib import Path

import numpy as np
from shapely.affinity import translate
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parents[2]
MID = (-122.41975, 37.79775)
PER_LON, PER_LAT = 87962.735, 111320.0
MOVE_MOST_M = 4.0
TAKES = 0.33
#: A turn is mended only where it was plainly wrong: up to TURN_MOST_DEG, and only when the outline
#: then fits the footprint this much better (the Buena Vista was told 8 degrees the wrong side of
#: west, and stood across the corner into Beach Street).
TURN_MOST_DEG = 25
TURN_GAINS = 0.1
#: Not a building: Lombard's flower beds, laid over the drawn street's own hill.
DRAPED = {"lombard"}
#: Paved from wall to wall on several levels: what its model leaves open is paved too (hero_terraces.mjs), and the city's own
#: paths, steps and garden walls there are not drawn.
TERRACED = {"ghirardelli"}
#: Open steps to sit on: no lawn over them, though the page draws the ground more coarsely than they are stepped.
STEPPED = {"sfterracewest"}
#: A model made for a whole hill, whose floor 0 is no street's: the height (metres) at which its ground-floor windows stand at the
#: streets all round it. At Beach Street's height, where its front point is, Ghirardelli Square stood ten metres in the ground.
LEVELS = {"ghirardelli": 18.2}
#: A pier shed stands on its own paved deck, which lay a hand under the park the city's map draws over the
#: whole wharf: lifted onto it (metres), and the deck's outline in the model's frame, where no grass grows.
DECKS = {"sfmasonp2": {"over_m": 0.2, "deck": [-20.8, -186.1, 20.8, 16.6]}, "sfmasonp3": {"over_m": 0.2, "deck": [-24.2, -185.6, 24.2, 16.6]}}


#: That world's levels are sea levels; the page's ground is the lidar's less its base, and the two
#: surveys differ by this much (the middle of the differences at the 20 told a level).
LEVEL_SHIFT_M = 0.6
#: A front whose ground is this far from the level told is not where its floor is told from (the
#: Maritime Museum's front is on the beach, a storey under its street): its level is used.
LEVEL_TRUST_M = 1.6
#: A drive drawn as a street with this much of itself inside a hero's grounds is the hero's own.
DRIVE_INSIDE = 0.6


def page(lon: float, lat: float) -> tuple[float, float]:
    return (lon - MID[0]) * PER_LON, -(lat - MID[1]) * PER_LAT


def lonlat(x: float, z: float) -> list[float]:
    return [round(MID[0] + x / PER_LON, 7), round(MID[1] - z / PER_LAT, 7)]


def outline(clear, turn: float, at: tuple[float, float]) -> list[Polygon]:
    """The rings of ``clear`` (polygons, and [x, z, r] rounds) in page metres."""
    a = math.radians(turn)
    c, s = math.cos(a), math.sin(a)
    out = []
    for ring in clear or []:
        if len(ring) in (2, 3) and not isinstance(ring[0], list):
            r = ring[2] if len(ring) == 3 else 1.0
            ring = [(ring[0] + r * math.cos(k * math.pi / 8), ring[1] + r * math.sin(k * math.pi / 8)) for k in range(16)]
        # (turn: clockwise as a bird sees it; x east, z south, so x' = x cos - z sin, z' = x sin + z cos)
        out.append(Polygon([(at[0] + x * c - z * s, at[1] + x * s + z * c) for x, z in ring]).buffer(0))
    return out


def fits(a, b) -> float:
    """How well one outline lies on another: what they share of what they cover together."""
    return a.intersection(b).area / a.union(b).area if a.area and b.area else 0.0


def mended_turn(clear, turn: float, at: tuple[float, float], home) -> tuple[float, tuple[float, float]]:
    """The turn (and where the row's own point then stands) at which the outline lies on ``home``,
    middle on middle; as told unless another fits TURN_GAINS better."""
    def middled(t):
        whole = unary_union(outline(clear, t, at))
        move = (home.centroid.x - whole.centroid.x, home.centroid.y - whole.centroid.y)
        return fits(translate(whole, *move), home), move
    told = middled(turn)[0]
    best, by, move = max((middled(turn + d / 2)[0] - 1e-4 * abs(d), d / 2, middled(turn + d / 2)[1]) for d in range(-2 * TURN_MOST_DEG, 2 * TURN_MOST_DEG + 1))
    return (turn + by, (at[0] + move[0], at[1] + move[1])) if best > told + TURN_GAINS else (turn, at)


class Terrain:
    def __init__(self) -> None:
        meta = json.loads((ROOT / "docs/sf-corridor-terrain.json").read_text())
        self.f = meta["frame"]
        raw = np.fromfile(ROOT / "docs/sf-corridor-terrain.bin", dtype="<i2")
        self.grid = raw[: self.f["cols"] * self.f["rows"]].reshape(self.f["rows"], self.f["cols"]) * 0.01

    def holds(self, x: float, z: float) -> bool:
        f = self.f
        return f["x0"] <= x <= f["x0"] + (f["cols"] - 1) * f["step_m"] and f["y0"] <= -z <= f["y0"] + (f["rows"] - 1) * f["step_m"]

    def at(self, x: float, z: float) -> float:
        f = self.f
        east, north = x, -z
        c, r = (east - f["x0"]) / f["step_m"], (north - f["y0"]) / f["step_m"]
        c0, r0 = int(np.clip(math.floor(c), 0, f["cols"] - 2)), int(np.clip(math.floor(r), 0, f["rows"] - 2))
        u, v, g = c - c0, r - r0, self.grid
        return float((g[r0, c0] * (1 - u) + g[r0, c0 + 1] * u) * (1 - v) + (g[r0 + 1, c0] * (1 - u) + g[r0 + 1, c0 + 1] * u) * v)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("rows", type=Path)
    ap.add_argument("models", type=Path)
    ap.add_argument("--write", action="store_true")
    args = ap.parse_args()
    ways = json.loads((ROOT / "docs/sf-corridor-3d.json").read_text())["ways"]
    shapes = json.loads((ROOT / "docs/sf-corridor-building-shapes.json").read_text())
    extra = next((v for v in shapes.values() if isinstance(v, list) and v and isinstance(v[0], dict) and v[0].get("kind") == "building"), [])
    houses, roads, streets = [], [], []
    for w in [*ways, *extra]:
        pts = w.get("points") or []
        if w.get("kind") == "building" and len(pts) >= 4:
            houses.append((str(w["osm_id"]), Polygon([page(*p[:2]) for p in pts]).buffer(0), w))
        elif w.get("kind") == "street" and len(pts) >= 2 and not w.get("tunnel"):
            roads.append(LineString([page(*p[:2]) for p in pts]).buffer((w.get("road_m") or 8) / 2, cap_style=2))
            streets.append(w)
    tree, road_tree, ground = STRtree([h[1] for h in houses]), STRtree(roads), Terrain()
    rows = [r for r in json.loads(args.rows.read_text()) if r["take"]]
    heroes = []
    for r in rows:
        report = json.loads((args.models / f"{r['id']}.json").read_text())
        at, turn = (r["x"], r["z"]), r["turn"] or 0.0
        rings = outline(r["clear"], turn, at)
        whole = unary_union(rings) if rings else Polygon()
        near = [houses[i] for i in tree.query(whole.buffer(6))] if rings else []
        taken = [h for h in near if h[1].area > 0 and (h[1].intersection(whole).area > TAKES * h[1].area or h[1].intersection(whole).area > 0.5 * whole.area)]
        move = (0.0, 0.0)
        if taken:
            home, best = unary_union([h[1] for h in taken]), -1.0
            told_turn, told_at = turn, at
            turn, at = mended_turn(r["clear"], turn, at, home)
            if turn != told_turn:
                print(f"{r['id']:18} turned {turn - told_turn:+.1f} and moved {at[0] - told_at[0]:.1f}, {at[1] - told_at[1]:.1f} to lie on its footprint")
                rings = outline(r["clear"], turn, at)
                whole = unary_union(rings)
            steps = [k * 0.5 for k in range(int(-MOVE_MOST_M * 2), int(MOVE_MOST_M * 2) + 1)]
            for dx in steps:
                for dz in steps:
                    if math.hypot(dx, dz) > MOVE_MOST_M:
                        continue
                    moved = Polygon() if whole.is_empty else translate(whole, dx, dz)
                    score = moved.intersection(home).area / moved.union(home).area - 0.004 * math.hypot(dx, dz)
                    if score > best + 1e-9:
                        best, move = score, (dx, dz)
        stood = (at[0] + move[0], at[1] + move[1])
        rings = outline(r["clear"], turn, stood)
        whole = unary_union(rings) if rings else Polygon()
        # (Taken again where it stands: a neighbour it now covers goes, one it no longer does stays.)
        taken = [h for h in near if h[1].area > 0 and (h[1].intersection(whole).area > TAKES * h[1].area or h[1].intersection(whole).area > 0.5 * whole.area)]
        ids = {h[0] for h in taken}
        a = math.radians(turn)
        front = None
        if rings:
            top = max(z for ring in r["clear"] for z in ([ring[1] + ring[2]] if not isinstance(ring[0], list) else [p[1] for p in ring]))
            xs = [p[0] for ring in r["clear"] for p in (ring if isinstance(ring[0], list) else [ring]) if isinstance(ring[0], list) and p[1] > top - 2.5] or [0.0]
            mid, z = (min(xs) + max(xs)) / 2, top + 0.6
            front = (stood[0] + mid * math.cos(a) - z * math.sin(a), stood[1] + mid * math.sin(a) + z * math.cos(a))
        if not all(ground.holds(x, z) for ring in rings for x, z in ring.exterior.coords):
            print(f"{r['id']:18} left out: part of it stands off the corridor's own ground")
            continue
        g0 = ground.at(*(front or stood))
        gm = ground.at(*stood)
        edge = [ground.at(x, z) for ring in rings for x, z in list(ring.exterior.coords)] or [g0]
        # (An unnamed drive inside the grounds is the hero's own, drawn with it.)
        drives = [int(i) for i in road_tree.query(whole) if not streets[i].get("name") and roads[i].intersection(whole).area > DRIVE_INSIDE * roads[i].area] if rings else []
        streets_met = [(streets[i].get("name"), roads[i].intersection(whole).area) for i in road_tree.query(whole) if i not in drives] if rings else []
        in_road = sum(a for _, a in streets_met)
        # (A ring mostly in the road or out on the pavement -- a flight of steps -- stops nobody.)
        solid = [ring for ring in rings if sum(roads[i].intersection(ring).area for i in road_tree.query(ring) if i not in drives) < 0.1 * ring.area]
        over = [(h[0], round(h[1].intersection(whole).area, 1)) for h in near if h[0] not in ids and h[1].intersection(whole).area > 1.5]
        level = r.get("level")
        told = None if level is None or level != level else level - ground.f["base_m"] + LEVEL_SHIFT_M
        by_level = told is not None and abs(told - g0) > LEVEL_TRUST_M
        print(f"{r['id']:18} takes {len(ids)} moved {move} {'LEVEL' if by_level else 'front'} told {told and round(told, 2)} ground front {g0:.2f} mid {gm:.2f} edge {min(edge):.1f}..{max(edge):.1f} road m2 {in_road:.0f} on neighbours {over[:3]} drives {[streets[i]['osm_id'] for i in drives]} solid {len(solid)}/{len(rings)} box y {report['box'][0][1]}..{report['box'][1][1]}")
        heroes.append({
            "id": r["id"], "name": r["name"], "at": lonlat(*stood), "turn": round(turn, 2), "move": [round(stood[0] - r["x"], 1), round(stood[1] - r["z"], 1)],
            "front": lonlat(*(front or stood)), "level_y": LEVELS.get(r["id"], round(told, 2) if by_level else None),
            "rings": [[lonlat(*p) for p in list(ring.exterior.coords)[:-1]] for ring in solid],
            "drives": sorted(str(streets[i]["osm_id"]) for i in drives), "replaces": sorted(ids), "height_m": round(report["box"][1][1], 2), "neighbourhood": r.get("hood"),
            "triangles": report["triangles"], "far_triangles": report["far_triangles"], "finishes": report["finishes"],
            **({"drape": True} if r["id"] in DRAPED else {}), **DECKS.get(r["id"], {}), **({"terraced": True} if r["id"] in TERRACED else {}), **({"stepped": True} if r["id"] in STEPPED else {}),
        })
    if args.write:
        out = {"schema": "kerbside.heroes/1", "about": "Hero buildings modelled in the owner's own Spawn world, stood on Kerbside's streets in place of the houses generated there (tools/spawn-kit/landmark.mjs, place_heroes.py; docs/162-hero-buildings.md).",
               "license": "owner's content", "source": "https://www.spawn.co/", "heroes": heroes}
        (ROOT / "docs/heroes.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
        folder = ROOT / "docs/city/models/heroes"
        folder.mkdir(parents=True, exist_ok=True)
        for h in heroes:
            for name in (f"{h['id']}.glb", f"{h['id']}-far.glb"):
                shutil.copyfile(args.models / name, folder / name)
    return 0


if __name__ == "__main__":
    sys.exit(main())

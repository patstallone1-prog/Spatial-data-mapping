"""What stands or lies wrong in the finished map's streets, and by how much each corner of it has to move (docs/226).

    KERBSIDE_OODLE=<the engine's liboo2coremac64 dylib> python tools/unreal/street_mends.py <Content/.../Tiles/City_r1223d> --out <mends.json.gz>

It reads the models that are in the map, out of their own files (map_pieces.py), not the exports they once came from: of 41 squares some
have been laid in parts four times over. The folder holds copies of those the map names (its actors' files say which). Exported tiles
(tile_x_z.glb) can be read as well, for a city not yet laid.

Three things, all found by looking at what is drawn:

  openings  A street tree's opening is a thin sheet laid over the sidewalk, which runs on under it. On the page the two are told
            apart by depth offsets; Unreal has none, and the sheet lies 1 mm over the squares in the middle case, under them in one
            opening of five. Every opening goes up until GAP_M lies between them: the earth, the grate and the pebbles with it.
  poles     A lamp, sign, signal, meter or utility pole whose foot reaches over the street goes to the nearest place where the whole
            foot is on the sidewalk or an island. All that hangs on it goes along (arm, head, sign's face), and the wires' ends.

  shelters  A bus shelter with a foot in the roadway goes, whole, to the nearest place where all its feet are SHELTER_M behind the curb
            and no pole stands in it. (A boarding platform is the map's "shelter" too: it is ground to stand on.)

Collision is made of these same triangles (UKerbsideWorldLibrary::ConfigureSurfaceNanite), so it goes along; ``hangs`` are the boxes of
all that moves, by which the lights and the signals' lenses that hang there are found in the map.

Only corners move: no mesh is imported, no material or actor changes. ``mend_streets.py`` does it in Unreal.
"""
from __future__ import annotations

import argparse
import base64
import gzip
import json
import math
import re
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from tools.unreal.stripes_as_drawn import accessor, load

TILE_M = 250.0
#: So much lies between the sidewalk and the sheet over it. At 4 mm the squares still came through from across the street.
GAP_M = 0.008
#: A pole's foot clears the street by this much.
CLEAR_M = 0.03
#: The sidewalk is cut away under an opening (docs/226): Unreal draws it simplified, a centimetre or more off up close and more from afar, so
#: no gap between the two is enough. The sheet lies on the sidewalk's edge by TUCK_M; what is cut lies from BELOW_M under it to ABOVE_M over it.
TUCK_M, BELOW_M, ABOVE_M = 0.03, 0.3, 0.1
#: What bears no wire is taken out of the street when the nearest sidewalk is further than this; a wire's pole always goes there.
FAR_M, WIRE_FAR_M = 6.5, 13.0
#: A sidewalk is so much higher than the street under it; a ramp is not.
RAISED_M = 0.06
#: A pole's foot goes up or down by less than this.
STEP_M = 0.25
#: A wire this near a tall pole's middle, and no higher than its top, is tied to it.
TIED_M = 0.45
#: A shelter's feet stand so far behind the curb, and it goes no further than this.
SHELTER_M, SHELTER_FAR_M = 0.5, 4.0
#: Taken out: as far down as no street is.
DOWN_M = -40.0

WALK = re.compile(r"^walk(_narrow)?([:_]geometry)?$")
FIRM = re.compile(r"^(walk(_narrow)?|kerb|curb|median|plaza|tactile_warning|neutral_ground|front_walk|yard|park|lawn|service_yard|inferred:(paving|grass)|public_stairs|curb_ramp)([:_]geometry)?$")
STREET = re.compile(r"^(road|crossing|crossing_edges|waterworks:gutter|bike_lane|parking_bays|inferred:(asphalt|service)|parking_lot|driveway)([:_]geometry)?$")
SHEET, OVER = re.compile(r"^tree_pit(\|hard_ground)?$"), re.compile(r"^(tree_pit_soil|furniture:tree_grate|pebbles)$")
#: What a pole's foot may be; the rest of ``furniture`` may hang on it, but for LOOSE.
FOOT = re.compile(r"^furniture:(post|cylinder|parking_meter|street_light|utility_pole|trolley_pole|floodlight)$")
WIRE = re.compile(r"^furniture:\w*wire")
ROADWAY = re.compile(r"^(road|crossing|crossing_edges|waterworks:gutter|bike_lane)([:_]geometry)?$")
SHELTER = re.compile(r"^furniture:shelter(_ad)?$")
LOOSE = re.compile(r"^furniture:(\w*wire|road_legend|tree_grate|shelter|bench|bike_rack|litter_bin|post_box|drinking|hydrant|billboard)")


def surface_of(model: str) -> str:
    """The page's name of a surface by its model's file name in Unreal ("furniture_utility_pole_6dc9...", "walk_-9_-3_e565...")."""
    name = re.sub(r"(_-?\d+|_[0-9a-f]{32})+$", "", model)
    return re.sub(r"^tree_pit_hard_ground$", "tree_pit|hard_ground", re.sub(r"^(furniture|waterworks|inferred|park|fence|structure)_", r"\1:", name))


def squares(paths: list[Path]) -> list[tuple[str, object]]:
    """(square, what ``surfaces`` reads) of some exported tiles, or of a folder of the map's models."""
    out: dict[str, object] = {}
    for path in paths:
        if path.suffix == ".glb":
            out[re.search(r"tile_(-?\d+_-?\d+)\.glb$", path.name)[1]] = path
            continue
        for f in sorted(path.rglob("*.uasset")):
            if m := re.search(r"/tile_(-?\d+_-?\d+)", str(f)):
                out.setdefault(m[1], []).append(f)
    return sorted(out.items())


def surfaces(path):
    """(surface, corners, triangles' corner numbers) of each mesh of a square."""
    if isinstance(path, list):
        from tools.unreal.map_pieces import faces
        for f in path:
            at = faces(f.read_bytes()).reshape(-1, 3).astype(np.float32)
            if len(at):
                yield surface_of(f.stem), at, np.arange(len(at))
        return
    doc, raw = load(path)
    for node in doc["nodes"]:
        if "mesh" not in node:
            continue
        name = (node.get("extras") or {}).get("surface", "")
        for p in doc["meshes"][node["mesh"]]["primitives"]:
            at = accessor(doc, raw, p["attributes"]["POSITION"]).astype(np.float32)
            yield name, at, accessor(doc, raw, p["indices"]).ravel().astype(int) if "indices" in p else np.arange(len(at))


def heights(tris: np.ndarray, x0: float, z0: float, n: int, cell: float) -> np.ndarray:
    """The top of some triangles on a grid of n by n cells; -inf where none is."""
    out = np.full((n, n), -np.inf)
    side = n * cell
    tris = tris[(tris[:, :, 0].min(1) < x0 + side) & (tris[:, :, 0].max(1) > x0) & (tris[:, :, 2].min(1) < z0 + side) & (tris[:, :, 2].max(1) > z0)].astype(float)
    if not len(tris):
        return out
    up = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    for t in tris[np.abs(up[:, 1]) > 0.3 * np.linalg.norm(up, axis=1)]:
        a, b = (t[:, 0] - x0) / cell - 0.5, (t[:, 2] - z0) / cell - 0.5
        i0, i1, j0, j1 = max(0, math.ceil(a.min())), min(n - 1, int(a.max())), max(0, math.ceil(b.min())), min(n - 1, int(b.max()))
        whole = (b[1] - b[2]) * (a[0] - a[2]) + (a[2] - a[1]) * (b[0] - b[2])
        if i1 < i0 or j1 < j0 or abs(whole) < 1e-9:
            continue
        gx, gz = np.meshgrid(np.arange(i0, i1 + 1), np.arange(j0, j1 + 1))
        u = ((b[1] - b[2]) * (gx - a[2]) + (a[2] - a[1]) * (gz - b[2])) / whole
        v = ((b[2] - b[0]) * (gx - a[2]) + (a[0] - a[2]) * (gz - b[2])) / whole
        on, part = (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6), out[j0 : j1 + 1, i0 : i1 + 1]
        part[on] = np.maximum(part[on], (u * t[0, 1] + v * t[1, 1] + (1 - u - v) * t[2, 1])[on])
    return out


class Ground:
    """Triangles kept by the 25 m field they lie in, so that looking under one pole does not look through a city."""
    SIDE = 25.0

    def __init__(self, tris: np.ndarray):
        self.tris = tris
        lo, hi = (np.floor(f(tris[:, :, [0, 2]], axis=1) / self.SIDE).astype(int) for f in (np.min, np.max))
        rows = [(np.arange(len(tris)), lo)]
        for dx, dz in ((1, 0), (0, 1), (1, 1)):                      # (no piece of the ground is longer than two fields)
            over = ((hi - lo) >= (dx, dz)).all(1)
            rows.append((np.flatnonzero(over), lo[over] + (dx, dz)))
        number, cell = np.concatenate([r[0] for r in rows]), np.concatenate([r[1] for r in rows])
        order = np.lexsort((cell[:, 1], cell[:, 0]))
        number, cell = number[order], cell[order]
        cuts = np.flatnonzero((np.diff(cell, axis=0) != 0).any(1)) + 1
        self.cells = {tuple(cell[k[0]]): number[k] for k in np.split(np.arange(len(order)), cuts) if len(k)}

    def heights(self, x0: float, z0: float, n: int, cell: float) -> np.ndarray:
        a, b = (range(math.floor(v / self.SIDE), math.floor((v + n * cell) / self.SIDE) + 1) for v in (x0, z0))
        found = [self.cells[k] for k in ((i, j) for i in a for j in b) if k in self.cells]
        return heights(self.tris[np.unique(np.concatenate(found))] if found else self.tris[:0], x0, z0, n, cell)


def pieces(at: np.ndarray, idx: np.ndarray) -> list[np.ndarray]:
    """A mesh's corners by the pieces that hang together."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    _, same = np.unique(np.round(at.astype(float) * 500).astype(np.int64), axis=0, return_inverse=True)
    same = same.ravel()
    t = same[idx].reshape(-1, 3)
    joined = coo_matrix((np.ones(2 * len(t)), (np.r_[t[:, 0], t[:, 1]], np.r_[t[:, 1], t[:, 2]])), shape=(same.max() + 1,) * 2)
    part = connected_components(joined, directed=False)[1][same]
    order = np.argsort(part, kind="stable")
    return [at[c] for c in np.split(order, np.flatnonzero(np.diff(part[order])) + 1)]


def lack(sheet: np.ndarray, walk: np.ndarray, cell: float) -> float:
    """How much an opening's sheet has to go up (m). What is left under the sidewalk is less than a coin."""
    both = np.isfinite(sheet) & np.isfinite(walk)
    over = np.sort(walk[both] - sheet[both])[::-1]
    spare = int(0.005 / cell ** 2)
    return float(max(0.0, over[min(spare, len(over) - 1)] + GAP_M)) if len(over) else 0.0


def openings(sheets: list[np.ndarray], overs: list[np.ndarray], walk: Ground | None, cell: float = 0.04) -> list[dict]:
    """Every opening of a tile: where, how big, what it lacks, and whether it goes up, with all that lies in it.
    ``sheets`` and ``overs``: pieces as triangles (n, 3, 3)."""
    out, boxes = [], [(p[:, :, [0, 2]].min((0, 1)), p[:, :, [0, 2]].max((0, 1))) for p in overs]
    for p in sheets:
        lo, hi = p[:, :, [0, 2]].min((0, 1)), p[:, :, [0, 2]].max((0, 1))
        n = math.ceil((hi - lo).max() / cell)
        if n < 4:
            continue
        sheet, under = heights(p, lo[0], lo[1], n, cell), walk.heights(lo[0], lo[1], n, cell) if walk else np.full((n, n), -np.inf)
        mine = [o for o, (a, b) in zip(overs, boxes, strict=True) if ((a + b) / 2 > lo - 0.05).all() and ((a + b) / 2 < hi + 0.05).all()]
        top = np.maximum.reduce([sheet, *(heights(o, lo[0], lo[1], n, cell) for o in mine if len(o) < 400)])
        need = lack(sheet, under, cell)
        out.append({"at": ((lo + hi) / 2).tolist(), "size": (hi - lo).tolist(), "up": need, "shows": float(((under > top - 0.001) & np.isfinite(sheet)).sum() * cell ** 2),
                    "goes": need > 0.0005, "cut": outline(p, need if need > 0.0005 else 0.0)})
    return out


def place_for(foot: tuple[float, float], r: float, firm: np.ndarray, street: np.ndarray, others: np.ndarray, x0: float, z0: float, cell: float, base: float) -> tuple[float, float, float] | None:
    """The nearest place where a round foot is wholly on firm ground, clear of other feet and tree openings: (x, z, its height)."""
    from scipy import ndimage
    n = len(firm)
    good = np.isfinite(firm) & (firm >= street + RAISED_M)           # (never down a ramp: a pole stands behind a curb)
    good &= np.abs(firm - base) < STEP_M                            # (nor up on a garden wall)
    away = ndimage.distance_transform_edt(good) * cell
    z, x = np.mgrid[:n, :n]
    x, z = x0 + (x + 0.5) * cell, z0 + (z + 0.5) * cell
    fits = away >= r + CLEAR_M
    for ox, oz, near in others:
        fits &= np.hypot(x - ox, z - oz) > near + r + 0.1
    if not fits.any():
        return None
    k = np.unravel_index(np.argmin(np.where(fits, np.hypot(x - foot[0], z - foot[1]), np.inf)), fits.shape)
    return float(x[k]), float(z[k]), float(firm[k])


def hangs_on(pole: int, parts: list[dict]) -> list[int]:
    """The numbers of all pieces that touch a pole, or what touches it; never another pole that stands for itself."""
    lo, hi = np.array([p["lo"] for p in parts]), np.array([p["hi"] for p in parts])
    taken, todo = {pole}, [pole]
    while todo:
        q = todo.pop()
        for k in np.flatnonzero((lo <= hi[q] + 0.04).all(1) & (hi >= lo[q] - 0.04).all(1)):
            if k not in taken and not parts[k]["stands"] and not LOOSE.match(parts[k]["surface"]):
                taken.add(int(k))
                todo.append(int(k))
    return sorted(taken)


def tied(wire: dict, pole: dict, hung: list[dict]) -> np.ndarray:
    """Which corners of a wire are fast to a pole: at its own upper end, or at an arm or an insulator of it."""
    c, (x, z) = wire["corners"], pole["foot"]
    none = np.zeros(len(c), bool)
    if pole["hi"][1] - pole["lo"][1] < 4 or wire["lo"][0] > x + 3 or wire["hi"][0] < x - 3 or wire["lo"][2] > z + 3 or wire["hi"][2] < z - 3:
        return none
    near = (np.hypot(c[:, 0] - x, c[:, 2] - z) < TIED_M) & (c[:, 1] < pole["hi"][1] + 0.3) & (c[:, 1] > pole["lo"][1] + 3)
    for q in hung:
        if q is not pole and q["lo"][1] > pole["lo"][1] + 3:
            near |= ((c > q["lo"] - 0.12) & (c < q["hi"] + 0.12)).all(1)
    return near


def plan_poles(parts: list[dict], firm: Ground, street: Ground, pits: list[dict]) -> list[dict]:
    """The poles whose foot is over the street, where each goes, and the corners that go along: {tile: (from, by)}."""
    out = []
    feet = [(p["foot"][0], p["foot"][1], p["r"]) for p in parts if p["stands"]] + [(*o["at"], max(o["size"]) / 2) for o in pits]
    feet = np.array(feet).reshape(-1, 3)
    for number, p in enumerate(parts):
        if not p["stands"] or not FOOT.match(p["surface"]):
            continue
        (x, z), r, cell = p["foot"], p["r"], 0.025
        n = int(2 / cell)
        f, s = firm.heights(x - 1, z - 1, n, cell), street.heights(x - 1, z - 1, n, cell)
        gz, gx = np.mgrid[:n, :n]
        under = np.hypot((gx + 0.5) * cell - 1, (gz + 0.5) * cell - 1) < max(r, cell)
        share = float((np.isfinite(s) & (f < s - 0.02))[under].mean())
        here = max(f[n // 2, n // 2], s[n // 2, n // 2])
        if share <= 0.01 or not np.isfinite(here) or p["lo"][1] > here + 0.6:
            continue
        mine = hangs_on(number, parts)
        wires = [(q, end) for q in parts if WIRE.match(q["surface"]) and (end := tied(q, p, [parts[k] for k in mine])).any()]
        to, near = None, feet[(np.hypot(feet[:, 0] - x, feet[:, 1] - z) < 16) & (np.hypot(feet[:, 0] - x, feet[:, 1] - z) > 1e-3)]
        for reach, c in ((1.5, 0.02), (4.0, 0.04), (14.0, 0.1)):
            m = int(2 * reach / c)
            to = place_for((x, z), r, firm.heights(x - reach, z - reach, m, c), street.heights(x - reach, z - reach, m, c), near, x - reach, z - reach, c, p["lo"][1])
            if to and math.hypot(to[0] - x, to[1] - z) < reach - r - CLEAR_M:
                break
            to = None
        gone = not to or math.hypot(to[0] - x, to[1] - z) > (WIRE_FAR_M if wires else FAR_M)
        lift = 0.0 if gone else to[2] - p["lo"][1]
        by = np.array([0.0, DOWN_M, 0.0] if gone else [to[0] - x, lift if abs(lift) > 0.03 else 0.0, to[1] - z], np.float32)
        move: dict[str, list] = {}
        for k in mine:
            move.setdefault(parts[k]["tile"], []).append((parts[k]["corners"], np.repeat(by[None], len(parts[k]["corners"]), 0)))
        if not gone:
            for q, ends in wires:
                end = q["corners"][ends]
                move.setdefault(q["tile"], []).append((end, np.repeat(np.array([[by[0], 0, by[2]]], np.float32), len(end), 0)))
            feet = np.vstack([feet, [to[0], to[1], r]])
        out.append({"hangs": hanging([parts[k] for k in mine]), "surface": p["surface"], "at": [x, z], "over_street": round(share, 2), "by": by.tolist(), "gone": bool(gone), "wires": len(wires),
                    "pieces": len(mine), "move": move})
    return out


def parts_of(tile: str, name: str, at: np.ndarray, idx: np.ndarray) -> list[dict]:
    out = []
    for c in pieces(at, idx):
        lo, hi = c.min(0), c.max(0)
        foot = c[c[:, 1] < lo[1] + 0.3][:, [0, 2]]
        a, b = foot.min(0), foot.max(0)
        r = float((b - a).max() / 2)
        out.append({"tile": tile, "surface": name, "corners": c, "lo": lo, "hi": hi, "foot": tuple(((a + b) / 2).tolist()), "r": r,
                    "stands": bool(FOOT.match(name)) and hi[1] - lo[1] > 0.9 and r < 0.45})
    return out


def is_platform(name: str, lo: np.ndarray, hi: np.ndarray) -> bool:
    """A bus stop's boarding platform: in the map's "shelter", a low slab longer than any roof."""
    return name == "furniture:shelter" and max(hi[0] - lo[0], hi[2] - lo[2]) > 10 and hi[1] - lo[1] < 0.5


def cells(p: np.ndarray, cell: float, n: int) -> tuple[np.ndarray, np.ndarray]:
    """The cells (row, column) of a grid of n by n that some points fall in."""
    return tuple(np.clip((p / cell).astype(int), 0, n - 1).T[::-1])


def plan_shelters(parts: list[dict], firm: Ground, road: Ground) -> list[dict]:
    """The shelters with a foot in the roadway, each moved whole. ``parts``: all furniture, the poles where they will stand."""
    from scipy import ndimage
    mine = [k for k, p in enumerate(parts) if SHELTER.match(p["surface"])]
    posts = np.array([(*p["foot"], p["r"]) for p in parts if p["stands"]]).reshape(-1, 3)
    out, left = [], set(mine)
    lo, hi = (np.array([parts[k][s] for k in mine]).reshape(-1, 3) for s in ("lo", "hi"))
    while left:
        group, todo = set(), [left.pop()]
        while todo:
            q = todo.pop()
            group.add(q)
            for i in np.flatnonzero((lo <= parts[q]["hi"] + 0.06).all(1) & (hi >= parts[q]["lo"] - 0.06).all(1)):
                if mine[i] in left:
                    left.discard(mine[i])
                    todo.append(mine[i])
        c = np.concatenate([parts[k]["corners"] for k in group])
        base = c[:, 1].min()
        feet = np.unique(np.round(c[c[:, 1] < base + 0.3][:, [0, 2]], 2), axis=0)
        cell, reach = 0.05, SHELTER_FAR_M + 4
        x0, z0 = c[:, 0].mean() - reach, c[:, 2].mean() - reach
        n = int(2 * reach / cell)
        f, r = firm.heights(x0, z0, n, cell), road.heights(x0, z0, n, cell)
        street = np.isfinite(r) & (f < r + 0.02)
        stood = cells(feet - [x0, z0], cell, n)
        if not street[stood].any():
            continue
        good = np.isfinite(f) & ~street & (np.abs(f - base) < STEP_M)
        clear, behind = ndimage.distance_transform_edt(~street) * cell, ndimage.distance_transform_edt(good) * cell
        near = posts[np.hypot(posts[:, 0] - c[:, 0].mean(), posts[:, 1] - c[:, 2].mean()) < reach]
        import cv2
        hull = cv2.convexHull(c[:, [0, 2]].astype(np.float32))
        best = None
        steps = np.arange(-SHELTER_FAR_M, SHELTER_FAR_M + 1e-6, cell)
        for dx, dz in sorted(((a, b) for a in steps for b in steps if math.hypot(a, b) <= SHELTER_FAR_M), key=lambda d: math.hypot(*d)):
            k = cells(feet - [x0 - dx, z0 - dz], cell, n)
            if clear[k].min() < SHELTER_M or behind[k].min() < 0.05:
                continue
            if any(cv2.pointPolygonTest(hull, (float(x - dx), float(z - dz)), True) > -(rad + 0.1) for x, z, rad in near):
                continue
            was = f[stood][np.isfinite(f[stood])]
            best = (dx, dz, float(np.median(f[k]) - (np.median(was) if len(was) else base)))
            break
        row = {"surface": "furniture:shelter", "at": [float(c[:, 0].mean()), float(c[:, 2].mean())], "over_street": round(float(street[stood].mean()), 2), "gone": False,
               "wires": 0, "pieces": len(group), "by": [0.0, 0.0, 0.0], "hangs": [], "move": {}}
        if best:
            by = np.array([best[0], best[2] if abs(best[2]) > 0.03 else 0.0, best[1]], np.float32)
            row["by"], row["hangs"] = by.tolist(), hanging([parts[k] for k in group])
            for k in group:
                row["move"].setdefault(parts[k]["tile"], []).append((parts[k]["corners"], np.repeat(by[None], len(parts[k]["corners"]), 0)))
        out.append(row)
    return out


def hanging(parts: list[dict]) -> list[list[float]]:
    """The boxes of what moves together: [x, y, z, x, y, z]."""
    return [[round(float(v), 2) for v in (*p["lo"], *p["hi"])] for p in parts]


def boxed(opening: dict) -> list[float]:
    """An opening as Unreal is told of it: its box (X0, Y0, X1, Y1) and how far up, in cm."""
    (x, z), (w, d), rim = opening["at"], opening["size"], 0.03
    return [round(100 * v, 1) for v in (x - w / 2 - rim, z - d / 2 - rim, x + w / 2 + rim, z + d / 2 + rim)] + [round(100 * opening["up"], 2)]


def outline(sheet: np.ndarray, up: float) -> list[float] | None:
    """What is cut out of the sidewalk under an opening: [low, high, x, y, x, y, ...] in cm and Unreal's axes, a little within the
    sheet's own edge, so that it still lies on the sidewalk all round. None for a sheet that is not of one convex piece."""
    from shapely.geometry import MultiPoint
    a, b = sheet[:, 1] - sheet[:, 0], sheet[:, 2] - sheet[:, 0]
    area, hull = float(np.abs(a[:, 0] * b[:, 2] - a[:, 2] * b[:, 0]).sum() / 2), MultiPoint(sheet.reshape(-1, 3)[:, [0, 2]].astype(float)).convex_hull
    if hull.geom_type != "Polygon" or not 0.97 < area / hull.area < 1.03:
        return None
    within = hull.buffer(-TUCK_M, join_style="mitre").simplify(0.002)
    if within.geom_type != "Polygon" or within.area < 0.04:
        return None
    y = sheet[:, :, 1] + up
    return [round(100 * v, 2) for v in (float(y.min()) - BELOW_M, float(y.max()) + ABOVE_M, *(c for p in list(within.exterior.coords)[:-1] for c in p))]


def packed(moves: list[tuple[np.ndarray, np.ndarray]]) -> dict:
    """Corners and how each moves, one of each, in centimetres and Unreal's axes."""
    at, by = (np.concatenate([m[k] for m in moves]).astype(float)[:, [0, 2, 1]] * 100 for k in (0, 1))
    _, first = np.unique(np.round(at * 10).astype(np.int64), axis=0, return_index=True)
    return {"n": len(first), "at": base64.b64encode(at[first].astype("<f4").tobytes()).decode(), "by": base64.b64encode(by[first].astype("<f4").tobytes()).decode()}


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("tiles", nargs="+", type=Path)
    p.add_argument("--out", type=Path, required=True)
    a = p.parse_args()
    parts, firm, street, road, pits, raised, cuts, whole = [], [], [], [], [], {}, {}, 0
    moves: dict[str, list] = {}
    for key, path in squares(a.tiles):
        walk, sheets, overs = [], [], []
        for name, at, idx in surfaces(path):
            if WALK.match(name):
                walk.append(at[idx].reshape(-1, 3, 3))
            elif FIRM.match(name):
                firm.append(at[idx].reshape(-1, 3, 3))
            elif STREET.match(name):
                street.append(at[idx].reshape(-1, 3, 3))
                if ROADWAY.match(name):
                    road.append(street[-1])
            elif SHEET.match(name) or OVER.match(name):
                (sheets if SHEET.match(name) else overs).extend(together(at, idx))
            elif name.startswith("furniture:") and not re.match(r"^furniture:(road_legend|play)", name):
                for part in parts_of(key, name, at, idx):
                    if is_platform(name, part["lo"], part["hi"]):
                        firm.append(part["corners"].reshape(-1, 3, 3))
                    else:
                        parts.append(part)
        walk = np.concatenate(walk) if walk else np.zeros((0, 3, 3), np.float32)
        firm.append(walk)
        mine = openings(sheets, overs, Ground(walk) if len(walk) else None)
        pits.extend(mine)
        if boxes := [boxed(o) for o in mine if o["goes"]]:
            raised[key] = boxes
        if outs := [o["cut"] for o in mine if o["cut"]]:
            cuts[key] = outs
        whole += sum(not o["cut"] for o in mine)
        print(f"{key}: {len(mine)} openings, {sum(o['shows'] > 0.02 for o in mine)} with the sidewalk through them, {sum(o['goes'] for o in mine)} go up", flush=True)
    ground = Ground(np.concatenate(firm))
    poles = plan_poles(parts, ground, Ground(np.concatenate(street)), pits)
    for q in poles:                                                  # (a shelter makes room for the poles as they will stand)
        for p in parts:
            if p["stands"] and math.dist(p["foot"], q["at"]) < 1e-3:
                p["foot"] = (p["foot"][0] + q["by"][0], p["foot"][1] + q["by"][2])
    poles += plan_shelters(parts, ground, Ground(np.concatenate(road)))
    for q in poles:
        for key, m in q.pop("move").items():
            moves.setdefault(key, []).extend(m)
    doc = {"schema": "kerbside.street_mends/1", "gap_m": GAP_M, "openings": {"all": len(pits), "shown": int(sum(o["shows"] > 0.02 for o in pits)), "up": int(sum(o["goes"] for o in pits))},
           "stand": int(sum(q["stands"] for q in parts)), "poles": poles, "cuts": cuts, "tiles": {k: {**({"openings": {"n": len(raised[k]), "boxes": raised[k]}} if k in raised else {}), **({"poles": packed(moves[k])} if k in moves else {})} for k in sorted({*raised, *moves})}}
    a.out.write_bytes(gzip.compress(json.dumps(doc, separators=(",", ":")).encode(), 9, mtime=0))
    print(json.dumps({k: doc[k] for k in ("openings", "stand")}), f"{sum(map(len, cuts.values()))} cut out of the sidewalk, {whole} of another shape left; {len(poles)} poles over the street, {sum(q['gone'] for q in poles)} taken out")
    for q in sorted(poles, key=lambda q: math.hypot(q["by"][0], q["by"][2])):
        print(f"  {q['surface'][10:]:14} {q['at'][0]:9.2f} {q['at'][1]:9.2f}  {'taken out' if q['gone'] else format(100 * math.hypot(q['by'][0], q['by'][2]), '.0f') + ' cm'}, {100 * q['by'][1]:.0f} up, {q['pieces']} pieces, {q['wires']} wires")


def together(at: np.ndarray, idx: np.ndarray) -> list[np.ndarray]:
    """A mesh's triangles by opening: pieces whose boxes touch are one."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    tris = at[idx].reshape(-1, 3, 3)
    mid = tris[:, :, [0, 2]].mean(1)
    cell = np.floor(mid / 0.5).astype(np.int64)
    keys, same = np.unique(cell, axis=0, return_inverse=True)
    from scipy.spatial import cKDTree
    pairs = cKDTree(keys).query_pairs(1.5, output_type="ndarray")
    label = connected_components(coo_matrix((np.ones(len(pairs)), (pairs[:, 0], pairs[:, 1])), shape=(len(keys),) * 2), directed=False)[1][same.ravel()]
    return [tris[label == k] for k in range(label.max() + 1)]


if __name__ == "__main__":
    main()

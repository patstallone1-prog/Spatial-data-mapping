"""A ceiling hung in the homes' rooms that are too tall, as a small model of its own a square, for squares already in the map.

    python tools/unreal/lowered_ceilings.py --rooms <tile_x_z.glb> --tile <the square's tiles/tile_x_z.glb> --doors <its doors file>
        --manifest <an export's manifest.json> --out <patch folder> [--name ceilings1] [--pockets] [--only building,...]

A house recorded with too few storeys has rooms of 4 to 5 m (play test, 31 December 2026). How many storeys it has stays: its
windows stand on them. Room by room a second ceiling comes down to HANG_M over the floor, or to OVER_HEAD_M over that room's
highest window or door head if that is higher; a room that would not come down by WORTH_M stays as it is. It hangs between the walls
of the room, whose own upper part goes on over it unseen; where the stairwell is open to the room a strip of wall goes up from it to
the old ceiling, and the well itself stays as tall as it was. A lamp hangs under it where the old ceiling has one. Homes only:
shops, halls and garages are left tall. Nothing is taken up. The pieces go in as rooms do (setup_world.py ``rooms_only``) and stop
nobody.
"""

from __future__ import annotations

import hashlib
import json
import math
import struct
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

if (here := str(Path(__file__).resolve().parent)) not in sys.path:
    sys.path.insert(0, here)
import check_rooms

SURFACE = "lowered_ceiling"
#: The ceiling of a home's room; over a window's head by this much (its casing); and what it must gain to be worth hanging.
HANG_M, OVER_HEAD_M, WORTH_M = 2.95, 0.12, 0.4
#: The rooms are told apart on a grid of this size by the walls between these heights; how far a ceiling goes into its walls; the least room.
#: How far from a wall of too high windows the ceiling stops (--pockets).
POCKET_M = 0.9
CELL, WALLS_M, INTO_WALL, ROOM_M2 = 0.05, (2.78, 2.93), 2, 0.6
ROOMS_CELL_M = 62.5
HALLS = {"school", "church", "theatre", "hospital", "government", "civic", "university", "museum", "library", "hotel", "office", "commercial", "retail", "industrial", "warehouse", "garage", "garages", "parking", "supermarket", "fire_station", "sports_centre", "kindergarten", "public", "community_centre", "cinema"}
FITTING = {"radius": 0.21, "high": 0.065, "sides": 8, "colour": (0.79, 0.68, 0.45)}


def ways() -> dict[str, dict]:
    return {str(w["osm_id"]): w for w in json.loads((check_rooms.ROOT / "docs/sf-corridor-3d.json").read_text())["ways"] if w.get("kind") == "building"}


def is_home(way: dict | None) -> bool:
    """Neither a shop nor a hall (a home over a shop is one: the shop's own storey is left alone)."""
    if way is None:
        return False
    tags = way.get("tags") or {}
    said = {str(tags.get("building", "")).lower(), str(way.get("archetype", "")).lower()}
    named = any(tags.get(k) for k in ("shop", "amenity", "office", "leisure", "tourism"))
    return not named and not said & HALLS


def hung(floor: float, lid: float, heads: list[float]) -> tuple[float | None, str]:
    """Where a storey's ceiling comes down to, or None, and why. ``heads``: the tops of its windows and doors."""
    if lid - floor <= check_rooms.TALL_M:
        return None, "low enough"
    want = max([floor + HANG_M, *(h + OVER_HEAD_M for h in heads)])
    if lid - want < WORTH_M:
        return None, "window as high as the ceiling"
    return want, "hung" if want <= floor + HANG_M + 0.01 else "hung over a high window"


def turned(p: np.ndarray, angle: float) -> np.ndarray:
    """Places turned about the upright axis."""
    c, s = math.cos(angle), math.sin(angle)
    out = np.array(p, float)
    out[..., 0], out[..., 2] = c * p[..., 0] - s * p[..., 2], s * p[..., 0] + c * p[..., 2]
    return out


def way_of(ring: np.ndarray) -> float:
    """The turn that brings most of a house's outline on to the grid."""
    d = np.roll(ring, -1, axis=0) - ring
    size, at = np.linalg.norm(d, axis=1), np.arctan2(d[:, 1], d[:, 0]) * 4
    return -float(np.arctan2((np.sin(at) * size).sum(), (np.cos(at) * size).sum())) / 4


def blocks(need: np.ndarray, may: np.ndarray) -> list[tuple[int, int, int, int]]:
    """Few rectangles, [i0, i1) by [j0, j1), that cover ``need`` and stay in ``may``. They may lie over one another: one colour, one height."""
    left, out = need.copy(), []
    while left.any():
        # (From the middle of the longest stretch that is still bare.)
        i, f, t = max(runs(left), key=lambda r: r[2] - r[1])
        i0, i1, j0, j1 = i, i + 1, (f + t) // 2, (f + t) // 2 + 1
        while True:
            old = i0, i1, j0, j1
            if j0 and may[i0:i1, j0 - 1].all():
                j0 -= 1
            if j1 < may.shape[1] and may[i0:i1, j1].all():
                j1 += 1
            if i0 and may[i0 - 1, j0:j1].all():
                i0 -= 1
            if i1 < may.shape[0] and may[i1, j0:j1].all():
                i1 += 1
            if old == (i0, i1, j0, j1):
                break
        left[i0:i1, j0:j1] = False
        out.append((i0, i1, j0, j1))
    return out


def runs(a: np.ndarray) -> list[tuple[int, int, int]]:
    """The straight runs of True in the rows of ``a``: (row, from, to)."""
    out = []
    for i, row in enumerate(a):
        at = np.nonzero(np.diff(np.concatenate([[0], row.astype(int), [0]])))[0]
        out += [(i, int(f), int(t)) for f, t in zip(at[::2], at[1::2], strict=True)]
    return out


def rooms_of(tris: np.ndarray, up: np.ndarray, floor: float, lid: float, ring: np.ndarray):
    """The rooms of a storey on the grid: (their marks, the walls, what has both its floor and its ceiling, the head of each tall opening, the grid's corner)."""
    low = ring.min(0) - 0.3
    n = tuple(np.ceil((ring.max(0) + 0.3 - low) / CELL).astype(int))
    box = np.array([low[0], 0, low[1]]), np.array([low[0] + n[0] * CELL, 0, low[1] + n[1] * CELL])
    y = tris[:, :, 1]

    def mark(p, top=None):
        i, j = (np.clip(np.floor((p[:, a] - low[k]) / CELL).astype(int), 0, n[k] - 1) for k, a in ((0, 0), (1, 2)))
        if top is None:
            out = np.zeros(n, bool)
            out[i, j] = True
        else:
            out = np.full(n, np.inf)
            np.minimum.at(out, (i, j), top)
        return out

    gx, gz = np.meshgrid(low[0] + (np.arange(n[0]) + 0.5) * CELL, low[1] + (np.arange(n[1]) + 0.5) * CELL, indexing="ij")
    within = check_rooms.inside(ring, gx, gz)
    both = within
    for at, near in ((lid, 0.06), (floor, 0.12)):
        both = both & check_rooms.grown(mark(check_rooms.clipped(tris[(up > 0.9) & (abs(y - at) < near).all(1)], *box)), 1)
    p = check_rooms.clipped(tris[(up < 0.3) & (y.max(1) > floor + 2.0) & (y.min(1) < lid - 0.05)], *box)
    p = p[(p[:, 1] > floor + 2.0) & (p[:, 1] < lid - 0.05)]
    wall = mark(p[(p[:, 1] > floor + WALLS_M[0]) & (p[:, 1] < floor + WALLS_M[1])])
    over = p[p[:, 1] > floor + WALLS_M[1]]
    head = np.where(wall, np.inf, mark(over, over[:, 1]))
    return both, wall, head, low


def hang(tris: np.ndarray, paint: np.ndarray, glass: np.ndarray, floor: float, lid: float, ring: np.ndarray, lights: list, shut: np.ndarray | None = None, pocket: bool = False):
    """One storey's hung ceilings: (triangles, colours, [{was, now, why, m2}]). All in the house's own turn; ``shut``: places whose room is left alone."""
    size = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    up = abs(size[:, 1]) / np.maximum(np.linalg.norm(size, axis=1), 1e-12)
    both, wall, head, low = rooms_of(tris, up, floor, lid, ring)
    free = check_rooms.opened(both & ~wall, 2)
    lids = tris[(up > 0.9) & (abs(tris[:, :, 1] - lid) < 0.06).all(1)]
    tint = paint[(up > 0.9) & (abs(tris[:, :, 1] - lid) < 0.06).all(1)]
    faces, colours, rows, done = [], [], [], np.zeros_like(free)

    def cell(p):
        return tuple(np.clip(np.floor((np.asarray(p)[:, [0, 2]] - low) / CELL).astype(int), 0, np.array(free.shape) - 1).T)

    pane = check_rooms.clipped(glass, np.array([low[0], 0, low[1]]), np.array([low[0] + free.shape[0] * CELL, 0, low[1] + free.shape[1] * CELL])) if len(glass) else np.zeros((0, 3))
    pane = pane[(pane[:, 1] > floor + 0.5)]
    for cells in sorted(check_rooms.parts(free), key=len, reverse=True):
        if len(cells) * CELL * CELL < ROOM_M2:
            continue
        room = np.zeros_like(free)
        room[tuple(np.array(cells).T)] = True
        near = check_rooms.grown(room, 8)
        row = {"was": round(lid - floor, 2), "m2": round(len(cells) * CELL * CELL, 1)}
        rows.append(row)
        if shut is not None and len(shut) and near[cell(shut)].any():
            row.update(now=row["was"], why="a garage")
            continue
        # (A pane that begins under this ceiling: one of the next storey does not.)
        mine = pane[near[cell(pane)]] if len(pane) else pane
        tops = [float(min(mine[:, 1].max(), lid))] if len(mine := mine[mine[:, 1] < lid]) else []
        tall = head[check_rooms.grown(room, 1)]
        tops += [float(tall[np.isfinite(tall)].max())] if np.isfinite(tall).sum() > 5 else []
        to, why = hung(floor, lid, tops)
        if to is None and pocket and why != "low enough":
            # (Held back from the windows that are too high for it, as it is in a real house: the old ceiling stays over them.)
            high = mine[mine[:, 1] > floor + HANG_M - OVER_HEAD_M]
            # (All along the wall they are in: the old ceiling's edge is one straight line.)
            gx, gz = np.meshgrid(low[0] + (np.arange(free.shape[0]) + 0.5) * CELL, low[1] + (np.arange(free.shape[1]) + 0.5) * CELL, indexing="ij")
            keep = np.zeros_like(free)
            for a, b in zip(ring, np.roll(ring, -1, axis=0), strict=True):
                side = np.array([a, b])
                if np.linalg.norm(b - a) > 0.5 and (check_rooms.from_edge(side, high[:, 0], high[:, 2]) < 0.45).any():
                    keep |= check_rooms.from_edge(side, gx, gz) < POCKET_M
            to, why = hung(floor, lid, [float(v) for v in tall[np.isfinite(tall)][-1:]] if np.isfinite(tall).sum() > 5 else [])
            room = check_rooms.opened(room & ~keep, 6)
            if to is None or room.sum() * CELL * CELL < 4:
                to, why = None, "window as high as the ceiling"
            else:
                why = "hung, held back from a high window"
        row.update(now=round((to or lid) - floor, 2), why=why)
        if to is None:
            continue
        sheet = room | (check_rooms.grown(room, INTO_WALL) & ~free & ~done & (wall | ~both) & check_rooms.grown(wall, INTO_WALL))
        done |= sheet
        middle = np.argwhere(room)[room.sum() // 2] * CELL + low
        colour = paint_at(lids, tint, middle)

        def add(quad, colour=colour):
            faces.extend([[quad[0], quad[1], quad[2]], [quad[0], quad[2], quad[3]]])
            colours.extend([colour, colour])

        for i0, i1, j0, j1 in blocks(room, sheet):
            x0, x1, z0, z1 = low[0] + i0 * CELL, low[0] + i1 * CELL, low[1] + j0 * CELL, low[1] + j1 * CELL
            add([[x0, to, z0], [x1, to, z0], [x1, to, z1], [x0, to, z1]])
        # Where it ends in the open, at the stair's well: up to the old ceiling.
        pad = np.pad(sheet, 1)
        for axis in (0, 1):
            for step in (1, -1):
                open_to = pad & ~np.roll(pad, -step, axis) & np.pad(room, 1) & ~np.roll(np.pad(wall, 1), -step, axis)
                for line, f, t in runs(open_to if axis == 0 else open_to.T):
                    if t - f < 2:
                        continue
                    c, e0, e1 = low[axis] + (line - 1 + (step > 0)) * CELL, low[1 - axis] + (f - 1) * CELL, low[1 - axis] + (t - 1) * CELL
                    a, b = ([c, e0], [c, e1]) if axis == 0 else ([e0, c], [e1, c])
                    add([[a[0], to, a[1]], [b[0], to, b[1]], [b[0], lid, b[1]], [a[0], lid, a[1]]])
        for q in lights:
            if room[cell([q])][0]:
                lamp = fitting(q[0], to - 0.002, q[2])
                faces.extend(lamp.tolist())
                colours.extend([FITTING["colour"]] * len(lamp))
    return np.array(faces, float).reshape(-1, 3, 3), np.array(colours, float).reshape(-1, 3), rows


def paint_at(tris: np.ndarray, paint: np.ndarray, p) -> list[float]:
    """The colour of the ceiling over a place."""
    a, b, c = tris[:, 0][:, [0, 2]], tris[:, 1][:, [0, 2]], tris[:, 2][:, [0, 2]]
    side = lambda q, r: (r[:, 0] - q[:, 0]) * (p[1] - q[:, 1]) - (r[:, 1] - q[:, 1]) * (p[0] - q[:, 0])   # noqa: E731
    s = np.stack([side(a, b), side(b, c), side(c, a)])
    k = np.nonzero((s >= -1e-6).all(0) | (s <= 1e-6).all(0))[0]
    return list(map(float, paint[k[0]] if len(k) else np.median(paint, axis=0)))


def fitting(x: float, y: float, z: float) -> np.ndarray:
    """A round lamp against the ceiling at height y: its rim and its face."""
    r, n = FITTING["radius"], FITTING["sides"]
    ring = [(x + r * math.cos(2 * math.pi * i / n), z + r * math.sin(2 * math.pi * i / n)) for i in range(n)]
    low, out = y - FITTING["high"], []
    for i in range(n):
        a, b = ring[i], ring[(i + 1) % n]
        out += [[[a[0], y, a[1]], [b[0], low, b[1]], [a[0], low, a[1]]], [[a[0], y, a[1]], [b[0], y, b[1]], [b[0], low, b[1]]]]
        if 0 < i < n - 1:
            out.append([[ring[0][0], low, ring[0][1]], [a[0], low, a[1]], [b[0], low, b[1]]])
    return np.array(out)


def coloured(path) -> tuple[np.ndarray, np.ndarray]:
    """The rooms' structure with each face's own colour."""
    data = np.memmap(path, dtype=np.uint8, mode="r")
    size = struct.unpack("<I", bytes(data[12:16]))[0]
    doc, base, faces, paints = json.loads(bytes(data[20 : 20 + size])), 20 + size + 8, [], []

    def read(i):
        a = doc["accessors"][i]
        v, kind, wide = doc["bufferViews"][a["bufferView"]], np.dtype(check_rooms.KINDS[a["componentType"]]), {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        at = base + v.get("byteOffset", 0) + a.get("byteOffset", 0)
        got = np.frombuffer(bytes(data[at : at + kind.itemsize * wide * a["count"]]), kind).reshape(-1, wide)
        return got / np.iinfo(kind).max if a.get("normalized") else got

    for node in doc["nodes"]:
        if node.get("mesh") is None or (node.get("extras") or {}).get("surface") != "room_structure":
            continue
        for p in doc["meshes"][node["mesh"]]["primitives"]:
            at = read(p["indices"]).ravel().astype(int)
            faces.append(read(p["attributes"]["POSITION"]).astype(float)[at].reshape(-1, 3, 3))
            tint = np.array((doc["materials"][p["material"]].get("pbrMetallicRoughness") or {}).get("baseColorFactor", [1, 1, 1, 1])[:3], float)
            own = read(p["attributes"]["COLOR_0"])[:, :3].astype(float)[at].reshape(-1, 3, 3).mean(1) if "COLOR_0" in p["attributes"] else np.ones((len(at) // 3, 3))
            paints.append(own * tint)
    return np.concatenate(faces), np.concatenate(paints)


def glb(models: dict[str, list]) -> bytes:
    """One model a block, one material for all, coloured by corner."""
    views, accessors, blob, nodes, meshes = [], [], bytearray(), [], []

    def add(data: np.ndarray, kind: str, target: int = 34962, **more) -> int:
        raw = data.tobytes()
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(raw), "target": target})
        blob.extend(raw + b"\0" * (-len(raw) % 4))
        accessors.append({"bufferView": len(views) - 1, "componentType": 5125 if data.dtype == np.uint32 else 5126, "count": len(data), "type": kind, **more})
        return len(accessors) - 1

    for key, parts in sorted(models.items()):
        tris, paint = np.concatenate([p[0] for p in parts]), np.concatenate([p[1] for p in parts])
        n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
        corner = np.concatenate([tris.reshape(-1, 3), np.repeat(n, 3, 0), np.repeat(paint, 3, 0)], 1).astype(np.float32)
        own, index = np.unique(np.round(corner, 4), axis=0, return_inverse=True)
        place = own[:, :3].astype(np.float32)
        meshes.append({"name": SURFACE, "primitives": [{"mode": 4, "material": 0, "indices": add(index.astype(np.uint32).reshape(-1), "SCALAR", 34963), "attributes": {
            "POSITION": add(place, "VEC3", min=[float(v) for v in place.min(0)], max=[float(v) for v in place.max(0)]), "NORMAL": add(own[:, 3:6].astype(np.float32), "VEC3"), "COLOR_0": add(own[:, 6:9].astype(np.float32), "VEC3")}}]})
        nodes.append({"name": SURFACE, "mesh": len(meshes) - 1, "extras": {"surface": SURFACE, "material_key": f"{SURFACE}|ffffff|o|inside|r0.9|m0.0|cell:{key}"}})
    doc = json.dumps({"asset": {"version": "2.0", "generator": "kerbside"}, "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": meshes,
                      "materials": [{"name": SURFACE, "doubleSided": True, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.9}}],
                      "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob)}]}).encode()
    doc += b" " * (-len(doc) % 4)
    return struct.pack("<4sIIII", b"glTF", 2, 28 + len(doc) + len(blob), len(doc), 0x4E4F534A) + doc + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob)


def surfaces_of(path) -> set[str]:
    data = np.memmap(path, dtype=np.uint8, mode="r")
    doc = json.loads(bytes(data[20 : 20 + struct.unpack("<I", bytes(data[12:16]))[0]]))
    return {(n.get("extras") or {}).get("surface") or "" for n in doc["nodes"] if n.get("mesh") is not None}


def square(rooms, tile, doors: dict, rings: dict, city: dict, pocket: bool = False) -> tuple[dict[str, list], dict[str, dict]]:
    tris, paint = coloured(rooms)
    panes = np.concatenate([check_rooms.triangles(tile, s) for s in ("window", "window_frame")])
    cars = np.concatenate([np.zeros((0, 3)), *(check_rooms.triangles(tile, s).mean(1) for s in surfaces_of(tile) if "garage" in s)])
    c, g = tris.mean(1), panes.mean(1)
    low, high, models, told = c.min(0), c.max(0), defaultdict(list), {}
    own = defaultdict(list)
    for d in doors["doors"]:
        own[str(d["building"])].append(d)
    for name, ring in rings.items():
        a, b = ring.min(0), ring.max(0)
        if b[0] < low[0] or a[0] > high[0] or b[1] < low[2] or a[1] > high[2]:
            continue
        k = np.nonzero((c[:, 0] >= a[0]) & (c[:, 0] <= b[0]) & (c[:, 2] >= a[1]) & (c[:, 2] <= b[1]))[0]
        k = k[check_rooms.inside(ring, c[k, 0], c[k, 2])]
        if len(k) < 40:
            continue
        h = check_rooms.house(tris[k], ring, edges_too=False)
        if not any(v and v > check_rooms.TALL_M for v in h["clear"]):
            continue
        if not is_home(city.get(name)):
            told[name] = {"storeys": ["not a home"] * sum(bool(v and v > check_rooms.TALL_M) for v in h["clear"])}
            continue
        w = np.nonzero((g[:, 0] >= a[0] - 1.5) & (g[:, 0] <= b[0] + 1.5) & (g[:, 2] >= a[1] - 1.5) & (g[:, 2] <= b[1] + 1.5))[0]
        turn = way_of(ring)
        own_ring = turned(np.stack([ring[:, 0], np.zeros(len(ring)), ring[:, 1]], 1), turn)[:, [0, 2]]
        mine, glass, lights = turned(tris[k], turn), turned(panes[w], turn), turned(np.array((doors["rooms"].get(name) or {}).get("lights") or np.zeros((0, 3)), float).reshape(-1, 3), turn)
        rows = []
        for level, (f, clear) in enumerate(zip(h["floors"], h["clear"], strict=True)):
            if not clear or clear <= check_rooms.TALL_M:
                continue
            if level == 0 and any(d["kind"] == "shop" for d in own[name]):
                rows.append({"storey": level, "was": clear, "now": clear, "why": "a shop"})
                continue
            lid = exact(tris[k], f + clear)
            garage = turned(cars[(abs(cars - [*ring.mean(0)[:1], f + 1, *ring.mean(0)[1:]]) < [40, 2.5, 40]).all(1)], turn) if len(cars) else cars
            part, colour, got = hang(mine, paint[k], glass, f, lid, own_ring, [q for q in lights if f + 1.5 < q[1] < lid + 0.1], garage, pocket)
            rows += [{"storey": level, **r} for r in got]
            if not len(part):
                continue
            part = turned(part, -turn)
            up = np.cross(part[:, 1] - part[:, 0], part[:, 2] - part[:, 0])[:, 1] > 0
            part[up] = part[up][:, ::-1]     # (every level face looks down)
            mid = part.mean(1)
            for cell in {(math.floor(x / ROOMS_CELL_M), math.floor(z / ROOMS_CELL_M)) for x, z in mid[:, [0, 2]]}:
                inn = (np.floor(mid[:, 0] / ROOMS_CELL_M) == cell[0]) & (np.floor(mid[:, 2] / ROOMS_CELL_M) == cell[1])
                models[f"{cell[0]}_{cell[1]}"].append((part[inn], colour[inn]))
        told[name] = {"storeys": [r["why"] for r in rows], "rows": rows}
    return models, told


def exact(tris: np.ndarray, near: float) -> float:
    """The ceiling's own height."""
    y = tris[:, :, 1]
    k = (y.max(1) - y.min(1) < 1e-3) & (abs(y[:, 0] - near) < 0.06)
    size = np.linalg.norm(np.cross(tris[k, 1] - tris[k, 0], tris[k, 2] - tris[k, 0]), axis=1)
    share = defaultdict(float)
    for v, a in zip(np.round(y[k, 0], 2), size, strict=True):
        share[float(v)] += a
    broad = [v for v, a in share.items() if a > 0.2 * max(share.values())]
    return min(broad) if broad else near


def main(argv: list[str]) -> None:
    flag = lambda name, other=None: argv[argv.index(name) + 1] if name in argv else other   # noqa: E731
    rooms, out, name = Path(flag("--rooms")), Path(flag("--out")), flag("--name", "ceilings1")
    ix, iz = (int(v) for v in rooms.stem.removeprefix("tile_").split("_"))
    only, rings = set((flag("--only") or "").split(",")) - {""}, check_rooms.outlines()
    rings = {k: v for k, v in rings.items() if k in only} if only else rings
    models, told = square(rooms, flag("--tile"), json.loads(Path(flag("--doors")).read_text()), rings, ways(), "--pockets" in argv)
    why = Counter(w for h in told.values() for w in h["storeys"])
    if models:
        body, file = glb(models), f"rooms/tile_{ix}_{iz}.glb"
        (out / "rooms").mkdir(parents=True, exist_ok=True)
        (out / file).write_bytes(body)
        (out / f"ceilings_{ix}_{iz}.json").write_text(json.dumps(told))
        n = sum(len(p[0]) for parts in models.values() for p in parts)
        part = {"file": file, "bytes": len(body), "sha256": hashlib.sha256(body).hexdigest()}
        whole = json.loads(Path(flag("--manifest")).read_text())
        tile = {**part, "ix": ix, "iz": iz, "x0": ix * 250, "z0": iz * 250, "x1": ix * 250 + 250, "z1": iz * 250 + 250, "triangles": n, "models": len(models), "surfaces": {SURFACE: n},
                "rooms": {**part, "triangles": n}, "rooms_only": True, "extras": None, "grass": None, "lines": None, "doors": None, "edges": False, "spawn_gltf_m": None,
                "patch": name, "patch_surfaces": f"^{SURFACE}", "homes": sum(any(w.startswith("hung") for w in h["storeys"]) for h in told.values())}
        file = out / "manifest.json"
        others = [t for t in json.loads(file.read_text())["tiles"] if (t["ix"], t["iz"]) != (ix, iz)] if file.exists() else []
        tiles = [*others, tile]
        total = sum(t["triangles"] for t in tiles)
        head = {k: whole[k] for k in ("schema_version", "geometry_contract", "region", "tile_m", "frame", "renderer_sha256", "units") if k in whole}
        file.write_text(json.dumps({**head, "degenerate_dropped": 0, "duplicate_faces_dropped": 0, "ground_layers": {**whole["ground_layers"], "surfaces": {}}, "skins": {},
                                    "surfaces": {SURFACE: total, f"inside:{SURFACE}": total}, "tiles": tiles}, indent=1))
        print(f"{ix}:{iz}", json.dumps({"homes": tile["homes"], "models": len(models), "triangles": n, "kb": len(body) // 1024, "storeys": why}))
    else:
        print(f"{ix}:{iz} none", json.dumps(why))


if __name__ == "__main__":
    main(sys.argv[1:])

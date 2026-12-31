"""How the rooms of an export stand: storeys too tall to be rooms, and edges at a stair one can step off.

    python tools/unreal/check_rooms.py <rooms/tile_x_z.glb>... [--homes <folder of osm-*.json.gz>] [--with <patch>/rooms] [--json out.json] [--list]

Read from what is exported (the rooms' ``room_structure``: floors, walls, stairs, railings), house by house:

- ``pitch``: from each storey's floor to the next one's, and ``clear``: from its floor to its ceiling. A room over TALL_M is too tall.
- ``through``: walls that go on past the ceiling of their storey (a lining that is one sheet for the whole house).
- ``drops``: the edge of a floor over a fall of DROP_M or more with neither wall nor railing on it, in metres of edge, by storey.

No Unreal and no page: a floor is a broad level face, a fall is what lies under the next few centimetres.
"""

from __future__ import annotations

import gzip
import json
import math
import struct
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
ORIGIN = (-122.41975, 37.79775, 87962.735, 111320.0)
#: A room this high from floor to ceiling is not a room of a house (docs/138: storeys of 2.7 to 3.0 m; the oldest here have 3.3).
TALL_M = 3.4
#: A fall one is hurt by, and how much of an edge has to be open before it counts (a body is 0.48 m across).
DROP_M, OPEN_M = 0.6, 0.35
CELL, COARSE = 0.05, 0.2
FLOOR_LEAST_M2, STOREY_LEAST_M = 3.0, 1.9
#: What stops one at an edge stands somewhere between these over the floor.
RAIL_M = (0.35, 1.05)
#: The way on to a flight is at least this wide.
WAY_M = 0.8
KINDS = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}


def triangles(path, surface: str = "room_structure") -> np.ndarray:
    """The triangles of one surface, metres, y up: (n, 3, 3)."""
    data = np.memmap(path, dtype=np.uint8, mode="r")
    size = struct.unpack("<I", bytes(data[12:16]))[0]
    doc, base, out = json.loads(bytes(data[20 : 20 + size])), 20 + size + 8, []

    def read(i, width):
        a = doc["accessors"][i]
        v, kind = doc["bufferViews"][a["bufferView"]], np.dtype(KINDS[a["componentType"]])
        at = base + v.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(bytes(data[at : at + kind.itemsize * width * a["count"]]), kind).reshape(-1, width)

    for node in doc["nodes"]:
        if node.get("mesh") is None or ((node.get("extras") or {}).get("surface") or node.get("name")) != surface:
            continue
        for p in doc["meshes"][node["mesh"]]["primitives"]:
            place = read(p["attributes"]["POSITION"], 3).astype(float)
            out.append(place[read(p["indices"], 1).ravel().astype(int)].reshape(-1, 3, 3))
    return np.concatenate(out) if out else np.zeros((0, 3, 3))


def inside(ring: np.ndarray, x, z) -> np.ndarray:
    hit, a = np.zeros(np.shape(x), bool), ring[-1]
    for b in ring:
        if a[1] != b[1]:
            hit ^= ((b[1] > z) != (a[1] > z)) & (x < (a[0] - b[0]) * (z - b[1]) / (a[1] - b[1]) + b[0])
        a = b
    return hit


def from_edge(ring: np.ndarray, x, z) -> np.ndarray:
    """How far from the outline."""
    best, a = np.full(np.shape(x), np.inf), ring[-1]
    for b in ring:
        d = b - a
        t = np.clip(((x - a[0]) * d[0] + (z - a[1]) * d[1]) / max(float(d @ d), 1e-9), 0, 1)
        best = np.minimum(best, np.hypot(x - a[0] - d[0] * t, z - a[1] - d[1] * t))
        a = b
    return best


def outlines() -> dict[str, np.ndarray]:
    ways = json.loads((ROOT / "docs/sf-corridor-3d.json").read_text())["ways"]
    lon, lat, east, north = ORIGIN
    return {str(w["osm_id"]): np.array([((p[0] - lon) * east, -(p[1] - lat) * north) for p in w["points"]])
            for w in ways if w.get("kind") == "building" and len(w.get("points") or []) > 2}


def levels(y: np.ndarray, area: np.ndarray, least: float = FLOOR_LEAST_M2, upper: bool = False, share_of: float = 0.0) -> list[float]:
    """The heights of broad level faces, a storey apart, lowest first."""
    if not len(y):
        return []
    low = y.min()
    share = np.bincount(np.round((y - low) / 0.05).astype(int), area)
    wide = share + np.append(share[1:], 0)
    got: list[int] = []
    for k in np.argsort(-wide):
        if wide[k] < max(least, share_of * wide.max()):
            break
        if all(abs(k - q) * 0.05 > STOREY_LEAST_M for q in got):
            got.append(int(k))
    # (A floor is the top of its slabs: the ceiling under it has an upper face too, a hand lower.)
    top = [max(q for q in range(k, min(k + 6, len(wide))) if q == k or wide[q] >= max(least, wide[k] * 0.3)) for k in got] if upper else got
    return sorted(low + k * 0.05 for k in top)


def lowest(y: np.ndarray, area: np.ndarray, least: float) -> float | None:
    if not len(y):
        return None
    share = np.bincount(np.round((y - y.min()) / 0.05).astype(int), area)
    broad = np.nonzero(share + np.append(share[1:], 0) >= max(least, FLOOR_LEAST_M2))[0]
    return float(y.min() + broad[0] * 0.05) if len(broad) else None


def house(tris: np.ndarray, ring: np.ndarray, edges_too: bool = True) -> dict:
    """One house's storeys and edges. ``tris``: what holds one up or stops one."""
    u, v = tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0]
    normal = np.cross(u, v)
    area = np.linalg.norm(normal, axis=1) / 2
    keep = area > 1e-7
    # (Which way a face looks is not to be trusted: a planned house is drawn mirrored, and its floors' faces look down.)
    tris, area, up = tris[keep], area[keep], abs(normal[keep, 1]) / (2 * area[keep])
    y = tris[:, :, 1]
    flat, wall = up > 0.98, up < 0.05
    tall = y.max(1) - y.min(1)
    # The ground floor and those above it. (The top ceiling's own upper face is no floor.)
    floors = levels(y[flat].mean(1), area[flat], upper=True, share_of=0.12)     # (not a stair's half landing)
    if len(floors) > 1 and not ((y[wall].min(1) > floors[-1] - 0.3) & (tall[wall] > 1.5)).any():
        floors = floors[:-1]
    clear = []
    for k, f in enumerate(floors):
        most = floors[k + 1] if k + 1 < len(floors) else np.inf
        # (The ceiling: the lowest broad level face over one's head. It may be a hand under the next floor.)
        k = flat & (y.mean(1) > f + 1.9) & (y.mean(1) < most + 0.02)
        lid = lowest(y[k].mean(1), area[k], 0.12 * area[flat & (abs(y.mean(1) - f) < 0.05)].sum())
        clear.append(round(float(lid - f), 2) if lid is not None else None)
    pitch = [round(float(b - a), 2) for a, b in zip(floors, floors[1:], strict=False)]
    through, ways = 0.0, []
    for lo, hi, a in zip(y[wall].min(1), y[wall].max(1), area[wall], strict=True):
        if any(lo < f - 1.5 and hi > f + 1.5 for f in floors[1:]):
            through += a
    return {"floors": [round(float(f), 2) for f in floors], "pitch": pitch, "clear": clear, "through_m2": round(through, 1),
            "drops": drops(tris, up, floors, ring, ways) if edges_too else [], "ways": ways}


def sampled(tris: np.ndarray, step: float) -> np.ndarray:
    """Points over the triangles, no further apart than ``step``."""
    out = []
    longest = np.max(np.linalg.norm(tris - np.roll(tris, 1, axis=1), axis=2), axis=1)
    n = np.maximum(1, np.ceil(longest / step)).astype(int)
    for k in np.unique(n):
        t = tris[n == k]
        i, j = np.meshgrid(np.arange(k + 1), np.arange(k + 1), indexing="ij")
        ok = i + j <= k
        a, b = (i[ok] / k)[None, :, None], (j[ok] / k)[None, :, None]
        for part in np.array_split(t, max(1, len(t) * ok.sum() // 2_000_000)):
            out.append((part[:, None, 0] * (1 - a - b) + part[:, None, 1] * a + part[:, None, 2] * b).reshape(-1, 3))
    return np.concatenate(out) if out else np.zeros((0, 3))


def drops(tris: np.ndarray, up: np.ndarray, floors: list[float], ring: np.ndarray, ways: list | None = None) -> list[dict]:
    """Every stretch of a floor's edge with a fall beyond it and nothing to stop one."""
    if len(floors) < 2:
        return []
    found = []
    for level, f in enumerate(floors[1:], 1):
        # Holes in the floor, coarsely; only round them is it looked at closely.
        y = tris[:, :, 1]
        low = tris[:, :, [0, 2]].reshape(-1, 2).min(0)
        n = tuple((np.ceil((tris[:, :, [0, 2]].reshape(-1, 2).max(0) - low) / COARSE) + 2).astype(int))
        there = np.zeros(n, bool)
        p = sampled(tris[(up > 0.9) & (y.max(1) < f + 0.1) & (y.min(1) > f - DROP_M)], COARSE * 0.7)
        there[((p[:, 0] - low[0]) / COARSE).astype(int), ((p[:, 2] - low[1]) / COARSE).astype(int)] = True
        gx, gz = np.meshgrid(low[0] + (np.arange(n[0]) + 0.5) * COARSE, low[1] + (np.arange(n[1]) + 0.5) * COARSE, indexing="ij")
        hole = ~there & inside(ring, gx, gz) & (from_edge(ring, gx, gz) > 0.4)
        for cells in parts(grown(opened(hole, 1), 1)):
            c = np.array(cells)
            box = low + c.min(0) * COARSE - 0.7, low + (c.max(0) + 1) * COARSE + 0.7
            near = (tris[:, :, 0].max(1) > box[0][0]) & (tris[:, :, 0].min(1) < box[1][0]) & (tris[:, :, 2].max(1) > box[0][1]) & (tris[:, :, 2].min(1) < box[1][1])
            found += edges(tris[near], up[near], f, level, ring, box, ways)
    return found


def edges(tris: np.ndarray, up: np.ndarray, f: float, level: int, ring: np.ndarray, box, ways: list | None = None) -> list[dict]:
    """The open edges about one hole."""
    low, high = np.array([box[0][0], 0, box[0][1]]), np.array([box[1][0], 0, box[1][1]])
    nx, nz = (np.ceil((high - low)[[0, 2]] / CELL) + 1).astype(int)

    def mark(p):
        i, j = np.floor((p[:, 0] - low[0]) / CELL).astype(int), np.floor((p[:, 2] - low[2]) / CELL).astype(int)
        ok = (i >= 0) & (j >= 0) & (i < nx) & (j < nz)
        out = np.zeros((nx, nz), bool)
        out[i[ok], j[ok]] = True
        return out

    gx, gz = np.meshgrid(low[0] + (np.arange(nx) + 0.5) * CELL, low[2] + (np.arange(nz) + 0.5) * CELL, indexing="ij")
    within = inside(ring, gx, gz) & (from_edge(ring, gx, gz) > 0.4)
    y, found = tris[:, :, 1], []
    # What is under one's feet at this storey, and what is at most DROP_M lower: a step down, not a fall.
    p = clipped(tris[(up > 0.9) & (y.max(1) < f + 0.1) & (y.min(1) > f - DROP_M)], low, high)
    p_floor = p[p[:, 1] > f - 0.1]
    safe, stand = mark(p), opened(mark(p_floor))     # (not the top of a post)
    p = clipped(tris[(y.max(1) > f + RAIL_M[0]) & (y.min(1) < f + RAIL_M[1]) & (up < 0.95)], low, high)
    raw = mark(p[(p[:, 1] > f + RAIL_M[0]) & (p[:, 1] < f + RAIL_M[1])])
    stop = grown(raw, 3)     # (a rail or a wall this near the edge stands on it)
    if ways is not None:
        ways += way_on(tris, up, f, level, low, high, mark, raw, stand)
    gap = opened(within & ~safe & ~stop)
    edge = np.zeros_like(gap)
    beside = np.pad(stand, 1)
    for axis, by in ((0, 1), (0, -1), (1, 1), (1, -1)):
        edge |= gap & np.roll(beside, by, axis)[1:-1, 1:-1]     # (padded: what lies at the other end of the box is not beside it)
    floor = mark(p_floor)
    well = max(parts(opened(within & ~floor)), key=len, default=[])
    sides = box_about(np.array(well) * CELL + CELL / 2 + low[[0, 2]]) if well else None
    for cells in parts(grown(edge, 1) & (gap | edge)):
        here = [c for c in cells if edge[c]]
        if not here:
            continue
        i, j = np.array(here).T
        span = CELL * (1 + float(np.hypot(np.ptp(i), np.ptp(j))))
        if span < OPEN_M:
            continue
        # How far down it goes there.
        x, z = low[0] + (i.mean() + 0.5) * CELL, low[2] + (j.mean() + 0.5) * CELL
        q = clipped(tris[(up > 0.9) & (y.max(1) < f - DROP_M)], np.array([x - 0.4, 0, z - 0.4]), np.array([x + 0.4, 0, z + 0.4]))
        fall = round(float(f - q[:, 1].max()), 2) if len(q) else None
        at = np.stack([low[0] + (i + 0.5) * CELL, low[2] + (j + 0.5) * CELL], 1)
        lines = along(sides, at) if sides else []
        if sum(math.dist(*q) for q in lines) < 0.6 * span:
            lines = bent(at, stand, low)
        found.append({"storey": level, "open_m": round(span, 2), "fall_m": fall, "at": [round(float(x), 2), round(float(f), 2), round(float(z), 2)],
                      "lines": lines})
    return found


def way_on(tris, up, f, level, low, high, mark, raw, stand) -> list[dict]:
    """How wide the way on to each flight that ends at this floor is: along its first step down, what nothing stands in."""
    y, out = tris[:, :, 1], []
    p = clipped(tris[(up > 0.9) & (y.max(1) < f - 0.12) & (y.min(1) > f - 0.27)], low, high)
    for cells in parts(opened(mark(p) & ~stand, 1)):     # (not the ceiling under this floor)
        at = np.array(cells) * CELL + CELL / 2
        if len(cells) * CELL * CELL < 0.12:
            continue
        sides = sorted(box_about(at), key=lambda q: -np.linalg.norm(q[1] - q[0]))[:2]
        length = float(np.linalg.norm(sides[0][1] - sides[0][0]))
        if not 0.6 < length < 3:
            continue
        best = None
        for a, b, n in sides:       # (the one that has the floor beyond it)
            t = np.linspace(0, 1, max(2, round(length / 0.02)))
            line = a + (b - a) * t[:, None]
            cell = lambda q: tuple(np.clip(np.floor(q / CELL).astype(int), 0, np.array(raw.shape) - 1).T)   # noqa: E731
            beyond = stand[cell(line + n * 0.2)].mean()
            if beyond < 0.3 or (best and beyond <= best[0]):
                continue
            shut = np.any([raw[cell(line + n * d)] for d in (-0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3)], axis=0)
            run = widest = 0
            for q in shut:
                run = 0 if q else run + 1
                widest = max(widest, run)
            best = beyond, round(widest * length / len(t), 2)
        if best:
            mid = at.mean(0) + low[[0, 2]]
            out.append({"storey": level, "way_m": best[1], "of_m": round(length, 2), "at": [round(float(mid[0]), 2), round(f, 2), round(float(mid[1]), 2)]})
    return out


def box_about(p: np.ndarray):
    """The four sides of the smallest rectangle about these places, each [corner, corner, outward]."""
    best = None
    for turn in np.radians(np.arange(0, 90, 1)):
        u, v = np.array([np.cos(turn), np.sin(turn)]), np.array([-np.sin(turn), np.cos(turn)])
        a, b, c, d = (p @ u).min(), (p @ u).max(), (p @ v).min(), (p @ v).max()
        if best is None or (b - a) * (d - c) < best[0]:
            best = (b - a) * (d - c), [(u * a + v * c, u * b + v * c, -v), (u * a + v * d, u * b + v * d, v), (u * a + v * c, u * a + v * d, -u), (u * b + v * c, u * b + v * d, u)]
    return best[1]


def along(sides, p: np.ndarray, near: float = 0.16) -> list:
    """An open edge as straight lines on the sides of its hole: [[x, z], [x, z]]."""
    d = np.array([abs((p - a) @ n) for a, _, n in sides])
    out = []
    for k, (a, b, n) in enumerate(sides):
        mine = p[(d.argmin(0) == k) & (d[k] < near)]
        if len(mine) * CELL < 0.3:
            continue
        u = (b - a) / np.linalg.norm(b - a)
        t = (mine - a) @ u
        lo, hi = max(0.0, t.min() - 0.12), min(float(np.linalg.norm(b - a)), t.max() + 0.12)
        out.append([[round(float(q), 3) for q in a + u * w + n * 0.06] for w in (lo, hi)])
    return out


def bent(p: np.ndarray, stand: np.ndarray, low) -> list:
    """The same for an edge that is on no side of the hole's rectangle: as few straight lines as follow it, on the floor's side."""
    mid = p.mean(0)
    u = np.linalg.svd(p - mid, full_matrices=False)[2][0]
    p = p[np.argsort((p - mid) @ u)]
    ends, todo = {0, len(p) - 1}, [(0, len(p) - 1)]
    while todo:
        i, j = todo.pop()
        d, L = p[j] - p[i], np.linalg.norm(p[j] - p[i])
        if j - i < 3 or L < 0.3:
            continue
        off = abs((p[i:j + 1, 0] - p[i, 0]) * d[1] - (p[i:j + 1, 1] - p[i, 1]) * d[0]) / L
        if off.max() > 0.12:
            k = i + int(off.argmax())
            ends.add(k)
            todo += [(i, k), (k, j)]
    at, out = p[sorted(ends)], []
    for k, (a, b) in enumerate(zip(at, at[1:], strict=False)):
        L = float(np.linalg.norm(b - a))
        if L < 0.15:
            continue
        w = (b - a) / L
        n = np.array([-w[1], w[0]])

        def floor(n, a=a, b=b):
            c = np.floor((a + (b - a) * np.linspace(0, 1, 9)[:, None] + n * 0.2 - low[[0, 2]]) / CELL).astype(int)
            return stand[tuple(np.clip(c, 0, np.array(stand.shape) - 1).T)].mean()

        n = n if floor(n) >= floor(-n) else -n
        a, b = a - w * 0.12 * (k == 0), b + w * 0.12 * (k == len(at) - 2)
        out.append([[round(float(q), 3) for q in e + n * 0.06] for e in (a, b)])
    return out


def clipped(tris: np.ndarray, low, high) -> np.ndarray:
    """Points over the triangles inside a box on the plan: big ones are asked where the box's own places meet them."""
    small = np.max(np.linalg.norm(tris - np.roll(tris, 1, axis=1), axis=2), axis=1) < 4
    out = [sampled(tris[small], CELL * 0.6)]
    step = CELL * 0.6
    for a, b, c in tris[~small]:
        t = np.array([a, b, c])
        x0, z0 = (low[k] + max(0, math.floor((t[:, k].min() - low[k]) / step)) * step for k in (0, 2))
        gx, gz = np.meshgrid(np.arange(x0, min(high[0], t[:, 0].max() + step), step), np.arange(z0, min(high[2], t[:, 2].max() + step), step), indexing="ij")
        gx, gz = gx.ravel(), gz.ravel()
        d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2])
        if abs(d) > 0.05 * np.linalg.norm(np.cross(b - a, c - a)):
            u = ((b[2] - c[2]) * (gx - c[0]) + (c[0] - b[0]) * (gz - c[2])) / d
            v = ((c[2] - a[2]) * (gx - c[0]) + (a[0] - c[0]) * (gz - c[2])) / d
            ok = (u >= 0) & (v >= 0) & (u + v <= 1)
            out.append(np.stack([gx[ok], u[ok] * a[1] + v[ok] * b[1] + (1 - u[ok] - v[ok]) * c[1], gz[ok]], 1))
        else:
            # An upright one: along it, at the heights that count.
            out.append(sampled(np.array([[a, b, c]]), CELL * 0.6))
    return np.concatenate(out)


def grown(a: np.ndarray, by: int) -> np.ndarray:
    for _ in range(by):
        b = a.copy()
        b[1:] |= a[:-1]
        b[:-1] |= a[1:]
        b[:, 1:] |= a[:, :-1]
        b[:, :-1] |= a[:, 1:]
        a = b
    return a


def opened(a: np.ndarray, by: int = 2) -> np.ndarray:
    """Only where there is room for a foot: slits between a floor and a wall are no fall."""
    return grown(~grown(~a, by), by) & a


def parts(a: np.ndarray):
    left = set(zip(*np.nonzero(a), strict=True))
    while left:
        todo, got = [left.pop()], []
        while todo:
            i, j = todo.pop()
            got.append((i, j))
            for q in [(i + di, j + dj) for di in (-1, 0, 1) for dj in (-1, 0, 1)]:
                if q in left:
                    left.remove(q)
                    todo.append(q)
        yield got


def square(path, rings: dict[str, np.ndarray], planned: set[str], more=None) -> dict[str, dict]:
    """``more``: a model added to the square since (stair_rails.mjs, lowered_ceilings.py)."""
    tris = triangles(path)
    if more and Path(more).exists():
        tris = np.concatenate([tris, triangles(more, "stair_guard"), triangles(more, "lowered_ceiling")])
    c = tris.mean(1)
    low, high, out = c.min(0), c.max(0), {}
    for name, ring in rings.items():
        a, b = ring.min(0), ring.max(0)
        if b[0] < low[0] or a[0] > high[0] or b[1] < low[2] or a[1] > high[2]:
            continue
        near = np.nonzero((c[:, 0] >= a[0]) & (c[:, 0] <= b[0]) & (c[:, 2] >= a[1]) & (c[:, 2] <= b[1]))[0]
        near = near[inside(ring, c[near, 0], c[near, 2])]
        if len(near) < 40:
            continue
        got = house(tris[near], ring)
        if got["floors"]:
            out[name] = {"planned": name in planned, **got}
    return out


def told(found: dict[str, dict]) -> dict:
    rooms = [c for h in found.values() for c in h["clear"] if c]
    tall = {i for i, h in found.items() if any(c and c > TALL_M for c in h["clear"])}
    drop = {i for i, h in found.items() if h["drops"]}
    ways = [w for h in found.values() for w in h.get("ways", [])]
    return {"houses": len(found), "storeys": len(rooms), "tall_storeys": sum(c > TALL_M for c in rooms), "tall_houses": len(tall),
            "median_m": round(float(np.median(rooms)), 2) if rooms else None, "most_m": max(rooms, default=None),
            "drop_houses": len(drop), "drops": sum(len(h["drops"]) for h in found.values()),
            "drop_m": round(sum(d["open_m"] for h in found.values() for d in h["drops"]), 1),
            "ways": len(ways), "narrow_ways": sum(w["way_m"] < WAY_M for w in ways), "least_way_m": min((w["way_m"] for w in ways), default=None)}


def main(argv: list[str]) -> None:
    flag = lambda name: argv[argv.index(name) + 1] if name in argv else None   # noqa: E731
    homes, to, more = flag("--homes"), flag("--json"), flag("--with")
    planned = {p.name[4:].split(".")[0] for p in Path(homes).glob("osm-*.json*")} if homes else set()
    rings, all_of = outlines(), {}
    for path in (a for a in argv if a.endswith(".glb")):
        found = square(path, rings, planned, Path(more) / Path(path).name if more else None)
        name = Path(path).stem.removeprefix("tile_").replace("_", ":")
        all_of[name] = found
        print(name, json.dumps(told(found)), flush=True)
        if "--list" in argv:
            for i, h in found.items():
                if h["drops"] or any(c and c > TALL_M for c in h["clear"]):
                    print("   ", i, "clear", h["clear"], "drops", h["drops"])
    if to:
        Path(to).write_text(json.dumps(all_of))


if __name__ == "__main__":
    main(sys.argv[1:])

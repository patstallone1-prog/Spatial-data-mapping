"""A ceiling hung in the homes' rooms that are too tall, as a small model of its own a square, for squares already in the map.

    python tools/unreal/lowered_ceilings.py --rooms <tile_x_z.glb> --tile <the square's tiles/tile_x_z.glb> --doors <its doors file>
        --manifest <an export's manifest.json> --out <patch folder> [--name ceilings1] [--only building,...] [--scan]

A house recorded with too few storeys has rooms of 4 to 5 m (play test, 31 December 2026). How many storeys it has stays: its
windows stand on them. Room by room a second ceiling comes down to HANG_M over the floor, or to OVER_HEAD_M over that room's
highest window or door head if that is higher. Where a window is as high as the old ceiling it stops COVE_M before that wall, with a
strip up to the old ceiling, as built coves do; a room that would not come down by WORTH_M or is too shallow stays as it is. It hangs between the walls
of the room, whose own upper part goes on over it unseen; where the stairwell is open to the room a strip of wall goes up from it to
the old ceiling, and the well itself stays as tall as it was. A lamp hangs under it where the old ceiling has one. Homes only:
shops, halls and true garages are left tall. Nothing is taken up. The pieces go in as rooms do (setup_world.py ``rooms_only``) and stop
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
#: Before a wall of too high windows it stops this short; the least width worth hanging; a room with a garage door and this many faces
#: of furniture is lived in.
COVE_M, LEAST_HUNG_M, FURNISHED = 0.9, 1.5, 200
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
    d = np.diff(np.pad(a.astype(np.int8), ((0, 0), (1, 1))), axis=1)
    (i, f), (_, t) = np.nonzero(d > 0), np.nonzero(d < 0)
    return list(zip(i.tolist(), f.tolist(), t.tolist(), strict=True))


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
    # (Not right beside a wall: one that stands on the grid's own line is marked now on this side of it, now on that.)
    head = np.where(check_rooms.grown(wall, 1), np.inf, mark(over, over[:, 1]))
    return both, wall, head, low


def cut(poly: np.ndarray, at: np.ndarray, n: np.ndarray):
    """A flat shape cut by a line: (what lies on the side ``n`` points to, the rest)."""
    d = (poly - at) @ n
    ahead, behind = [], []
    for i in range(len(poly)):
        p, q, dp, dq = poly[i], poly[(i + 1) % len(poly)], d[i], d[(i + 1) % len(poly)]
        if dp >= 0:
            ahead.append(p)
        if dp <= 0:
            behind.append(p)
        if dp * dq < 0:
            m = p + (q - p) * dp / (dp - dq)
            ahead.append(m)
            behind.append(m)
    solid = lambda r: np.array(r) if len(r) > 2 and abs(area_of(np.array(r))) > 1e-5 else None   # noqa: E731
    return solid(ahead), solid(behind)


def area_of(poly: np.ndarray) -> float:
    q = np.roll(poly, -1, axis=0)
    return float((poly[:, 0] * q[:, 1] - q[:, 0] * poly[:, 1]).sum()) / 2


def without(polys: list, zone: np.ndarray) -> list:
    """These flat shapes less a convex one."""
    if area_of(zone) < 0:
        zone = zone[::-1]
    out = []
    for poly in polys:
        rest, had = poly, len(out)
        for a, b in zip(zone, np.roll(zone, -1, axis=0), strict=True):
            away, rest = cut(rest, a, np.array([b[1] - a[1], a[0] - b[0]]) / np.linalg.norm(b - a))
            if away is not None:
                out.append(away)
            if rest is None:
                out[had:] = [poly]     # (They do not meet.)
                break
    return out


def in_zone(zone: np.ndarray, x, z, by: float = 0.0) -> np.ndarray:
    """Whether a place is in a convex shape, or within ``by`` of its sides."""
    if area_of(zone) < 0:
        zone = zone[::-1]
    ok = np.ones(np.shape(x), bool)
    for a, b in zip(zone, np.roll(zone, -1, axis=0), strict=True):
        ok &= ((x - a[0]) * (b[1] - a[1]) + (z - a[1]) * (a[0] - b[0])) / np.linalg.norm(b - a) <= by
    return ok


def outside_of(ring: np.ndarray, by: float = 0.0) -> list:
    """The ground just outside each wall, ``by`` within the outline and beyond: nothing of a ceiling may show there."""
    way, out, n = np.sign(area_of(ring)), [], len(ring)
    for i in range(n):
        o, a, b, c = ring[i - 1], ring[i], ring[(i + 1) % n], ring[(i + 2) % n]
        L = np.linalg.norm(b - a)
        if L < 0.02:
            continue
        u = (b - a) / L
        k = np.array([u[1], -u[0]]) * way
        turn = lambda p, q, r: ((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0])) * way   # noqa: E731
        a, b = a - u * (0.3 if turn(o, a, b) > 1e-6 else 0), b + u * (0.3 if turn(a, b, c) > 1e-6 else 0)
        out.append(np.array([a - k * by, b - k * by, b + k * 0.3, a + k * 0.3]))
    return out


def to_the_wall(well: np.ndarray, ring: np.ndarray, near: float = 0.42) -> np.ndarray:
    """A well's rectangle with those sides that lie along an outer wall moved out through it: no slot is left between the two
    for the ceiling to end in (one looked up through it, 263347501)."""
    out, c = well.copy(), well.mean(0)
    for i in range(4):
        k = (i + 1) % 4
        a, b = well[i], well[k]
        n = np.array([b[1] - a[1], a[0] - b[0]]) / max(np.linalg.norm(b - a), 1e-9)
        n = n if n @ (a - c) > 0 else -n
        at = np.array([a + (b - a) * t + n * near for t in (0.15, 0.5, 0.85)])
        if not check_rooms.inside(ring, at[:, 0], at[:, 1]).any():
            out[[i, k]] += n * (near + 0.05)
    return out


def cove(a: np.ndarray, b: np.ndarray, ring: np.ndarray) -> np.ndarray:
    """What a ceiling leaves free along a wall of too high windows: COVE_M deep, and as far past its ends."""
    u = (b - a) / np.linalg.norm(b - a)
    n = np.array([-u[1], u[0]])
    m = (a + b) / 2 + n * 0.1
    n = n if check_rooms.inside(ring, m[0], m[1]) else -n
    return np.array([a - u * COVE_M - n * 0.5, b + u * COVE_M - n * 0.5, b + u * COVE_M + n * COVE_M, a - u * COVE_M + n * COVE_M])


def hang(tris: np.ndarray, paint: np.ndarray, glass: np.ndarray, floor: float, lid: float, ring: np.ndarray, lights: list, garage=None, things=None, scan: bool = False):
    """One storey's hung ceilings: (triangles, colours, [{was, now, why, m2}]). All in the house's own turn. ``garage``: places on
    garage doors; ``things``: the middles of the furniture's faces (a room with a garage door and no furniture is a garage)."""
    size = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    up = abs(size[:, 1]) / np.maximum(np.linalg.norm(size, axis=1), 1e-12)
    both, wall, head, low = rooms_of(tris, up, floor, lid, ring)
    free = check_rooms.opened(both & ~wall, 2)
    gx, gz = np.meshgrid(low[0] + (np.arange(free.shape[0]) + 0.5) * CELL, low[1] + (np.arange(free.shape[1]) + 0.5) * CELL, indexing="ij")
    hole = check_rooms.opened(check_rooms.inside(ring, gx, gz) & (check_rooms.from_edge(ring, gx, gz) > 0.3) & ~both & ~wall, 4)
    hole |= check_rooms.grown(hole, 7) & check_rooms.inside(ring, gx, gz) & ~both & ~wall     # (a well at an outer wall goes up to it)
    outer = check_rooms.inside(ring, gx, gz) & (check_rooms.from_edge(ring, gx, gz) < 0.36) & ~hole
    lids = tris[(up > 0.9) & (abs(tris[:, :, 1] - lid) < 0.06).all(1)]
    tint = paint[(up > 0.9) & (abs(tris[:, :, 1] - lid) < 0.06).all(1)]
    # The stair's wells: as the rectangles they are, where they are.
    wells, odd, stair = [], np.zeros_like(free), np.zeros_like(free)
    y = tris[:, :, 1]
    steps = check_rooms.clipped(tris[(up > 0.9) & (np.ptp(y, 1) < 0.02) & (y[:, 0] > floor - 2.6) & (y[:, 0] < lid - 0.2) & (abs(y[:, 0] - floor) > 0.12) & (abs(y[:, 0] - floor + 0.15) > 0.05)],
                                np.array([low[0], 0, low[1]]), np.array([low[0] + free.shape[0] * CELL, 0, low[1] + free.shape[1] * CELL]))
    trodden = np.zeros_like(free)
    if len(steps):
        trodden[tuple(np.clip(np.floor((steps[:, [0, 2]] - low) / CELL).astype(int), 0, np.array(free.shape) - 1).T)] = True
    for cells in check_rooms.parts(hole):
        at = np.array(cells)
        # (One stands in it only where it has steps: the rest is what lies between the rooms' lining and the house's outline.)
        stair[tuple(at.T)] = trodden[tuple(at.T)].mean() > 0.3
        sides = check_rooms.box_about(at * CELL + CELL / 2 + low)
        box = np.array([sides[0][0], sides[0][1], sides[1][1], sides[1][0]])
        if min(np.linalg.norm(box[1] - box[0]), np.linalg.norm(box[2] - box[1])) > 3 * CELL and len(cells) * CELL * CELL > 0.85 * abs(area_of(box)):
            c = box.mean(0)
            wells.append(np.array([p + np.sign(np.round((p - c) @ v, 6)) * v * CELL / 2 for p in box for v in [(box[1] - box[0]) / np.linalg.norm(box[1] - box[0])]]))
            v = (box[2] - box[1]) / np.linalg.norm(box[2] - box[1])
            wells[-1] = np.array([p + np.sign(np.round((p - c) @ v, 6)) * v * CELL / 2 for p in wells[-1]])
            wells[-1] = to_the_wall(wells[-1], ring)
        else:
            odd[tuple(at.T)] = True
    border = outside_of(ring)
    faces, colours, rows, looks = [], [], [], []

    def cell(p):
        return tuple(np.clip(np.floor((np.asarray(p)[:, [0, 2]] - low) / CELL).astype(int), 0, np.array(free.shape) - 1).T)

    pane = check_rooms.clipped(glass, np.array([low[0], 0, low[1]]), np.array([low[0] + free.shape[0] * CELL, 0, low[1] + free.shape[1] * CELL])) if len(glass) else np.zeros((0, 3))
    pane = pane[(pane[:, 1] > floor + 0.5) & (pane[:, 1] < lid)]
    # (What is too narrow to be a room, and no wall and no well: beside a pier, behind an open door's leaf, a wedge where the
    # house's own plates do not meet. It goes with the room it opens on. Not the hollow of an outer wall: seen in a window's reveal.)
    slot = check_rooms.inside(ring, gx, gz) & ~wall & ~hole & ~odd & ~outer
    for cells in check_rooms.parts(free):
        if len(cells) * CELL * CELL >= ROOM_M2:
            slot[tuple(np.array(cells).T)] = False
    # (Over steps nothing hangs: what is left of a well there is a well too, and gets its strip.)
    over_steps = slot & check_rooms.grown(trodden & ~both, 2)
    slot, odd = slot & ~over_steps, odd | over_steps
    whole, corner = (free, wall, both, head, odd, hole, outer, stair, slot, gx, gz), low
    for cells in sorted(check_rooms.parts(free), key=len, reverse=True):
        if len(cells) * CELL * CELL < ROOM_M2:
            continue
        # (Only the piece of the grid round this room.)
        lo, hi = np.maximum(np.min(cells, axis=0) - 16, 0), np.max(cells, axis=0) + 17
        free, wall, both, head, odd, hole, outer, stair, slot, gx, gz = (a[lo[0]:hi[0], lo[1]:hi[1]] for a in whole)
        low, cells = corner + lo * CELL, np.array(cells) - lo
        room = np.zeros_like(free)
        room[tuple(np.array(cells).T)] = True
        near = check_rooms.grown(room, 8)

        def here(p, where=near, low=low):
            i, j = np.floor((np.asarray(p)[:, [0, 2]] - low) / CELL).astype(int).T
            ok = (i >= 0) & (j >= 0) & (i < where.shape[0]) & (j < where.shape[1])
            return ok & where[np.where(ok, i, 0), np.where(ok, j, 0)]

        row = {"was": round(lid - floor, 2), "m2": round(len(cells) * CELL * CELL, 1)}
        rows.append(row)
        if garage is not None and len(garage) and here(garage).any():
            row["furniture"] = int(here(things, room).sum()) if things is not None and len(things) else 0
            if row["furniture"] < FURNISHED:
                row.update(now=row["was"], why="a garage")
                continue
        mine = pane[here(pane)] if len(pane) else pane
        tall = head[check_rooms.grown(room, 1)]
        doors = [float(tall[np.isfinite(tall)].max())] if np.isfinite(tall).sum() > 5 else []
        to, why = hung(floor, lid, [*mine[:, 1].max(initial=-np.inf, keepdims=True), *doors] if len(mine) else doors)
        zones, keep = list(wells), room
        if to is None and why != "low enough":
            # (Too high a window for it: it stops short of that wall, all along it.)
            high = mine[mine[:, 1] > floor + HANG_M - OVER_HEAD_M]
            # (The wall over such a window is open as high as it is: that is no door.)
            by = np.zeros_like(room)
            by[cell(high)] = True
            tall = head[check_rooms.grown(room, 1) & ~check_rooms.grown(by, 10)]
            to, why = hung(floor, lid, [float(tall[np.isfinite(tall)].max())] if np.isfinite(tall).sum() > 5 else [])
            zones += [cove(a, b, ring) for a, b in zip(ring, np.roll(ring, -1, axis=0), strict=True) if np.linalg.norm(b - a) > 0.3 and (check_rooms.from_edge(np.array([a, b]), high[:, 0], high[:, 2]) < 0.45).any()]
            if to is None:
                why = "door as high as the ceiling"
            else:
                why = "hung, short of a high window's wall"
                left = room.copy()
                for zone in zones[len(wells):]:
                    left &= ~in_zone(zone, gx, gz)
                # (Only where a piece of it at least LEAST_HUNG_M across is left.)
                broad, keep = check_rooms.opened(left, round(LEAST_HUNG_M / CELL / 2)), np.zeros_like(room)
                for piece in check_rooms.parts(left):
                    k = tuple(np.array(piece).T)
                    keep[k] = broad[k].any()
                if not keep.any():
                    to, why = None, "too shallow for its high windows"
        row.update(now=round((to or lid) - floor, 2), why=why)
        if to is None:
            continue
        row["hung_m2"] = round(float(keep.sum()) * CELL * CELL, 1)
        gone = room & ~keep
        # (At an outer wall as far as the outline: what is let in along a wall breaks the grid up there.)
        beside, by_it = np.zeros_like(room), check_rooms.grown(keep, 1)
        for piece in check_rooms.parts(slot):
            k = tuple(np.array(piece).T)
            beside[k] = by_it[k].any()
        may = (room | beside | ((check_rooms.grown(room, INTO_WALL) | (check_rooms.grown(room, 7) & outer)) & ~free)) & ~odd
        for zone in zones[len(wells):]:
            gone &= ~in_zone(zone, gx, gz)
        may &= ~gone
        sheet = may & (check_rooms.grown(keep | beside, INTO_WALL + 1) | (check_rooms.grown(keep, 7) & outer))
        middle = np.argwhere(keep)[keep.sum() // 2] * CELL + low
        colour, first = paint_at(lids, tint, middle), len(faces)

        def add(points, colour=colour):
            for i in range(1, len(points) - 1):
                faces.append([points[0], points[i], points[i + 1]])
                colours.append(colour)

        flat = [low + np.array([[i0, j0], [i1, j0], [i1, j1], [i0, j1]]) * CELL for i0, i1, j0, j1 in blocks((check_rooms.grown(keep | beside, 2) | (check_rooms.grown(keep, 7) & outer)) & may, may)]
        for zone in [*zones, *border]:
            flat = without(flat, zone)
        for poly in flat:
            add([[x, to, z] for x, z in poly])

        def strip(a, b, wall=wall, low=low):
            a, b = np.array(a, float), np.array(b, float)
            way = (b - a) / max(np.linalg.norm(b - a), 1e-9) * CELL
            # (Where it ends at a wall it goes into it: 1 cm between the two was enough to look up through, 263347514.)
            for end, on in ((a, -way), (b, way)):
                i, j = np.floor((end + on - low) / CELL).astype(int)
                if wall[max(i - 1, 0):i + 2, max(j - 1, 0):j + 2].any():
                    end += on * 1.2
            add([[a[0], to, a[1]], [b[0], to, b[1]], [b[0], lid, b[1]], [a[0], lid, a[1]]])

        # Where it ends in the open, at a well and at a cove: a strip up to the old ceiling.
        close = check_rooms.grown(sheet, 1)
        for k, zone in enumerate(zones):
            zone = zone if area_of(zone) > 0 else zone[::-1]
            for a, b in zip(zone, np.roll(zone, -1, axis=0), strict=True):
                L = float(np.linalg.norm(b - a))
                n = np.array([b[1] - a[1], a[0] - b[0]]) / L
                t = np.linspace(0, L, max(2, math.ceil(L / 0.02)))
                line = a + (b - a) * (t / L)[:, None]
                out = line + n * CELL
                i, j = np.floor((out - low) / CELL).astype(int).T
                inn = (i >= 0) & (j >= 0) & (i < free.shape[0]) & (j < free.shape[1])
                on = np.zeros(len(t), bool)
                on[inn] = close[i[inn], j[inn]]
                for m, other in enumerate(zones):
                    if m != k:
                        on &= ~in_zone(other, line[:, 0], line[:, 1], -0.01)
                for _, f, e in runs(on[None]):
                    if e - f > 1:
                        strip(a + (b - a) * t[f] / L, a + (b - a) * t[e - 1] / L)
        shut = sheet.copy()
        for zone in zones:
            shut &= ~in_zone(zone, gx, gz, 0.06)
        # (And in the slot between a well and the outer wall it lies along: the sheet goes a little way into it.)
        slit = outer & ~sheet & check_rooms.grown(hole, 8)
        pad, ends = np.pad(shut, 1), np.pad((odd | gone | slit) & ~wall, 1)
        for axis in (0, 1):
            for step in (1, -1):
                open_to = pad & np.roll(ends, -step, axis)
                for line, f, e in runs(open_to if axis == 0 else open_to.T):
                    c, e0, e1 = low[axis] + (line - 1 + (step > 0)) * CELL, low[1 - axis] + (f - 1) * CELL, low[1 - axis] + (e - 1) * CELL
                    strip(*(([c, e0], [c, e1]) if axis == 0 else ([e0, c], [e1, c])))
        if scan:
            # (The outer walls may be the house's own model, not its rooms': they are put where the outline is.)
            walls = [[[a[0], floor, a[1]], *t] for a, b in zip(ring, np.roll(ring, -1, axis=0), strict=True) for t in ([[b[0], floor, b[1]], [b[0], lid, b[1]]], [[b[0], lid, b[1]], [a[0], lid, a[1]]])]
            over = keep | beside
            for zone in zones:
                over &= ~in_zone(zone, gx, gz, 0.1)
            over &= ~check_rooms.grown((odd | gone) & ~wall, 2)
            looks.append((row, room | check_rooms.grown(stair, 1) & near, over, to, low))
        for q in lights:
            if here([q], keep)[0]:
                lamp = fitting(q[0], to - 0.002, q[2])
                faces.extend(lamp.tolist())
                colours.extend([FITTING["colour"]] * len(lamp))
    if not faces:       # (What was to be hung was all too narrow: the storey stays as it is.)
        for row, *_ in looks:
            row["why"] = "nothing of it wide enough to hang"
        return np.zeros((0, 3, 3)), np.zeros((0, 3)), rows
    # (With every room's ceiling in place: through a doorway one sees the next room's.)
    walls = np.array(walls, float).reshape(-1, 3, 3)
    for row, stand, over, to, corner in looks:
        row["looks"], row["gaps"], row["seen"] = looked_over(np.concatenate([tris, walls, np.array(faces)]), stand, over, floor, to, corner, lid)
    return np.array(faces, float).reshape(-1, 3, 3), np.array(colours, float).reshape(-1, 3), rows


#: A scan looks from every EYES_M of the room, EYE_M over its floor, this many ways up and round.
EYE_M, EYES_M, LOOKS = 1.7, 0.6, [(a, b) for b in (6, 12, 20, 32, 48, 70) for a in range(0, 360, 12)]


def looked_over(tris: np.ndarray, stand: np.ndarray, over: np.ndarray, floor: float, to: float, low: np.ndarray, lid: float = math.inf) -> tuple[int, int, list]:
    """How many looks from this room were tried, how many ended over its hung ceiling, and some of those."""
    step = round(EYES_M / CELL)
    eyes = np.argwhere(stand[::step, ::step]) * step
    if not len(eyes):
        eyes = np.argwhere(stand)[:1]
    y = tris[:, :, 1]
    near = tris[(y.max(1) > floor + EYE_M) & (y.min(1) < floor + 6)].astype(np.float32)
    # (What leaves the room does so by a door or a window, under the ceiling: it does not come back over it.)
    lo, hi = np.argwhere(stand | over).min(0) * CELL + low - 0.5, np.argwhere(stand | over).max(0) * CELL + low + 0.5
    near = near[(near[:, :, 0].max(1) > lo[0]) & (near[:, :, 0].min(1) < hi[0]) & (near[:, :, 2].max(1) > lo[1]) & (near[:, :, 2].min(1) < hi[1])]
    d = np.array([[math.cos(math.radians(a)) * math.cos(math.radians(b)), math.sin(math.radians(b)), math.sin(math.radians(a)) * math.cos(math.radians(b))] for a, b in LOOKS])
    a, e1, e2 = near[:, 0], near[:, 1] - near[:, 0], near[:, 2] - near[:, 0]
    p = np.cross(d[:, None], e2[None])                       # looks by faces
    det = (p * e1[None]).sum(2)
    det = np.where(abs(det) < 1e-9, np.inf, det)
    bad, where = 0, []

    def first(eye, way):
        """How far each look goes (inf: it meets nothing)."""
        p = np.cross(way[:, None], e2[None])
        det = (p * e1[None]).sum(2)
        det = np.where(abs(det) < 1e-9, np.inf, det)
        s = eye - a
        q = np.cross(s, e1)
        u, v = (p * s[None]).sum(2) / det, (way @ q.T) / det
        t = (e2 * q).sum(1)[None] / det
        return np.where((u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6) & (t > 1e-4), t, np.inf).min(1)

    for i, j in eyes:
        eye = np.array([low[0] + (i + 0.5) * CELL, floor + EYE_M, low[1] + (j + 0.5) * CELL])
        s = eye - a
        u = (p * s[None]).sum(2) / det
        q = np.cross(s, e1)
        v = (d @ q.T) / det
        t = (e2 * q).sum(1)[None] / det
        t = np.where((u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6) & (t > 1e-4), t, np.inf).min(1)
        k = np.isfinite(t)
        hit = eye + d[k] * t[k][:, None]
        c = np.floor((hit[:, [0, 2]] - low) / CELL).astype(int)
        # (A look that leaves this piece of the grid goes past faces that are not in ``near``: it says nothing.)
        here = (c >= 0).all(1) & (c < over.shape).all(1)
        hit, c = hit[here], c[here]
        # (Higher than the old ceiling: that look went up the stair's well into the next storey.)
        wrong = over[c[:, 0], c[:, 1]] & (hit[:, 1] > to + 0.03) & (hit[:, 1] < lid + 0.05)
        for h in hit[wrong]:
            # (Through a seam between two faces goes one look in a million, and no eye: those beside it, 2 mm off, must get through too.)
            aside = h + 0.002 * np.array([[1, 1, 0], [-1, 1, 1], [0, -1, -1], [1, -1, 1], [-1, 0, -1]])
            far = np.linalg.norm(aside - eye, axis=1)
            if (first(eye, (aside - eye) / far[:, None]) > 0.97 * far).sum() < 3:
                continue
            bad += 1
            if len(where) < 40:
                where.append([*map(float, eye.round(3)), *map(float, h.round(3))])
    return len(eyes) * len(LOOKS), bad, where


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


def coloured(path, surface: str = "room_structure", cells: dict | None = None) -> tuple[np.ndarray, np.ndarray]:
    """A surface's faces, the rooms' structure, with each face's own colour (``cells``: gets them by the model they are in as well)."""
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
        if node.get("mesh") is None or (node.get("extras") or {}).get("surface") != surface:
            continue
        for p in doc["meshes"][node["mesh"]]["primitives"]:
            at = read(p["indices"]).ravel().astype(int)
            faces.append(read(p["attributes"]["POSITION"]).astype(float)[at].reshape(-1, 3, 3))
            tint = np.array((doc["materials"][p["material"]].get("pbrMetallicRoughness") or {}).get("baseColorFactor", [1, 1, 1, 1])[:3], float)
            own = read(p["attributes"]["COLOR_0"])[:, :3].astype(float)[at].reshape(-1, 3, 3).mean(1) if "COLOR_0" in p["attributes"] else np.ones((len(at) // 3, 3))
            paints.append(own * tint)
            if cells is not None:
                cells.setdefault(node["extras"]["material_key"].rsplit("cell:", 1)[-1], []).append((faces[-1], paints[-1]))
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


def near_by(p: np.ndarray, ring: np.ndarray, floor: float) -> np.ndarray:
    a, b = ring.min(0) - 0.6, ring.max(0) + 0.6
    return (p[:, 0] > a[0]) & (p[:, 0] < b[0]) & (p[:, 2] > a[1]) & (p[:, 2] < b[1]) & (p[:, 1] > floor - 0.3) & (p[:, 1] < floor + 2.6)


def surfaces_of(path) -> set[str]:
    data = np.memmap(path, dtype=np.uint8, mode="r")
    doc = json.loads(bytes(data[20 : 20 + struct.unpack("<I", bytes(data[12:16]))[0]]))
    return {(n.get("extras") or {}).get("surface") or "" for n in doc["nodes"] if n.get("mesh") is not None}


def square(rooms, tile, doors: dict, rings: dict, city: dict, scan: bool = False) -> tuple[dict[str, list], dict[str, dict]]:
    tris, paint = coloured(rooms)
    panes = np.concatenate([check_rooms.triangles(tile, s) for s in ("window", "window_frame")])
    cars = np.concatenate([np.zeros((0, 3)), *(check_rooms.triangles(tile, s).mean(1) for s in surfaces_of(tile) if "garage" in s)])
    stuff = np.concatenate([np.zeros((0, 3)), *(check_rooms.triangles(rooms, s).mean(1) for s in surfaces_of(rooms) if s.startswith("furnishing") or s == "interior")])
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
            garage = turned(cars[near_by(cars, ring, f)], turn)
            part, colour, got = hang(mine, paint[k], glass, f, lid, own_ring, [q for q in lights if f + 1.5 < q[1] < lid + 0.1], garage, turned(stuff[near_by(stuff, ring, f)], turn), scan)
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


def without_homes(path: Path, homes: list[str] | dict[str, float], rings: dict) -> tuple[bytes, dict[str, int]]:
    """A square's file with some homes' ceilings taken out again (each home was hung by itself), and how many faces of each went.
    ``homes`` with a height to each: only these stay, moved up by it (a map whose rooms are the same but stand higher or lower)."""
    cells, gone = {}, dict.fromkeys(homes, 0)
    coloured(path, SURFACE, cells)
    beside = lambda a, b: (a.min(0) < b.max(0) + 1).all() and (a.max(0) > b.min(0) - 1).all()   # noqa: E731
    for parts in cells.values():
        for n, (faces, paints) in enumerate(parts):
            keep, mid, faces = np.ones(len(faces), bool), faces.mean(1)[:, [0, 2]], faces.copy()
            for home in homes:
                ring = rings[home]
                k = np.flatnonzero((mid > ring.min(0) - 1).all(1) & (mid < ring.max(0) + 1).all(1) & keep)
                if not len(k):
                    continue
                mine = check_rooms.inside(ring, mid[k, 0], mid[k, 1])
                # (A strip that ends at the outer wall goes a few centimetres into it.)
                edge = ~mine & (check_rooms.from_edge(ring, mid[k, 0], mid[k, 1]) < 0.1)
                for other, theirs in rings.items():
                    if other != home and edge.any() and beside(theirs, ring):
                        edge &= ~check_rooms.inside(theirs, mid[k, 0], mid[k, 1])
                keep[k[mine | edge]] = False
                if isinstance(homes, dict):
                    faces[k[mine | edge], :, 1] += homes[home]
                gone[home] += int((mine | edge).sum())
            keep = ~keep if isinstance(homes, dict) else keep
            parts[n] = faces[keep], paints[keep]
    return glb({k: v for k, v in cells.items() if sum(len(f) for f, _ in v)}), gone


def joined(folders: list, out: Path, name: str, known: dict[str, int] | None = None, leave_out: dict[str, list[str]] | None = None, rings: dict | None = None) -> list[dict]:
    """Several squares' folders as one to import, under one patch name: only squares in which every hung room was looked
    at and no look got over a ceiling, but for the ``known`` ones ({building: looks}).
    ``leave_out``: {square: homes} that keep their tall rooms, or {square: {home: metres}}: only these get ceilings, that much higher. The rows of its table."""
    if out.exists():
        raise ValueError(f"{out} exists: a new folder gets a new name")
    tiles, rows, files, base = [], [], [], None
    for folder in map(Path, folders):
        manifest = json.loads((folder / "manifest.json").read_text())
        tile = manifest["tiles"][0]
        told = json.loads((folder / f"ceilings_{tile['ix']}_{tile['iz']}.json").read_text())
        out_of = (leave_out or {}).get(f"{tile['ix']}:{tile['iz']}", [])
        told = {b: h for b, h in told.items() if (b in out_of) == isinstance(out_of, dict)}
        rooms = [(b, r) for b, h in told.items() for r in h.get("rows", [])]
        hung_ = [(b, r) for b, r in rooms if r["why"].startswith("hung")]
        through = Counter()
        for b, r in hung_:
            if not r.get("looks"):
                raise ValueError(f"{b} in {folder.name} was not looked at")
            through[b] += r["gaps"]
        if bad := {b: n for b, n in through.items() if n > (known or {}).get(b, 0)}:
            raise ValueError(f"{folder.name} is not clean: {bad}")
        if hashlib.sha256((folder / tile["file"]).read_bytes()).hexdigest() != tile["sha256"]:
            raise ValueError(f"{folder.name}: another file than its manifest says")
        body = (folder / tile["file"]).read_bytes()
        if out_of:
            body, gone = without_homes(folder / tile["file"], out_of, rings if rings is not None else check_rooms.outlines())
            if not all(gone.values()):
                raise ValueError(f"{folder.name}: nothing found to take out of {[h for h, n in gone.items() if not n]}")
            size = struct.unpack("<I", body[12:16])[0]
            part = {"file": tile["file"], "bytes": len(body), "sha256": hashlib.sha256(body).hexdigest()}
            n = sum(gone.values()) if isinstance(out_of, dict) else tile["triangles"] - sum(gone.values())
            tile = {**tile, **part, "triangles": n, "surfaces": {SURFACE: n}, "models": len(json.loads(body[20:20 + size])["meshes"]), "rooms": {**part, "triangles": n}, "homes": len(out_of) if isinstance(out_of, dict) else tile["homes"] - len(out_of)}
        if not tile["triangles"]:           # (its only home is left out: an empty file would stop the import)
            continue
        files.append((tile["file"], body))
        tiles.append({**tile, "patch": name})
        base = base or manifest
        rows.append({"square": f"{tile['ix']}:{tile['iz']}", "homes": tile["homes"], "lowered": len(hung_), "left": len(rooms) - len(hung_), "models": tile["models"], "triangles": tile["triangles"],
                     "MB": round(tile["bytes"] / 1e6, 1), "looks": sum(r["looks"] for _, r in hung_), "through": sum(through.values())})
    (out / "rooms").mkdir(parents=True)
    for file, body in files:
        (out / file).write_bytes(body)
    total = sum(t["triangles"] for t in tiles)
    # (Both forms of the name: the importer looks a room's surface up as "inside:...".)
    (out / "manifest.json").write_text(json.dumps({**base, "surfaces": {SURFACE: total, f"inside:{SURFACE}": total}, "tiles": tiles}, indent=1))
    return rows


def main(argv: list[str]) -> None:
    if argv and argv[0] == "--join":            # --join <out> <name> <known id=looks,...> <{square: homes to leave out}.json, or -> <folder>...
        rows = joined(argv[5:], Path(argv[1]), argv[2], {b.split("=")[0]: int((b + "=1").split("=")[1]) for b in argv[3].split(",") if b}, json.loads(Path(argv[4]).read_text()) if argv[4] != "-" else None)
        head = list(rows[0])
        lines = ["| " + " | ".join(head) + " |", "|" + "---|" * len(head), *("| " + " | ".join(str(r[k]) for k in head) + " |" for r in rows),
                 "| all | " + " | ".join(str(round(sum(r[k] for r in rows), 1)) for k in head[1:]) + " |"]
        (Path(argv[1]) / "table.md").write_text("\n".join(lines) + "\n")
        print("\n".join(lines))
        return
    flag = lambda name, other=None: argv[argv.index(name) + 1] if name in argv else other   # noqa: E731
    rooms, out, name = Path(flag("--rooms")), Path(flag("--out")), flag("--name", "ceilings1")
    ix, iz = (int(v) for v in rooms.stem.removeprefix("tile_").split("_"))
    only, rings = set((flag("--only") or "").split(",")) - {""}, check_rooms.outlines()
    rings = {k: v for k, v in rings.items() if k in only} if only else rings
    # (--skip id,...: homes that stay as they are, because one could look over a ceiling there.)
    rings = {k: v for k, v in rings.items() if k not in (flag("--skip") or "").split(",")}
    models, told = square(rooms, flag("--tile"), json.loads(Path(flag("--doors")).read_text()), rings, ways(), "--scan" in argv)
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

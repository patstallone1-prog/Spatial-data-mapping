"""Read a roof's form off its measured surface: planes, wells, raised rooms, small things, parapets.

Input is the 0.25 m LiDAR surface in the building's own frame (windows.py). Nothing here looks at a
photograph and nothing is guessed: what the returns do not show is not in the result.
"""

from __future__ import annotations

import math

import cv2
import numpy as np

from windows import CELL, Frame

#: A plane this level is a "flat" roof (they drain at 1 to 5 degrees; the noise of a 5 m plane is under 1).
FLAT_DEG = 9.5
STEEP_DEG = 45.0
PITCHED_DEG = 10.5
PLANE_TOL_M = 0.13
WELL_DROP_M = 1.8
ROOM_RISE_M = 1.6
SMALL_RISE_M = 0.16
LEVEL_GAP_M = 0.8
EDGE_M = 0.8

DIRS = np.array([(-1, 0), (1, 0), (0, -1), (0, 1)])


def polygon_mask(frame: Frame, ring: np.ndarray, grow_m: float = 0.0) -> np.ndarray:
    # Four times as fine, so that a quarter-metre cell is in when its middle is.
    big = np.zeros((frame.rows * 4, frame.cols * 4), np.uint8)
    cv2.fillPoly(big, [np.round((frame.to_px(ring) + 0.5) * 4 - 0.5).astype(np.int32)], 1)
    mask = big[2::4, 2::4] > 0
    if grow_m:
        k = int(round(abs(grow_m) / CELL)) * 2 + 1
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
        mask = (cv2.dilate if grow_m > 0 else cv2.erode)(mask.astype(np.uint8), kernel) > 0
    return mask


def fill(z: np.ndarray, valid: np.ndarray) -> np.ndarray:
    """Empty cells take their nearest neighbour's height."""
    if valid.all():
        return z.astype(np.float32)
    _, near = cv2.distanceTransformWithLabels((~valid).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    lut = np.zeros(near.max() + 1, np.float32)
    lut[near[valid]] = z[valid]
    return lut[near]


def outline_offset(frame: Frame, z: np.ndarray, reach_m: float = 1.75, usual=(0.0, 0.0)) -> tuple[float, float, float]:
    """How far the mapped outline must move to sit on the measured height steps: (dx, dy, gain).

    The step across each boundary cell (outside against inside, at most 3 m) is averaged round the
    outline; the move that raises it most wins, moves near the ``usual`` one being preferred. A row house
    shares its side walls, so its own edges may say little along one axis: there the usual move decides."""
    soft = cv2.medianBlur(z.astype(np.float32), 3)
    ring = frame.ring
    pts, normals = [], []
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        length = float(np.hypot(*(b - a)))
        if length < 0.5:
            continue
        t = (np.arange(0.25, length, 0.5) / length)[:, None]
        pts.append(a + (b - a) * t)
        normals.append(np.repeat([[(b - a)[1] / length, -(b - a)[0] / length]], len(t), 0))
    if not pts:
        return 0.0, 0.0, 0.0
    pts, normals = np.concatenate(pts), np.concatenate(normals)

    def at(p):
        q = np.round(frame.to_px(p)).astype(int)
        return soft[np.clip(q[:, 1], 0, frame.rows - 1), np.clip(q[:, 0], 0, frame.cols - 1)]

    best, home = None, None
    steps = np.arange(-reach_m, reach_m + 0.01, CELL)
    for dx in steps:
        for dy in steps:
            p = pts + (dx, dy)
            step = np.clip(np.abs(at(p - normals * 0.4) - at(p + normals * 0.4)), 0, 3).mean()
            score = step - 0.12 * math.hypot(dx - usual[0], dy - usual[1])
            if dx == 0 and dy == 0:
                home = score
            if best is None or score > best[0] + 1e-9:
                best = (score, float(dx), float(dy))
    return best[1], best[2], float(best[0] - home)


def _fit(x, y, z):
    a = np.column_stack([x, y, np.ones_like(x)])
    return np.linalg.lstsq(a, z, rcond=None)[0]


def local_planes(z: np.ndarray, size: int = 5):
    """Least-squares plane in a square round every cell: gradients (per metre) and the residual (rms)."""
    h = size // 2
    axis = (np.arange(size) - h) * CELL
    kx = np.tile(axis, (size, 1)).astype(np.float32)
    ky = -kx.T
    n = size * size
    sxx = float((kx * kx).sum())
    mean = cv2.blur(z, (size, size))
    gx = cv2.filter2D(z - 0, cv2.CV_32F, kx) / sxx
    gy = cv2.filter2D(z - 0, cv2.CV_32F, ky) / sxx
    var = cv2.blur(z * z, (size, size)) - mean * mean - (gx * gx + gy * gy) * sxx / n
    return gx, gy, np.sqrt(np.maximum(var, 0))


def facets(z: np.ndarray, area: np.ndarray, frame: Frame, smallest_m2: float = 1.0) -> tuple[np.ndarray, list[dict]]:
    """Cut the surface inside ``area`` into planes, best-fitting ground first. Labels start at 1."""
    base = float(np.median(z[area])) if area.any() else 0.0
    zz = (z - base).astype(np.float32)
    gx, gy, rms = local_planes(zz)
    yy, xx = np.mgrid[0:frame.rows, 0:frame.cols]
    px = frame.left + (xx + 0.5) * CELL
    py = frame.top - (yy + 0.5) * CELL
    labels = np.zeros(z.shape, np.int32)
    free = area.copy()
    # Within a 0.25 m cell a slope itself spreads the returns, so every tolerance grows with the slope.
    slope = np.minimum(np.hypot(gx, gy), 3.0)
    rms = rms / (1 + 0.9 * slope)
    order = np.argsort(np.where(area, rms, np.inf), axis=None)[: int(area.sum())]
    least = max(4, int(smallest_m2 / CELL**2))
    out: list[dict] = []
    tried = 0
    for flat in order:
        r, c = divmod(int(flat), frame.cols)
        if not free[r, c]:
            continue
        if rms[r, c] > 0.12 or tried > 400 or len(out) >= 60:
            break
        tried += 1
        plane = np.array([gx[r, c], gy[r, c], zz[r, c] - gx[r, c] * px[r, c] - gy[r, c] * py[r, c]])
        part = None
        for turn in range(4):
            off = np.abs(zz - (plane[0] * px + plane[1] * py + plane[2]))
            lean = np.hypot(gx - plane[0], gy - plane[1])
            g = min(float(np.hypot(plane[0], plane[1])), 3.0)
            like = free & (off < PLANE_TOL_M + 0.14 * g) & ((lean < 0.22 + 0.25 * g) | (off < 0.05))
            _, comp = cv2.connectedComponents(like.astype(np.uint8), connectivity=4)
            if comp[r, c] == 0:
                part = None
                break
            part = comp == comp[r, c]
            if part.sum() < 6:
                break
            if turn < 3:
                plane = _fit(px[part], py[part], zz[part])
        if part is None or part.sum() < least:
            free[r, c] = False
            if part is not None:
                free[part] = False
            continue
        free[part] = False
        labels[part] = len(out) + 1
        pitch = math.degrees(math.atan(float(np.hypot(plane[0], plane[1]))))
        out.append({"label": len(out) + 1, "plane": [float(plane[0]), float(plane[1]), float(plane[2]) + base],
                    "area_m2": float(part.sum()) * CELL**2, "pitch_deg": pitch,
                    # the way water runs, degrees anticlockwise from +x in the building's frame
                    "falls": math.degrees(math.atan2(-plane[1], -plane[0])) % 360,
                    "z": float(np.median(z[part]))})
    return _join(z, labels, out, px, py)


def _join(z, labels, planes, px, py):
    """Neighbouring pieces that lie on one plane are one plane (a duct or a seam had cut it)."""
    if len(planes) < 2:
        return labels, planes
    planes = sorted(planes, key=lambda f: -f["area_m2"])
    grown = {f["label"]: cv2.dilate((labels == f["label"]).astype(np.uint8), np.ones((7, 7), np.uint8)) > 0 for f in planes}
    gone: set[int] = set()
    for i, f in enumerate(planes):
        if f["label"] in gone:
            continue
        for g in planes[i + 1:]:
            if g["label"] in gone:
                continue
            here = labels == g["label"]
            if not (grown[f["label"]] & here).any():
                continue
            a, b, c = f["plane"]
            off = z[here] - (a * px[here] + b * py[here] + c)
            tilt = min(math.hypot(a, b), 3.0)
            if abs(np.median(off)) < 0.1 + 0.1 * tilt and np.abs(off - np.median(off)).mean() < 0.07 + 0.08 * tilt and (
                    np.hypot(a - g["plane"][0], b - g["plane"][1]) < 0.09 + 0.14 * tilt):
                labels[here] = f["label"]
                gone.add(g["label"])
                f["area_m2"] += g["area_m2"]
    planes = [f for f in planes if f["label"] not in gone]
    fresh = np.zeros_like(labels)
    for k, f in enumerate(planes, 1):
        fresh[labels == f["label"]] = k
        f["label"] = k
        part = fresh == k
        a, b, c = _fit(px[part], py[part], z[part])
        f["plane"] = [float(a), float(b), float(c)]
        f["pitch_deg"] = math.degrees(math.atan(math.hypot(a, b)))
        f["falls"] = math.degrees(math.atan2(-b, -a)) % 360
        f["z"] = float(np.median(z[part]))
    return fresh, planes


def box_of(mask: np.ndarray, frame: Frame) -> dict:
    """The smallest rectangle round a part: centre, length, width, angle of its length, share it fills."""
    ys, xs = np.nonzero(mask)
    pts = np.column_stack([xs, ys]).astype(np.float32)
    corners = np.concatenate([pts + d for d in ((-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5))]).astype(np.float32)
    # A frame-aligned box is preferred: nearly everything on a roof is square to its walls.
    lo, hi = corners.min(0), corners.max(0)
    (cx, cy), (a, b), angle = cv2.minAreaRect(corners)
    if a * b > 0.85 * float(np.prod(hi - lo)):
        (cx, cy), (a, b), angle = (lo + hi) / 2, hi - lo, 0.0
    if a < b:
        a, b, angle = b, a, angle + 90
    x, y = frame.to_m(np.array([cx, cy]))
    return {"at": [round(float(x), 2), round(float(y), 2)], "size": [round(float(a) * CELL, 2), round(float(b) * CELL, 2)],
            "angle": round(float(-angle) % 180, 1), "fills": round(float(len(pts) / max(a * b, 1)), 2),
            "area_m2": round(len(pts) * CELL**2, 2)}


def square_up(ring: np.ndarray, within_deg: float = 24.0) -> np.ndarray:
    """Edges nearly along the building's axes are laid along them: walls and kerbs are square to each other,
    and a cell's stair-steps are not the roof's. Slanted edges keep their ends."""
    ring = np.asarray(ring, float)
    n = len(ring)
    if n < 4:
        return ring
    limit = math.tan(math.radians(within_deg))
    kind = []
    for i in range(n):
        dx, dy = np.abs(ring[(i + 1) % n] - ring[i])
        kind.append("x" if dy <= limit * dx else "y" if dx <= limit * dy else "")
    out = ring.copy()
    for axis, name in ((1, "x"), (0, "y")):   # an edge along x has one y, along y one x
        i = 0
        start = next((k for k in range(n) if kind[k - 1] != name), 0)
        while i < n:
            k = (start + i) % n
            if kind[k] != name:
                i += 1
                continue
            run = [k]
            while kind[(run[-1] + 1) % n] == name and len(run) < n:
                run.append((run[-1] + 1) % n)
            ends = [*run, (run[-1] + 1) % n]
            length = [abs(ring[(j + 1) % n][1 - axis] - ring[j][1 - axis]) for j in run]
            middle = [(ring[(j + 1) % n][axis] + ring[j][axis]) / 2 for j in run]
            out[ends, axis] = float(np.average(middle, weights=np.maximum(length, 1e-3)))
            i += len(run)
    keep = [i for i in range(n) if np.hypot(*(out[i] - out[i - 1])) > 0.05]
    return out[keep] if len(keep) >= 3 else ring


def outline_of(mask: np.ndarray, frame: Frame, tol_m: float = 0.3) -> list:
    """The part's outer edge as a ring of metres in the frame, squared up."""
    big = cv2.resize(mask.astype(np.uint8), None, fx=2, fy=2, interpolation=cv2.INTER_NEAREST)
    found, _ = cv2.findContours(big, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not found:
        return []
    ring = max(found, key=cv2.contourArea)
    ring = cv2.approxPolyDP(ring, tol_m / CELL * 2, True)[:, 0, :]
    return np.round(square_up(frame.to_m((ring + 0.5) / 2 - 0.5)), 2).tolist()


def components(mask: np.ndarray, least_px: int):
    count, comp, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
    for k in range(1, count):
        if stats[k, cv2.CC_STAT_AREA] >= least_px:
            yield comp == k


def _ring_round(mask: np.ndarray, wide: int = 2) -> np.ndarray:
    k = np.ones((2 * wide + 1, 2 * wide + 1), np.uint8)
    return (cv2.dilate(mask.astype(np.uint8), k) > 0) & ~mask


def roof_levels(z: np.ndarray, at: np.ndarray, share: float = 0.12) -> list[float]:
    """The heights where much of the surface lies (within half a metre of each other), highest first."""
    v = np.sort(z[at])
    out: list[float] = []
    if v.size < 20:
        return out
    count, edges = np.histogram(v, np.arange(v[0] - 0.25, v[-1] + 0.5, 0.25))
    pooled = np.convolve(count, np.ones(4), "same")
    while pooled.max() >= share * v.size and len(out) < 6:
        k = int(pooled.argmax())
        middle = float(np.median(v[(v > edges[k] - 0.5) & (v < edges[min(k + 1, len(edges) - 1)] + 0.5)]))
        out.append(middle)
        pooled[max(0, k - 5):k + 6] = 0
    return sorted(out, reverse=True)


def find_wells(z: np.ndarray, area: np.ndarray, frame: Frame) -> tuple[np.ndarray, list[dict]]:
    """Light wells: places inside the outline at least 1.8 m under a roof level that stands round them.

    Each level is taken in turn, so a raised room beside a roof does not make the roof a pit. A party wall
    counts as a side, so wells on a lot line are found; what is open to the air over more than 2.2 m of its
    rim is a lower terrace, a yard or a passage, not a well."""
    outside = _ring_round(area, 2)
    wells, taken = [], np.zeros_like(area)
    whole = float(area.sum()) * CELL**2
    for level in roof_levels(z, area):
        low = area & ~taken & (z < level - WELL_DROP_M)
        low = cv2.morphologyEx(low.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0
        for part in components(low, int(1.0 / CELL**2)):
            box = box_of(part, frame)
            if box["area_m2"] > max(0.22 * whole, 12) or box["size"][1] > 7.5:
                continue
            rim = _ring_round(cv2.dilate(part.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0, 2)
            around = rim & area & ~low
            if around.sum() < 8 or (z[around] > level - 1.0).mean() < 0.7:
                continue
            open_side = float((rim & outside).sum()) / max(int(rim.sum()), 1)
            air = rim & outside & (z < np.median(z[part]) + 1.0)
            if open_side > 0.7 or air.sum() / 2 * CELL > 2.2:
                continue
            if open_side > 0.3 and (box["area_m2"] < 2.0 or box["size"][1] < 0.8):   # the outline's corner beyond the wall
                continue
            drop = float(np.median(z[around]) - np.median(z[part]))
            further = _ring_round(cv2.dilate(part.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0, 3) & area & ~low
            kerb = float(np.percentile(z[around], 75) - np.median(z[further])) if further.any() else 0.0
            taken |= part
            wells.append({**box, "ring": outline_of(part, frame), "depth_m": round(drop, 1), "enclosed": open_side < 0.06,
                          # the laser goes through glass: a small deep place inside a raised kerb is a skylight
                          "skylight": bool(open_side < 0.06 and box["area_m2"] <= 6 and kerb > 0.12), "kerb_m": round(kerb, 2)})
    return taken, wells


def notches(z: np.ndarray, outline: np.ndarray, frame: Frame) -> list[dict]:
    """Light wells the map has already cut out of the side of the outline: bays between two arms of the same
    building, at most 13 m along it, much lower than the roof, and not on the street or the rear."""
    k = int(13.0 / CELL) | 1
    room = np.pad(outline.astype(np.uint8), k)
    along = cv2.morphologyEx(room, cv2.MORPH_CLOSE, np.ones((k, 1), np.uint8))[k:-k, k:-k] > 0
    bays = cv2.morphologyEx((along & ~outline).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0
    out = []
    for part in components(bays, int(1.0 / CELL**2)):
        box = box_of(part, frame)
        near = _ring_round(cv2.dilate(part.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0, 2) & outline
        if box["area_m2"] > 25 or near.sum() < 8:
            continue
        drop = float(np.median(z[near]) - np.median(z[part]))
        if drop > WELL_DROP_M:
            out.append({**box, "ring": outline_of(part, frame), "depth_m": round(drop, 1)})
    return out


def _touch(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    return (cv2.dilate(a.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0) & b


def read_surface(frame: Frame, h: dict, ring: np.ndarray) -> dict | None:
    """Everything the LiDAR says about one roof. ``ring``: the outline, already moved into place."""
    outline = polygon_mask(frame, ring)
    if not outline.any() or (h["valid"] & outline).sum() < 0.5 * outline.sum():
        return None
    z = fill(h["mid"], h["valid"])
    ground = float(np.percentile(h["ground"], 40)) if h["ground"].size else float(np.nanpercentile(h["low"], 2))
    roof = outline & (z > ground + 1.8)
    if roof.sum() < 40:
        return None
    leafy = roof & (cv2.blur(h["multi"].astype(np.float32), (5, 5)) > 0.45)
    leafy &= local_planes(z)[2] > 0.25
    leafy = cv2.morphologyEx(leafy.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    leafy = cv2.dilate(leafy, np.ones((3, 3), np.uint8)) > 0
    # A well may reach the ground, so wells are looked for in the whole outline, not only in what is roof.
    wells_at, wells = find_wells(z, outline & ~leafy, frame)
    roof |= wells_at
    work = roof & ~wells_at & ~leafy
    labels, planes = facets(z, work, frame)
    total = float(work.sum()) * CELL**2
    if not planes or total < 4:
        return None
    # Raised rooms: planes standing a storey above what adjoins them, on most of their inner edge.
    rooms_at = np.zeros_like(roof)
    rooms = []
    for f in sorted(planes, key=lambda f: -f["z"]):
        part = labels == f["label"]
        if f["area_m2"] > 0.3 * total or f["area_m2"] < 1.5:
            continue
        rim = _ring_round(part | rooms_at, 3) & roof & ~rooms_at
        whole = _ring_round(part, 3).sum()
        if rim.sum() < 0.45 * whole:
            continue
        rise = f["z"] - z[rim]
        if rim.sum() > 0.8 * whole and f["area_m2"] < 0.2 * total and np.median(rise) > 0.09 and (
                (rise > -0.06) & (rise < ROOM_RISE_M + 0.4)).mean() > 0.85:
            f["platform"] = True   # stands on the roof on all sides, too low for a room
            continue
        lower = rise > ROOM_RISE_M
        if lower.mean() < 0.55 or (rise < -ROOM_RISE_M).mean() > 0.3:
            continue
        rooms_at |= part
        f["room"] = True
    if rooms_at.any():
        close = cv2.morphologyEx(rooms_at.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)) > 0
        rooms_at = close & roof
        for part in components(rooms_at, int(1.5 / CELL**2)):
            rim = _ring_round(part, 3) & roof & ~rooms_at
            rise = float(np.median(z[part]) - np.median(z[rim])) if rim.any() else 0.0
            if rise >= 1.2:
                rooms.append({**box_of(part, frame), "ring": outline_of(part, frame), "height_m": round(rise, 1)})
    body = [f for f in planes if not f.get("room") and not f.get("platform") and f["area_m2"] >= max(2.5, 0.03 * total)]
    if not body:
        body = [max(planes, key=lambda f: f["area_m2"])]
    small = {f["label"] for f in planes} - {f["label"] for f in body}
    yy, xx = np.mgrid[0:frame.rows, 0:frame.cols]
    px, py = frame.left + (xx + 0.5) * CELL, frame.top - (yy + 0.5) * CELL
    on_body = np.isin(labels, [f["label"] for f in body])
    _, near = cv2.distanceTransformWithLabels((~on_body).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    lut = np.zeros(near.max() + 1, np.int32)
    lut[near[on_body]] = labels[on_body]
    owner = np.where(work, lut[near], 0)
    under = np.full(z.shape, np.nan, np.float32)
    for f in body:
        mine = owner == f["label"]
        a, b, c = f["plane"]
        under[mine] = a * px[mine] + b * py[mine] + c
    inner = cv2.erode(outline.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    # Where one level ends and the next begins the measured edge is ragged: nothing is read there.
    smooth = np.where(np.isfinite(under), under, 0).astype(np.float32)
    known = (np.isfinite(under)).astype(np.uint8)
    jump = cv2.dilate(smooth, np.ones((3, 3), np.uint8)) - cv2.erode(smooth, np.ones((3, 3), np.uint8))
    lean_of = {f["label"]: math.hypot(*f["plane"][:2]) for f in body}
    slope = np.vectorize(lambda k: lean_of.get(k, 0.0), otypes=[np.float32])(owner)
    breaks = (cv2.erode(known, np.ones((3, 3), np.uint8)) > 0) & (jump > 0.35 + 0.75 * slope)
    breaks = cv2.dilate(breaks.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    # Height of things above the roof they stand on: the middle return for solid ones, the top one for rails.
    above = np.where(np.isfinite(under), z - under, 0)
    peak = np.where(np.isfinite(under), np.where(h["valid"], h["top"], z) - under, 0)
    del small
    return {"z": z, "ground": ground, "outline": outline, "roof": roof, "work": work, "leafy": leafy, "wells_at": wells_at,
            "wells": wells, "rooms_at": rooms_at, "rooms": rooms, "labels": labels, "planes": planes, "body": body,
            "owner": owner, "above": above, "peak": peak, "inner": inner, "breaks": breaks, "total_m2": total, "px": px, "py": py}


def parapets(frame: Frame, ring: np.ndarray, s: dict) -> list[dict]:
    """For each side of the outline: how far its edge stands above the roof just inside, where, how much of it."""
    out = []
    z, roof = s["z"], s["roof"]
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        length = float(np.hypot(*(b - a)))
        if length < 1.5:
            continue
        along = (b - a) / length
        inward = np.array([-along[1], along[0]])
        t = np.arange(0.4, length - 0.3, CELL)
        rows = []
        for d in np.arange(-0.4, 3.1, CELL):
            q = np.round(frame.to_px(a + along * t[:, None] + inward * d)).astype(int)
            q[:, 0], q[:, 1] = np.clip(q[:, 0], 0, frame.cols - 1), np.clip(q[:, 1], 0, frame.rows - 1)
            v = z[q[:, 1], q[:, 0]].copy()
            if d > 0.2:
                v[~roof[q[:, 1], q[:, 0]] | s["rooms_at"][q[:, 1], q[:, 0]]] = np.nan
            rows.append(v)
        rows = np.array(rows)
        d = np.arange(-0.4, 3.1, CELL)
        with np.errstate(all="ignore"):
            import warnings
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                far = np.nanmedian(rows[(d > 1.4) & (d < 2.8)], 0)
                deep = np.nanmedian(rows[d > 2.2], 0)
        slope = (deep - far) / 0.9   # a pitched edge rises inward: carry it out to the edge
        level = far - np.nan_to_num(np.clip(slope, -1.5, 1.5)) * 1.5 * (np.abs(slope) > 0.15)
        edge = rows[(d > -0.3) & (d < 1.05)]
        rise = np.nanmax(np.where(np.isfinite(edge), edge, -1e3), 0) - level
        # The neighbour's own higher roof beyond a party wall is not a parapet: the rise must fall again outside
        # or be no thicker than a wall.
        beyond = z_at(frame, z, a + along * t[:, None] - inward * 1.4)
        wall = np.isfinite(rise) & (rise > 0.18) & (rise < 2.6) & ~(beyond > level + rise - 0.12)
        known = np.isfinite(rise)
        if known.sum() < 4:
            out.append({"side": i, "length_m": round(length, 2), "seen": 0.0})
            continue
        share = float(wall.sum()) / float(known.sum())
        out.append({"side": i, "length_m": round(length, 2), "seen": round(float(known.mean()), 2), "share": round(share, 2),
                    "height_m": round(float(np.median(rise[wall])), 2) if wall.any() else 0.0,
                    "hidden": round(float((np.isfinite(rise) & (beyond > level + 0.3)).mean()), 2)})
    return out


def z_at(frame: Frame, z: np.ndarray, p: np.ndarray) -> np.ndarray:
    q = np.round(frame.to_px(p)).astype(int)
    return z[np.clip(q[:, 1], 0, frame.rows - 1), np.clip(q[:, 0], 0, frame.cols - 1)]


def small_things(frame: Frame, h: dict, s: dict) -> list[dict]:
    """What stands on the roof: every connected part at least 0.16 m above the plane under it.

    A chimney, a vent and a plant box are told apart by size and height only; where those overlap the
    thing is a ``raised_box`` and its kind is left open."""
    keep = s["work"] & ~s["rooms_at"] & ~cv2.dilate(s["wells_at"].astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
    edge = keep & ~polygon_erode(s["outline"], EDGE_M)
    middle = keep & ~edge
    out = []
    up = middle & (s["above"] > SMALL_RISE_M)
    # Platforms are whole planes: panels on racks, plinths, big skylights. Their low side can be under the limit.
    for f in s["planes"]:
        if not f.get("platform"):
            continue
        part = cv2.morphologyEx((s["labels"] == f["label"]).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)) > 0
        part = cv2.dilate(part.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & keep & (s["above"] > 0.04)
        if part.sum() < 8:
            continue
        up &= ~(cv2.dilate(part.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0)
        box, over = box_of(part, frame), s["above"][part]
        big = box["area_m2"] >= 6
        out.append({"kind": "platform" if big else "raised_box", **box, "ring": outline_of(part, frame, 0.25),
                    "height_m": round(float(np.percentile(over, 85)), 2), "flatness_m": 0.1, "tilt_deg": round(f["pitch_deg"], 1),
                    "confidence": 0.7, "mask": part})
    near_break = cv2.dilate(s["breaks"].astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    near_edge = ~polygon_erode(s["outline"], EDGE_M + 0.25)
    near_room = cv2.dilate(s["rooms_at"].astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    level = 0.0
    # The edge band holds the parapet; only what stands clearly over it is a thing.
    if edge.any():
        rim = s["above"][edge]
        level = max(0.0, float(np.percentile(rim, 60)))
        up |= edge & (s["above"] > max(0.7, level + 0.6))
    for part in components(up, 1):
        px = int(part.sum())
        over = s["above"][part]
        tall = float(np.percentile(over, 85))
        area = px * CELL**2
        if px < 3 and float(s["peak"][part].max()) < 0.3:
            continue
        box = box_of(part, frame)
        narrow = min(box["size"])
        # Walls between levels and parapets round the outline break up into crumbs and strips. Only a compact
        # body that clearly tops the wall it stands at is taken for a thing there.
        compact = narrow >= 0.75 and box["fills"] > 0.6 and max(box["size"]) < 3 * narrow and px >= 8
        if near_break[part].mean() > 0.3 and not (compact and s["breaks"][part].mean() < 0.35):
            continue
        if near_edge[part].mean() > 0.5 and not (compact and tall > level + 0.7):
            continue
        if near_room[part].mean() > 0.4 and not compact:   # the wall of the room beside it
            continue
        if narrow <= 0.25 and max(box["size"]) >= 0.75 and tall < 0.5:
            continue
        if min(box["size"]) <= 0.6 and max(box["size"]) > 1.2 and (near_edge | near_break)[part].mean() > 0.35:
            continue
        owner = np.bincount(s["owner"][part]).argmax()
        host = next((f for f in s["body"] if f["label"] == owner), None)
        pitched = bool(host and host["pitch_deg"] > 12)
        thin = min(box["size"]) <= 0.55 and max(box["size"]) >= 2.0
        kind, sure = "raised_box", 0.6
        if thin and box["fills"] > 0.45:
            kind, sure = ("railing", 0.55) if 0.6 <= float(np.median(s["peak"][part])) <= 1.7 else ("duct", 0.4)
        elif area <= 0.45 and tall < 1.7:
            kind, sure = "vent", 0.6
        elif 0.3 <= area <= 3.0 and tall >= 0.8 and max(box["size"]) <= 2.8 and box["fills"] > 0.55 and (
                pitched or tall >= 1.1) and (cv2.dilate(part.astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool) & ~s["outline"]).any() | pitched:
            kind, sure = "chimney", 0.55
        elif pitched and area >= 1.5 and box["fills"] > 0.55:
            kind, sure = "dormer", 0.55
        elif area >= 6 and box["fills"] > 0.75 and float(np.std(over)) < 0.2:
            kind, sure = "platform", 0.65
        elif area > 2.0 and tall >= 0.55:
            kind, sure = "machinery", 0.5
        if px <= 2 or near_edge[part].mean() > 0.5:   # one or two cells, or hard by a wall: may be nothing
            sure = min(sure, 0.35)
        if kind == "duct":
            kind = "raised_box"
        out.append({"kind": kind, **box, "ring": outline_of(part, frame, 0.25) if area > 0.5 else None,
                    "height_m": round(tall, 2), "flatness_m": round(float(np.std(over)), 2), "confidence": sure,
                    "mask": part})
    return out


def polygon_erode(mask: np.ndarray, metres: float) -> np.ndarray:
    k = int(round(metres / CELL)) * 2 + 1
    return cv2.erode(mask.astype(np.uint8), np.ones((k, k), np.uint8), borderValue=0) > 0


def rails(frame: Frame, h: dict, s: dict) -> tuple[np.ndarray, list[dict]]:
    """Railings: thin lines of returns 0.7 to 1.5 m over the roof with the roof still seen beneath."""
    see_through = s["work"] & (s["peak"] > 0.65) & (s["peak"] < 1.7) & (h["top"] - h["low"] > 0.45) & (h["multi"] < 0.95)
    # Along the outline a parapet's broken cells look the same, so that band says nothing about railings.
    see_through &= ~(cv2.dilate(s["breaks"].astype(np.uint8), np.ones((5, 5), np.uint8)) > 0)
    see_through &= (s["above"] < 0.4) & polygon_erode(s["outline"], 0.6) & ~s["breaks"] & ~(cv2.dilate(s["rooms_at"].astype(np.uint8), np.ones((5, 5), np.uint8)) > 0)
    solid = cv2.morphologyEx(see_through.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0
    # The rim of a solid thing also stands over the roof: it is that thing's edge, not a railing.
    line = see_through & ~(cv2.dilate(solid.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0)
    out, at = [], np.zeros_like(line)
    for name, length in (("x", (1, 9)), ("y", (9, 1))):
        joined = cv2.morphologyEx(line.astype(np.uint8), cv2.MORPH_CLOSE, np.ones(length, np.uint8))
        runs = cv2.morphologyEx(joined, cv2.MORPH_OPEN, np.ones((1, 9) if name == "x" else (9, 1), np.uint8)) > 0
        for part in components(runs, 9):
            ys, xs = np.nonzero(part)
            across = (ys.max() - ys.min() + 1) if name == "x" else (xs.max() - xs.min() + 1)
            if across > 3 or line[part].mean() < 0.45:
                continue
            a = frame.to_m(np.array([xs.min() - 0.5 if name == "x" else xs.mean(), ys.mean() if name == "x" else ys.max() + 0.5]))
            b = frame.to_m(np.array([xs.max() + 0.5 if name == "x" else xs.mean(), ys.mean() if name == "x" else ys.min() - 0.5]))
            out.append({"from": np.round(a, 2).tolist(), "to": np.round(b, 2).tolist(),
                        "height_m": round(float(np.median(s["peak"][part & line])), 2), "seen": round(float(line[part].mean()), 2)})
            at |= part
    return at, out


def _turn(falls: float) -> str:
    """Which side a pitched plane faces, in the frame (street is -y)."""
    return ("right", "rear", "left", "front")[int(((falls + 45) % 360) // 90)]


def crumb(ring) -> bool:
    """A long thin winding shape is left over from a wall or a step, not a thing standing on the roof."""
    if ring is None or not len(ring):
        return False
    p = np.asarray(ring, float)
    q = np.roll(p, -1, 0)
    area = abs(float((p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1]).sum())) / 2
    return float(np.hypot(*(q - p).T).sum()) ** 2 / (4 * math.pi) > 4.5 * max(area, 0.1)


def describe(frame: Frame, h: dict, s: dict, ring: np.ndarray, walls: list[dict], things: list[dict]) -> dict:
    """The numbers a roof shape is told by (the names vocabulary.json uses)."""
    body = s["body"]
    # A pitched house with a low annex (a garage, a rear extension) is told by its house.
    slopes = [f for f in body if f["pitch_deg"] >= PITCHED_DEG]
    if slopes:
        eaves = float(np.average([f["z"] for f in slopes], weights=[f["area_m2"] for f in slopes])) - 3.2
        house = [f for f in body if f["z"] > eaves]
        if sum(f["area_m2"] for f in slopes if f["z"] > eaves) >= 0.5 * sum(f["area_m2"] for f in house) > 0.35 * sum(f["area_m2"] for f in body) / 2:
            annex, body = sum(f["area_m2"] for f in body) - sum(f["area_m2"] for f in house), house
        else:
            annex = 0.0
    else:
        annex = 0.0
    area = np.array([f["area_m2"] for f in body])
    total = float(area.sum())
    # What no plane explains but plainly slopes (small dormered or broken faces) counts as pitched, side unknown.
    loose = s["work"] & ~s["rooms_at"] & (s["labels"] == 0) & ~s["breaks"] & (np.abs(s["above"]) < 1.2)
    gx, gy, rough = local_planes(s["z"] - float(np.median(s["z"][s["work"]])))
    lost = float((loose & (np.hypot(gx, gy) > 0.3) & (np.hypot(gx, gy) < 2.5) & (rough < 0.35)).sum()) * CELL**2
    lost = lost if lost > 0.12 * total else 0.0
    total += lost
    share = area / total
    pitch = np.array([f["pitch_deg"] for f in body])
    d: dict = {"flat": float(share[pitch < FLAT_DEG].sum())}
    d["annex_m2"] = float(annex)
    d["pitched"] = float(share[pitch >= PITCHED_DEG].sum()) + lost / total
    d["steep"] = float(share[pitch >= STEEP_DEG].sum())
    main = body[int(area.argmax())]
    d["tilt"] = float(main["pitch_deg"]) if main["pitch_deg"] < PITCHED_DEG else 0.0
    d["facets"] = int((share > 0.04).sum())
    ys, xs = np.nonzero(s["outline"])
    wide, deep = (xs.max() - xs.min() + 1) * CELL, (ys.max() - ys.min() + 1) * CELL
    d["slenderness"] = max(wide, deep) / max(min(wide, deep), 0.1)
    # Levels of the flat parts
    flats = sorted((f for f in body if f["pitch_deg"] < FLAT_DEG and f["area_m2"] >= max(5.0, 0.1 * total)), key=lambda f: f["z"])
    levels: list[dict] = []
    for f in flats:
        if levels and f["z"] - levels[-1]["z"] < LEVEL_GAP_M:
            lv = levels[-1]
            lv["z"] = (lv["z"] * lv["area_m2"] + f["z"] * f["area_m2"]) / (lv["area_m2"] + f["area_m2"])
            lv["area_m2"] += f["area_m2"]
            lv["labels"].append(f["label"])
        else:
            levels.append({"z": f["z"], "area_m2": f["area_m2"], "labels": [f["label"]]})
    d["levels"] = max(1, len(levels))
    d["level_gap"] = float(levels[-1]["z"] - levels[-2]["z"]) if len(levels) > 1 else 0.0
    d["upper_share"] = float(levels[-1]["area_m2"] / total) if len(levels) > 1 else 1.0
    d["front_low"] = d["rear_low"] = d["side_low"] = 0
    if len(levels) > 1:
        top = np.isin(s["labels"], levels[-1]["labels"])
        rest = np.isin(s["labels"], [k for lv in levels[:-1] for k in lv["labels"]])
        ty, tx = (np.median(v) for v in np.nonzero(top))
        ry, rx = (np.median(v) for v in np.nonzero(rest))
        dy, dx = (ry - ty) / max(ys.max() - ys.min(), 1), (rx - tx) / max(xs.max() - xs.min(), 1)
        rows_, cols_ = np.nonzero(rest)
        lo_y, hi_y = np.percentile(np.nonzero(top)[0], [8, 92])
        ahead, behind = float((rows_ > hi_y).sum()) * CELL**2 / total, float((rows_ < lo_y).sum()) * CELL**2 / total
        if min(ahead, behind) > 0.1:   # the top floor stands back from both ends
            d["front_low"] = d["rear_low"] = 1
        elif abs(dx) > abs(dy) * 1.2:
            d["side_low"] = 1
        elif dy > 0:
            d["front_low"] = 1
        else:
            d["rear_low"] = 1
    # Pitched faces by the side they face
    faces = dict.fromkeys(("front", "rear", "left", "right"), 0.0)
    for f in body:
        if f["pitch_deg"] >= PITCHED_DEG:
            faces[_turn(f["falls"])] += f["area_m2"] / total
    d["face_front"], d["face_rear"], d["face_side"] = faces["front"], faces["rear"], faces["left"] + faces["right"]
    d["face_balance_side"] = min(faces["left"], faces["right"]) / max(faces["left"], faces["right"], 1e-6)
    side_axis = d["face_side"] >= d["face_front"] + d["face_rear"]
    ends = ("front", "rear") if side_axis else ("left", "right")
    tapered = plain = 0.0
    for f in body:
        if f["pitch_deg"] < PITCHED_DEG or _turn(f["falls"]) not in ends:
            continue
        part = s["labels"] == f["label"]
        rise = f["plane"][0] * s["px"][part] + f["plane"][1] * s["py"][part]
        lo, hi = np.percentile(rise, [25, 75])
        across = s["px"][part] if side_axis else s["py"][part]
        lower, upper = across[rise <= lo], across[rise >= hi]
        if np.ptp(upper) < 0.62 * np.ptp(lower):
            tapered += f["area_m2"]
        else:
            plain += f["area_m2"]
    d["hipness"] = tapered / (tapered + plain) if tapered + plain > 0.03 * total else 0.0
    d["ridges_cross"] = int(plain > 0.06 * total and d["pitched"] > 0.5)
    d["front_rise"] = _front_rise(s, body)
    pitched_at = np.isin(s["labels"], [f["label"] for f in body if f["pitch_deg"] >= PITCHED_DEG])
    flat_at = np.isin(s["labels"], [f["label"] for f in body if f["pitch_deg"] < FLAT_DEG])
    deep_in = polygon_erode(s["outline"], 3.0)
    d["pitched_behind"] = float((pitched_at & deep_in).sum() / max(int((s["work"] & deep_in).sum()), 1))
    middle = (ys.min() + ys.max()) / 2
    d["pitched_front_half"] = float(pitched_at[int(middle):].sum() / max(int(pitched_at.sum()), 1))
    if flat_at.any() and pitched_at.any():
        rim = _touch(flat_at, pitched_at)
        flat_mid = np.median(s["z"][flat_at])
        d["flat_is_top"] = int(rim.sum() > 8 and flat_mid > np.median(s["z"][pitched_at]) and (
            np.percentile(s["z"][pitched_at], 90) < flat_mid + 0.6))
    else:
        d["flat_is_top"] = 0
    # Strips along the sides: how much of each side has a pitched plane falling outward just inside it
    strips = {"front": [0.0, 0.0], "rear": [0.0, 0.0], "side": [0.0, 0.0]}
    steep_sides = 0
    steep_front = 0
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        length = float(np.hypot(*(b - a)))
        if length < 1.0:
            continue
        along = (b - a) / length
        inward = np.array([-along[1], along[0]])
        side = "front" if inward[1] > 0.7 else "rear" if inward[1] < -0.7 else "side"
        t = np.arange(0.4, length - 0.3, CELL)
        hit = np.zeros(t.size, bool)
        steep = np.zeros(t.size, bool)
        for off in (0.6, 1.1, 1.6):
            q = np.round(frame.to_px(a + along * t[:, None] + inward * off)).astype(int)
            lab = s["labels"][np.clip(q[:, 1], 0, frame.rows - 1), np.clip(q[:, 0], 0, frame.cols - 1)]
            for f in s["planes"]:
                if f["pitch_deg"] < 14:
                    continue
                away = -(math.cos(math.radians(f["falls"])) * inward[0] + math.sin(math.radians(f["falls"])) * inward[1])
                if away > 0.75:
                    hit |= lab == f["label"]
                    steep |= (lab == f["label"]) & (f["pitch_deg"] >= STEEP_DEG)
        strips[side][0] += float(hit.sum()) * CELL
        strips[side][1] += t.size * CELL
        if length > 3 and steep.mean() > 0.5:
            steep_sides += 1
            steep_front |= side == "front"
    for side, (got, whole) in strips.items():
        d[f"{side}_strip"] = got / whole if whole else 0.0
    d["mansard_sides"], d["mansard_front"] = steep_sides, int(steep_front)
    known = [w for w in walls if w.get("seen", 0) > 0.3]
    length = sum(w["length_m"] for w in known)
    d["parapet"] = sum(w["length_m"] * w.get("share", 0) for w in known) / length if length else 0.0
    front = [w for w in known if side_of(ring, w["side"]) == "front"]
    whole = sum(w["length_m"] for w in front)
    d["front_wall"] = sum(w["length_m"] * w["share"] for w in front if w.get("height_m", 0) > 0.9) / whole if whole else 0.0
    wells = [w for w in s["wells"] if not w["skylight"]]
    d["wells"] = len(wells)
    d["wells_enclosed"] = sum(w["enclosed"] for w in wells)
    d["well_share"] = sum(w["area_m2"] for w in wells) / max(float(s["outline"].sum()) * CELL**2, 1)
    d["rooms"] = sum(r["area_m2"] for r in s["rooms"]) / max(s["total_m2"], 1)
    d["dormers"] = sum(t["kind"] == "dormer" for t in things)
    d.update(_waves(s, pitched_at, side_axis))
    d.update(_curves(s))
    d["turret"] = _turrets(frame, s, ring)
    return {k: round(v, 3) if isinstance(v, float) else int(v) for k, v in d.items()}


def _front_rise(s: dict, body: list[dict]) -> float:
    """Across how much of the street side the roof climbs over the flat behind it for more than a wall's
    thickness: the tiled front of a Marina house, a small cross roof between the street and the flat."""
    flat = [f for f in body if f["pitch_deg"] < FLAT_DEG]
    if not flat:
        return 0.0
    main = max(flat, key=lambda f: f["area_m2"])
    a, b, c = main["plane"]
    over = np.where(s["work"] | s["roof"], s["z"] - (a * s["px"] + b * s["py"] + c), -9)
    ys, xs = np.nonzero(s["roof"])
    got = whole = 0
    for col in range(xs.min() + 2, xs.max() - 1):
        rows = np.nonzero(s["roof"][:, col])[0]
        if rows.size < 20:
            continue
        line = over[rows[-20]:rows[-1] + 1, col]   # the last five metres before the street
        whole += 1
        got += int((line > 0.35).sum() >= 5 and line.max() > 0.75 and line.max() < 4)
    return got / whole if whole else 0.0


def side_of(ring: np.ndarray, i: int) -> str:
    a, b = ring[i], ring[(i + 1) % len(ring)]
    along = (b - a) / max(float(np.hypot(*(b - a))), 1e-6)
    inward = np.array([-along[1], along[0]])
    return "front" if inward[1] > 0.7 else "rear" if inward[1] < -0.7 else "right" if inward[0] < 0 else "left"


def _waves(s: dict, pitched_at: np.ndarray, side_axis: bool) -> dict:
    """Valleys across the ridges: the mean height profile over the pitched part."""
    out = {"valleys_parallel": 0, "valley_centre": 0, "sawtooth": 0, "clerestory": 0}
    if pitched_at.sum() < 100:
        return out
    z = np.where(pitched_at, s["z"], np.nan)
    keep = np.isfinite(z).sum(0 if side_axis else 1)
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        line = np.nanmedian(z, 0 if side_axis else 1)
    line = line[keep > 0.3 * keep.max()]
    line = line[np.isfinite(line)]
    if line.size < 12:
        return out
    line = np.convolve(np.pad(line, 2, mode="edge"), np.ones(5) / 5, "valid")
    turns, way, last = [], 0, 0   # turning points with at least 0.6 m between them
    hi = lo = line[0]
    hi_at = lo_at = 0
    for i, v in enumerate(line):
        if v > hi:
            hi, hi_at = v, i
        if v < lo:
            lo, lo_at = v, i
        if way >= 0 and hi - v > 0.6:
            turns.append(("top", hi_at, hi))
            way, lo, lo_at = -1, v, i
            hi = v
        elif way <= 0 and v - lo > 0.6:
            turns.append(("low", lo_at, lo))
            way, hi, hi_at = 1, v, i
            lo = v
        last = i
    lows = [t for t in turns if t[0] == "low" and 0.12 * last < t[1] < 0.88 * last]
    tops = [t for t in turns if t[0] == "top" and 0.08 * last < t[1] < 0.92 * last]
    out["valleys_parallel"] = len(lows)
    if len(lows) == 1 and not tops and 0.25 * last < lows[0][1] < 0.75 * last:
        out["valley_centre"] = 1
        out["valleys_parallel"] = 0
    if len(lows) >= 2:
        jumps = np.abs(np.diff(line))
        out["sawtooth"] = int((jumps > 0.35).sum() >= len(lows))
    out["clerestory"] = int(len(turns) <= 2 and (np.abs(line[2:] - line[:-2]) > 0.8).sum() in range(1, 6))
    return out


def _curves(s: dict) -> dict:
    """Does a bow (vault) or a cone or dome explain the surface where flat planes do not?"""
    out = {"curved": 0.0, "radial": 0.0}
    at = s["work"] & ~s["rooms_at"]
    if at.sum() < 300:
        return out
    x, y, z = s["px"][at], s["py"][at], s["z"][at]
    pick = slice(None, None, max(1, x.size // 1500))
    x, y, z = x[pick], y[pick], z[pick] - np.median(z)
    if np.ptp(np.percentile(z, [3, 97])) < 0.8:
        return out
    one = np.ones_like(x)

    def explained(cols):
        a = np.column_stack(cols)
        w = np.ones_like(z)
        for _ in range(4):
            k = np.linalg.lstsq(a * w[:, None], z * w, rcond=None)[0]
            r = np.abs(z - a @ k)
            w = 1 / np.maximum(r, 0.06)
            w /= w.max()
        return k, float((r < 0.15).mean())

    for u in (x, y):
        k, fit = explained([one, x, y, u * u, u**4])
        bow = -(k[3] * (np.ptp(u) / 2) ** 2)
        three = len({f["label"] for f in s["body"] if f["area_m2"] > 0.05 * s["total_m2"]}) >= 3
        if fit > 0.7 and bow > 0.8 and three:
            out["curved"] = max(out["curved"], fit)
    wide, deep = np.ptp(x), np.ptp(y)
    if max(wide, deep) < 1.35 * min(wide, deep):
        r = np.hypot(x - (x.max() + x.min()) / 2, y - (y.max() + y.min()) / 2)
        k, fit = explained([one, r, r * r])
        if fit > 0.75 and np.polyval(k[::-1], 0) - np.polyval(k[::-1], r.max() * 0.9) > 1.2 and (
                len([f for f in s["body"] if f["area_m2"] > 0.05 * s["total_m2"]]) > 5):
            out["radial"] = fit
    return out


def _turrets(frame: Frame, s: dict, ring: np.ndarray) -> int:
    """Round raised heads (2 to 5 m across, at least 1.2 m over the roof) at a street corner of the outline."""
    up = s["roof"] & (np.where(np.isfinite(s["above"]), s["above"], 0) > 0.9)
    count = 0
    for part in components(up, int(3.0 / CELL**2)):
        box = box_of(part, frame)
        if not 2.0 <= box["size"][1] <= 5.5 or box["size"][0] > 1.35 * box["size"][1] or not 0.62 < box["fills"] < 0.88:
            continue
        at = np.array(box["at"])
        corner = min((float(np.hypot(*(at - p))) for p in ring if p[1] < 0), default=99)
        ys, xs = np.nonzero(part)
        r = np.hypot(xs - xs.mean(), ys - ys.mean())
        z = s["z"][part]
        cone = np.corrcoef(r, z)[0, 1] if r.std() > 0 else 0
        if corner < 3.5 and cone < -0.6:
            count += 1
    return count

"""The homes' inputs with windows, floors and garage doors as the houses stand in the Unreal city.

    python tools/interiors/home_inputs.py inputs.json envelopes.json out.json <tile.glb> ...

The squares the city was last exported as (tools/unreal/export_tiles.mjs) hold every pane of glass: a home's windows are read from there,
not reckoned again. ``envelopes.json`` (scripts/export_interior_envelopes.mjs) gives what glass does not tell: storeys, party walls,
balconies. The floor is the one the house was exported with (tools/unreal/house-floors.json): its front door stands on it.
"""
from __future__ import annotations

import json
import math
import struct
import subprocess
import sys
from itertools import pairwise
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

ROOT = Path(__file__).resolve().parents[2]
LOW = 2.35  # m: no storey is lower
OFF_WALL = 0.35  # m: how far from the outline a pane may be and still be that wall's
JOIN = 0.16  # m: panes of one window have a bar between them, no more


def panes(path) -> list[tuple]:
    """The upright faces of glass and garage doors: (kind, outward x, outward z, distance along it, u0, u1, low, high), the page's frame."""
    with open(path, "rb") as file:
        head = file.read(20)
        told = json.loads(file.read(struct.unpack("<I", head[12:16])[0]))
        raw = file.read(struct.unpack("<I", file.read(8)[:4])[0])

    def numbers(i):
        a = told["accessors"][i]
        view, kind, wide = told["bufferViews"][a["bufferView"]], {5126: "<f4", 5125: "<u4", 5123: "<u2"}[a["componentType"]], {"SCALAR": 1, "VEC3": 3}[a["type"]]
        return np.frombuffer(raw, kind, a["count"] * wide, view.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, wide)

    out = []
    for node in told["nodes"]:
        kind = (node.get("extras") or {}).get("surface", "")
        if "mesh" not in node or kind not in ("window", "garage"):
            continue
        for part in told["meshes"][node["mesh"]]["primitives"]:
            points = numbers(part["attributes"]["POSITION"]) + np.array(node.get("translation", [0, 0, 0]))
            tris = (numbers(part["indices"]) if "indices" in part else np.arange(len(points))).reshape(-1, 3)
            out += [(kind, *r) for r in faces(points, tris)]
    return out


def faces(points, tris) -> list[tuple]:
    """Upright flat pieces of a model, each as its rectangle."""
    _, same = np.unique(np.round(points * 500).astype(np.int64), axis=0, return_inverse=True)
    same = same.ravel()
    spot = np.zeros((same.max() + 1, 3))
    spot[same] = points
    tris = same[tris]
    normal = np.cross(spot[tris[:, 1]] - spot[tris[:, 0]], spot[tris[:, 2]] - spot[tris[:, 0]])
    size = np.linalg.norm(normal, axis=1)
    upright = (size > 1e-6) & (np.abs(normal[:, 1]) < 0.05 * size)
    tris, normal = tris[upright], normal[upright] / size[upright][:, None]
    if not len(tris):
        return []
    way, ids = np.round(np.arctan2(normal[:, 2], normal[:, 0]) * 20).astype(int), {}
    corner = np.array([ids.setdefault((a, w), len(ids)) for t, w in zip(tris, way, strict=True) for a in t]).reshape(-1, 3)
    links = coo_matrix((np.ones(2 * len(corner)), (np.r_[corner[:, 0], corner[:, 1]], np.r_[corner[:, 1], corner[:, 2]])), shape=(len(ids),) * 2)
    label = connected_components(links, directed=False)[1][corner[:, 0]]
    order = np.argsort(label, kind="stable")
    out = []
    for group in np.split(order, np.flatnonzero(np.diff(label[order])) + 1):
        q, (nx, _, nz) = spot[tris[group].ravel()], normal[group[0]]
        u = -q[:, 0] * nz + q[:, 2] * nx
        out.append((float(nx), float(nz), float((q[:, 0] * nx + q[:, 2] * nz).mean()), float(u.min()), float(u.max()), float(q[:, 1].min()), float(q[:, 1].max())))
    return out


def joined(rects: list[list[float]]) -> list[list[float]]:
    """Panes [u0, u1, low, high] of one window made one: beside or above each other with a bar between."""
    rects = [list(r) for r in rects]
    found = True
    while found:
        found = False
        for i, a in enumerate(rects):
            for b in rects[i + 1:]:
                over = min(a[1], b[1]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[2], b[2])
                level, plumb = abs(a[2] - b[2]) < 0.06 and abs(a[3] - b[3]) < 0.06, abs(a[0] - b[0]) < 0.06 and abs(a[1] - b[1]) < 0.06
                if (over[0] > 0.02 and over[1] > 0.02) or (level and over[0] > -JOIN) or (plumb and over[1] > -JOIN):
                    a[:] = [min(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), max(a[3], b[3])]
                    rects.remove(b)
                    found = True
                    break
            if found:
                break
    return sorted(rects)


def on_wall(a, b, out, seen) -> list[list[float]]:
    """The rectangles of ``seen`` (rows of ``faces``, from the home's origin, y north) in the wall from a to b that look ``out``."""
    length = math.dist(a, b)
    if length < 0.3 or not len(seen):
        return []
    ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
    nx, nz, off, u0, u1, low, high = seen.T
    ends = []
    for u in (u0, u1):
        x, y = nx * off - nz * u - a[0], -(nz * off + nx * u) - a[1]
        ends.append((x * ux + y * uy, x * out[0] + y * out[1]))
    facing = nx * out[0] - nz * out[1] > 0.99
    left, right = np.minimum(ends[0][0], ends[1][0]), np.maximum(ends[0][0], ends[1][0])
    middle = (left + right) / 2
    good = facing & (np.abs(ends[0][1]) < OFF_WALL) & (np.abs(ends[1][1]) < OFF_WALL) & (middle > 0) & (middle < length) & (right - left > 0.15) & (high - low > 0.15)
    return [[max(0.0, float(p)), min(length, float(q)), float(v), float(w)] for p, q, v, w in zip(left[good], right[good], low[good], high[good], strict=True)]


def storeys(windows: list[dict], top: float, count: int) -> list[float]:
    """How high each storey is: ``count`` alike where the windows agree, else the floors that run through the least glass.

    Every height a floor can be at is weighed: what glass it would cut, how far it makes its storey from the others, how high the sills
    stand over it. One storey more or less is allowed, at a price.
    """
    even = [top / count] * count
    if not windows or not crossed(windows, even):
        return even
    step, high = 0.05, max(top, max(w["v"] + w["h"] for w in windows) + 0.25)
    n = round(high / step)
    cut, sill = [0.0] * (n + 1), [0.0] * (n + 1)
    for k in range(n + 1):
        y = k * step
        for w in windows:
            low, head = w["v"], w["v"] + w["h"]
            if low - 0.03 < y < head + 0.03:
                cut[k] += w["w"]
            elif 0 < low - y < 0.45 and w["h"] > 1.0:
                sill[k] += w["w"] * (0.45 - low + y) / 0.45  # glass to the floor: seldom meant
    wide = sum(w["w"] for w in windows) or 1

    def glass(heights):
        return sum(w["w"] for w in crossed(windows, heights))

    best = None
    for storeys_ in range(max(1, count - 1), count + 2):
        mean = high / storeys_
        if mean < LOW:
            continue
        cost, back = [[math.inf] * (n + 1) for _ in range(storeys_ + 1)], [[0] * (n + 1) for _ in range(storeys_ + 1)]
        cost[0][0] = 0.0
        for s in range(1, storeys_ + 1):
            for k in range(n + 1):
                if s == storeys_ and k != n:
                    continue
                for h in range(round(LOW / step), min(k, round(6.0 / step)) + 1):
                    c = cost[s - 1][k - h] + (h * step - mean) ** 2 * 0.25
                    if c < cost[s][k]:
                        cost[s][k], back[s][k] = c, h
                if k != n:
                    cost[s][k] += (cut[k] * 30 + sill[k] * 3) / wide
        total = cost[storeys_][n] + abs(storeys_ - count) * 0.6
        if total < math.inf and (best is None or total < best[0]):
            k, made = n, []
            for s in range(storeys_, 0, -1):
                made.append(back[s][k] * step)
                k -= back[s][k]
            best = (total, made[::-1])
    return best[1] if best and (glass(best[1]) < glass(even) or min(even) < LOW) else even


def crossed(windows: list[dict], heights: list[float]) -> list[dict]:
    """The windows a floor or a ceiling would run through (not the cellar's, whose middle lies under the home's own floor)."""
    floors = [0.0]
    for h in heights:
        floors.append(floors[-1] + h)
    return [w for w in windows if w["v"] + w["h"] / 2 > 0 and not any(a - 0.02 < w["v"] and w["v"] + w["h"] < b - 0.02 for a, b in pairwise(floors))]


def drawn(home: dict, e: dict, floor: float, seen: dict) -> dict:
    """``home`` with its envelope as it stands: ``e`` from the page's rules, ``seen`` the faces near it by kind, from its origin."""
    ring = [tuple(p) for p in e["footprint"]["coordinates"][0]]
    ring = ring if math.dist(ring[0], ring[-1]) < 1e-6 else [*ring, ring[0]]
    turn = 1 if sum(p[0] * q[1] - q[0] * p[1] for p, q in pairwise(ring)) > 0 else -1
    common = {"grade": "as_drawn", "designed": True, "confidence": 0.25, "measured": False, "freshness": None, "corroboration_count": 0}
    windows, doors = [], []
    for n, (a, b) in enumerate(pairwise(ring)):
        length = math.dist(a, b)
        if length < 0.3:
            continue
        out = (turn * (b[1] - a[1]) / length, -turn * (b[0] - a[0]) / length)
        wall = {"edge": n, "a": list(a), "b": list(b), "normal": list(out)}
        for i, (p, q, low, high) in enumerate(joined(on_wall(a, b, out, seen["window"]))):
            windows.append({"u": p, "v": low - floor, "w": q - p, "h": high - low, "kind": "window", "id": f"{home['id']}:window:{n}:{i}", **wall, **common})
        for i, (p, q, low, high) in enumerate(joined(on_wall(a, b, out, seen["garage"]))):
            if q - p > 1.6:
                doors.append({"id": f"{home['id']}:garage:{n}:{i}", "u": p, "w": q - p, "v": low - floor, "h": high - low, "a": list(a), "b": list(b), "source_id": None, "basis": "as_drawn", **common})
    shift, count = e["floor_y_m"] - floor, len(e["storeys"])
    made = {**e, "windows": windows, "garages": doors, "balconies": [{**b, "elevation_m": b["elevation_m"] + shift} for b in e.get("balconies", [])],
            "storeys": [{"height_m": h} for h in storeys(windows, e["shell_top_y_m"] - floor, count)], "floor_y_m": floor}
    return {**home, "envelope": made, "height_m": round(e["shell_top_y_m"] - e["shell_base_y_m"], 3)}


def places(homes: dict) -> dict:
    """Where each home's origin is in the page's frame."""
    ask = (f"Promise.all([import('{ROOT}/server/live/district.mjs'),import('node:fs')]).then(([m,fs])=>{{const f=m.frameOf(JSON.parse(fs.readFileSync('{ROOT}/server/city/canon/marina.json'))"
           ".projection);console.log(JSON.stringify(Object.fromEntries(JSON.parse(fs.readFileSync(0)).map(([i,q])=>[i,f.fromLonLat(...q)]))))})")
    told = subprocess.run(["node", "-e", ask], input=json.dumps([[i, h["origin_lon_lat"]] for i, h in homes.items()]), capture_output=True, text=True, check=True)
    return json.loads(told.stdout)


def main() -> None:
    homes, rules = json.loads(Path(sys.argv[1]).read_text()), json.loads(Path(sys.argv[2]).read_text())["buildings"]
    floors = json.loads((ROOT / "tools/unreal/house-floors.json").read_text())["floors"]
    with Pool(3) as pool:
        every = [r for got in pool.map(panes, sys.argv[4:], chunksize=1) for r in got]
    at, seen = places(homes), {k: np.array([r[1:] for r in every if r[0] == k]) for k in ("window", "garage")}
    spot = {k: (a[:, 0] * a[:, 2] - a[:, 1] * (a[:, 3] + a[:, 4]) / 2, a[:, 1] * a[:, 2] + a[:, 0] * (a[:, 3] + a[:, 4]) / 2) for k, a in seen.items()}
    out, without = {}, []
    for i, home in homes.items():
        e = rules.get(home["id"])
        if not home.get("envelope") or not e or i not in floors:
            out[i] = home
            without.append(i) if home.get("envelope") else None
            continue
        x, z = at[i]
        near = {}
        for k, a in seen.items():
            a = a[np.hypot(spot[k][0] - x, spot[k][1] - z) < 90].copy()
            a[:, 2] -= a[:, 0] * x + a[:, 1] * z
            a[:, 3:5] -= (-a[:, 1] * x + a[:, 0] * z)[:, None]
            near[k] = a
        out[i] = drawn(home, e, floors[i], near)
        if not out[i]["envelope"]["windows"]:  # nobody lives without a window: its door stays shut
            out[i] = {**out[i], "envelope": None, "refused": "no window"}
    Path(sys.argv[3]).write_text(json.dumps(out))
    print(f"{len(out)} homes, {sum(len(h['envelope']['windows']) for h in out.values() if h.get('envelope'))} windows; as they were: {without}")


if __name__ == "__main__":
    main()

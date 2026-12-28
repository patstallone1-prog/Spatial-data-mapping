#!/usr/bin/env python3
"""Holes in an export's pavement found and filled (docs/190-triangles-and-gutter-strip.md).

Where two walks go round a corner by different rules a piece between them may be laid by neither: the bare base shows
a foot down, closed in by pavement on every side. This looks for such places in the finished tiles from above and
writes the triangles that close them, a hair under the pavement round about and running in under its edge;
``recut_squares.mjs`` lays them in the walk's own mesh and gives them its squares.

    python3 tools/unreal/pavement_holes.py <export dir> <fills.json>

Only base layers laid under a walk or a road count as a hole. Soil with nothing over it is a bed and stays.
"""
from __future__ import annotations

import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

CELL_M = 0.05
LEAST_M2, MOST_M2 = 0.08, 25.0
#: How much of a hole's edge has to be pavement.
ROUND_IT = 0.85
WALK = {"walk", "walk_narrow", "kerb", "tactile_warning", "plaza"}
#: What shows through a hole: laid under something, never meant to be seen between two walks.
BASE = {"road", "road_edge_underlay", "parking_lot", "inferred:asphalt", "walk_underlay", "walk_fill_underlay", "island_underlay"}
#: Lies on the ground or stands in it: says nothing of what the ground is.
LOOSE = ("marking", "crossing", "bike", "furniture", "waterworks:storm", "waterworks:sewer", "bus", "terrain")
QUAD, UNDER_EDGE_M, SINK_M = 4, 0.25, 0.004


def surfaces(path: Path):
    """[(surface, triangles as (n, 3, 3) metres)] of a tile."""
    raw = path.read_bytes()
    size = struct.unpack("<I", raw[12:16])[0]
    doc, start = json.loads(raw[20:20 + size]), 28 + size

    def read(i):
        a = doc["accessors"][i]
        width, kind = {"SCALAR": 1, "VEC3": 3}[a["type"]], {5126: "<f4", 5125: "<u4", 5123: "<u2"}[a["componentType"]]
        at = start + doc["bufferViews"][a["bufferView"]].get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(raw, kind, a["count"] * width, at).reshape(-1, width)

    for node in doc["nodes"]:
        if "mesh" not in node:
            continue
        name = str((node.get("extras") or {}).get("surface", "")).replace(":geometry", "").split("|")[0]
        for part in doc["meshes"][node["mesh"]]["primitives"]:
            yield name, read(part["attributes"]["POSITION"]).astype(float)[read(part["indices"]).ravel().astype(int)].reshape(-1, 3, 3)


def heights(triangles: np.ndarray, points: np.ndarray) -> np.ndarray:
    """The highest of the triangles over each (x, z); nan where there is none."""
    out = np.full(len(points), np.nan)
    if not len(triangles):
        return out
    a, b, c = triangles[:, 0], triangles[:, 1], triangles[:, 2]
    det = (b[:, 2] - c[:, 2]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 2] - c[:, 2])
    flat = np.abs(det) > 1e-9
    a, b, c, det = a[flat], b[flat], c[flat], det[flat]
    for i, (x, z) in enumerate(points):
        u = ((b[:, 2] - c[:, 2]) * (x - c[:, 0]) + (c[:, 0] - b[:, 0]) * (z - c[:, 2])) / det
        v = ((c[:, 2] - a[:, 2]) * (x - c[:, 0]) + (a[:, 0] - c[:, 0]) * (z - c[:, 2])) / det
        on = (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6)
        if on.any():
            out[i] = (u * a[:, 1] + v * b[:, 1] + (1 - u - v) * c[:, 1])[on].max()
    return out


def near(triangles: np.ndarray, x0, z0, x1, z1) -> np.ndarray:
    lo, hi = triangles.min(axis=1), triangles.max(axis=1)
    return triangles[(lo[:, 0] < x1) & (hi[:, 0] > x0) & (lo[:, 2] < z1) & (hi[:, 2] > z0)]


def fills(tile: dict, path: Path, closed: list[dict] | None = None) -> list[dict]:
    """[{ at, m2, triangles }] for each hole of a tile; ``closed``: what was found before, taken as laid."""
    x0, z0, n = tile["x0"], tile["z0"], round((tile["x1"] - tile["x0"]) / CELL_M)
    pictures = {True: Image.new("1", (n, n)), False: Image.new("1", (n, n))}
    pens = {k: ImageDraw.Draw(v) for k, v in pictures.items()}
    tops, bases, soil = [], [], []
    laid = [("walk", np.array(h["triangles"], float)) for h in closed or []]
    for name, triangles in [*surfaces(path), *laid]:
        if name == "terrain":
            soil.append(triangles)
        if name in BASE:
            bases.append(triangles)
        if name in BASE or name.startswith(LOOSE):
            continue
        if name in WALK:
            tops.append(triangles)
        flat = ((triangles[:, :, [0, 2]] - [x0, z0]) / CELL_M).reshape(-1, 6)
        area = (flat[:, 2] - flat[:, 0]) * (flat[:, 5] - flat[:, 1]) - (flat[:, 4] - flat[:, 0]) * (flat[:, 3] - flat[:, 1])
        for corners in flat[np.abs(area) > 1e-3].tolist():
            pens[name in WALK].polygon(corners, fill=1)
    if not tops or not bases:
        return []
    walk = np.array(pictures[True])
    parts, _ = ndimage.label(~(walk | np.array(pictures[False])))
    tops, bases, soil = np.concatenate(tops), np.concatenate(bases), np.concatenate(soil) if soil else np.zeros((0, 3, 3))
    found = []
    for i, box in enumerate(ndimage.find_objects(parts), 1):
        if any(s.start == 0 or s.stop == n for s in box):
            continue
        m2 = float((parts[box] == i).sum()) * CELL_M ** 2
        if not LEAST_M2 <= m2 <= MOST_M2:
            continue
        rim = round(0.6 / CELL_M)
        box = tuple(slice(max(0, s.start - rim), min(n, s.stop + rim)) for s in box)
        hole = parts[box] == i
        edge = ndimage.binary_dilation(hole, iterations=2) & ~hole
        if walk[box][edge].mean() < ROUND_IT:
            continue
        left, top = x0 + box[1].start * CELL_M, z0 + box[0].start * CELL_M
        reach = (left, top, left + hole.shape[1] * CELL_M, top + hole.shape[0] * CELL_M)
        inside = np.argwhere(hole)[:: max(1, int(hole.sum()) // 40)]
        spots = np.column_stack([left + (inside[:, 1] + 0.5) * CELL_M, top + (inside[:, 0] + 0.5) * CELL_M])
        base, ground = heights(near(bases, *reach), spots), heights(near(soil, *reach), spots)
        if np.mean(np.nan_to_num(base, nan=-1e9) > np.nan_to_num(ground, nan=-1e8)) < 0.5:
            continue        # soil: a bed
        # The pavement's own height round it, each point of the fill by the nearest of those.
        ring = np.argwhere(ndimage.binary_dilation(hole, iterations=round(0.4 / CELL_M)) & ~ndimage.binary_dilation(hole, iterations=round(0.1 / CELL_M)) & walk[box])
        places = np.column_stack([left + (ring[:, 1] + 0.5) * CELL_M, top + (ring[:, 0] + 0.5) * CELL_M])
        rise = heights(near(tops, *reach), places)
        places, rise = places[~np.isnan(rise)], rise[~np.isnan(rise)]
        if len(rise) < 4:
            continue

        def level(x, z, places=places, rise=rise):
            weight = 1 / (np.hypot(places[:, 0] - x, places[:, 1] - z) + 0.02) ** 3
            return float((weight * rise).sum() / weight.sum()) - SINK_M

        wide = ndimage.binary_dilation(hole, iterations=round(UNDER_EDGE_M / CELL_M))
        triangles, known = [], {}

        def corner(j, k, known=known, left=left, top=top, level=level):
            if (j, k) not in known:
                x, z = left + k * CELL_M, top + j * CELL_M
                known[(j, k)] = [round(x, 4), round(level(x, z), 4), round(z, 4)]
            return known[(j, k)]

        for j in range(0, wide.shape[0], QUAD):
            for k in range(0, wide.shape[1], QUAD):
                if wide[j:j + QUAD, k:k + QUAD].any():
                    a, b, c, d = corner(j, k), corner(j + QUAD, k), corner(j + QUAD, k + QUAD), corner(j, k + QUAD)
                    triangles += [[a, b, c], [a, c, d]]
        found.append({"at": [round(float(v), 2) for v in spots.mean(axis=0)], "m2": round(m2, 2), "triangles": triangles})
    return found


def main() -> None:
    export, out = Path(sys.argv[1]), Path(sys.argv[2])
    said = {}
    for tile in json.loads((export / "manifest.json").read_text())["tiles"]:
        got = fills(tile, export / tile["file"])
        left = fills(tile, export / tile["file"], got) if got else []
        if left:
            print(f"{tile['ix']}:{tile['iz']} still open", [(h["at"], h["m2"]) for h in left])
        if got:
            said[f"{tile['ix']}:{tile['iz']}"] = got
            print(f"{tile['ix']}:{tile['iz']}", len(got), "holes", round(sum(h["m2"] for h in got), 1), "m2", [h["at"] for h in got][:6])
    out.write_text(json.dumps(said))
    print(sum(len(v) for v in said.values()), "holes in", len(said), "tiles")


if __name__ == "__main__":
    main()

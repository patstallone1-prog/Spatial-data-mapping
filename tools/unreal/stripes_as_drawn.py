"""The stripes of every crossing as they are painted in Unreal, in one file for the living city.

A person crosses a street only where stripes are under their way (the owner, 2 January 2027), and what
counts is the paint itself, not where a plan says a crosswalk ought to be. So the file is made from the
tiles that were laid into Unreal's map: every triangle of a crossing's paint, its picture looked at
(the bars of a ladder, the two lines of a plain crossing), its color read.

What is kept is a grid of CELL_M over each 250 m square. A cell is set where a crossing is painted,
the asphalt between two bars or between the two lines with it: whoever walks there has stripes under
them. The bumpy pads at the corners are another surface and another yellow (``colors``), and never in it.

    python tools/unreal/stripes_as_drawn.py <export's tiles/*.glb ...> [--out server/live/stripes.json.gz]
"""

from __future__ import annotations

import base64
import gzip
import io
import json
import re
import struct
import sys
from pathlib import Path

import numpy as np

SCHEMA = "kerbside.live_stripes/1"
OUT = Path(__file__).resolve().parents[2] / "server/live/stripes.json.gz"
SQUARE_M = 250
CELL_M = 0.25
N = round(SQUARE_M / CELL_M)
#: The surfaces that are a crossing's stripes, and the one that is its pads.
STRIPES, PADS = {"crossing", "crossing_edges"}, {"tactile_warning"}
#: A cell counts as striped only with paint this near (m): a ladder's bars are 1.2 m apart, the two
#: lines of a plain crossing up to 4.6 m, so its middle is 2.3 m from either.
PAINT_NEAR_M = {"crossing": 1.25, "crossing_edges": 2.6}


def load(path):
    """A .glb's json and its bytes."""
    with open(path, "rb") as f:
        f.read(12)
        n, _ = struct.unpack("<II", f.read(8))
        doc = json.loads(f.read(n))
        n, _ = struct.unpack("<II", f.read(8))
        return doc, f.read(n)


def accessor(doc, data, i):
    a = doc["accessors"][i]
    v = doc["bufferViews"][a["bufferView"]]
    kind = np.dtype({5126: "<f4", 5125: "<u4", 5123: "<u2", 5121: "u1"}[a["componentType"]])
    n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    start, step = v.get("byteOffset", 0) + a.get("byteOffset", 0), v.get("byteStride") or n * kind.itemsize
    raw = np.frombuffer(data, "u1", step * (a["count"] - 1) + n * kind.itemsize, start)
    if step == n * kind.itemsize:
        return raw.view(kind).reshape(-1, n)
    rows = np.lib.stride_tricks.as_strided(raw, (a["count"], n * kind.itemsize), (step, 1))
    return np.ascontiguousarray(rows).view(kind).reshape(-1, n)


def surfaces(path, wanted):
    """(surface, triangles' corners, their uv, the paint's color 0..1, the picture's alpha) in a tile."""
    from PIL import Image

    doc, data = load(path)
    pictures = {}
    for node in doc["nodes"]:
        name = (node.get("extras") or {}).get("surface", node.get("name", "")).split("@")[0].split(":geometry")[0]
        if "mesh" not in node or name not in wanted:
            continue
        for p in doc["meshes"][node["mesh"]]["primitives"]:
            at = p["attributes"]
            pos = accessor(doc, data, at["POSITION"]).astype(float)
            uv = accessor(doc, data, at["TEXCOORD_0"]).astype(float)
            idx = accessor(doc, data, p["indices"]).ravel().astype(int) if "indices" in p else np.arange(len(pos))
            key = ((node.get("extras") or {}).get("material_key") or "").split("|")
            hexed = next((k for k in key if re.fullmatch(r"[0-9a-f]{6}", k)), "ffffff")
            tex = (doc["materials"][p["material"]].get("pbrMetallicRoughness") or {}).get("baseColorTexture")
            alpha = None
            if tex is not None:
                src = doc["textures"][tex["index"]]["source"]
                if src not in pictures:
                    v = doc["bufferViews"][doc["images"][src]["bufferView"]]
                    raw = data[v.get("byteOffset", 0) : v.get("byteOffset", 0) + v["byteLength"]]
                    pictures[src] = np.asarray(Image.open(io.BytesIO(raw)).convert("RGBA"))
                alpha = pictures[src]
            yield name, pos[idx].reshape(-1, 3, 3), uv[idx].reshape(-1, 3, 2), "#" + hexed, alpha


def cells(tri, uv, alpha, x0, z0, cell=CELL_M, n=N):
    """The cells whose middle is in a triangle, and which of them are paint (the picture is there)."""
    box, paint = np.zeros((n, n), bool), np.zeros((n, n), bool)
    flat = (tri[:, :, [0, 2]] - [x0, z0]) / cell - 0.5
    for t, w in zip(flat, uv, strict=True):
        lo, hi = np.maximum(np.ceil(t.min(0) - 1e-9), 0).astype(int), np.minimum(np.floor(t.max(0) + 1e-9), n - 1).astype(int)
        if (hi < lo).any():
            continue
        (ax, az), (bx, bz), (cx, cz) = t
        det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz)
        if abs(det) < 1e-9:
            continue
        gx, gz = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
        p = ((bz - cz) * (gx - cx) + (cx - bx) * (gz - cz)) / det
        q = ((cz - az) * (gx - cx) + (ax - cx) * (gz - cz)) / det
        inside = (p >= -1e-6) & (q >= -1e-6) & (p + q <= 1 + 1e-6)
        if not inside.any():
            continue
        px, pz = gx[inside], gz[inside]
        box[pz, px] = True
        if alpha is None:
            paint[pz, px] = True
            continue
        at = p[inside][:, None] * w[0] + q[inside][:, None] * w[1] + (1 - p[inside] - q[inside])[:, None] * w[2]
        h, wide = alpha.shape[:2]
        u, v = np.floor((at[:, 0] % 1) * wide).astype(int) % wide, np.floor(np.clip(at[:, 1], 0, 0.9999) * h).astype(int)
        paint[pz, px] |= alpha[v, u, 3] > 127
    return box, paint


def near(mask, m, cell=CELL_M):
    """``mask`` grown by ``m`` metres all round."""
    r = int(np.ceil(m / cell))
    out = np.zeros_like(mask)
    for dz in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dx * dx + dz * dz > r * r:
                continue
            h, w = mask.shape
            out[max(0, dz) : h + min(0, dz), max(0, dx) : w + min(0, dx)] |= mask[max(0, -dz) : h + min(0, -dz), max(0, -dx) : w + min(0, -dx)]
    return out


def read(paths):
    """Each square's grid (0 none, 1.. the color's number in ``colors``), and the colors."""
    grids, colors, pads = {}, [], set()
    for path in paths:
        i, j = (int(v) for v in re.search(r"tile_(-?\d+)_(-?\d+)\.glb$", str(path)).groups())
        grid = np.zeros((N, N), np.uint8)
        for name, tri, uv, color, picture in surfaces(path, STRIPES | PADS):
            if name in PADS:
                if picture is not None:
                    pads.add("#%02x%02x%02x" % tuple(int(round(v)) for v in picture[:, :, :3].reshape(-1, 3).mean(0)))
                continue
            if color not in colors:
                colors.append(color)
            box, paint = cells(tri, uv, picture, i * SQUARE_M, j * SQUARE_M)
            grid[box & near(paint, PAINT_NEAR_M[name])] = colors.index(color) + 1
        grids[f"{i}:{j}"] = grid
    return grids, colors, sorted(pads)


def packed(grids, colors, pads):
    """The file: of each square with any paint a bitmap per color, lowest bit first, row by row."""
    names = {"#ffffff": "white", "#ffd937": "yellow"}
    squares = {}
    for key in sorted(grids):
        layers = {c: np.packbits(grids[key] == k + 1, bitorder="little") for k, c in enumerate(colors) if (grids[key] == k + 1).any()}
        squares[key] = {c: base64.b64encode(b.tobytes()).decode() for c, b in layers.items()}
    doc = {
        "schema": SCHEMA,
        "about": "Where a crossing's stripes are painted in Unreal's map, from the tiles laid into it (tools/unreal/stripes_as_drawn.py); read by server/live/stripes.mjs.",
        "square_m": SQUARE_M, "cell_m": CELL_M, "n": N,
        "colors": {"stripes": {c: names.get(c, c) for c in colors}, "pads": pads},
        "squares": squares,
    }
    return gzip.compress(json.dumps(doc, separators=(",", ":")).encode(), 9, mtime=0)


def main(argv):
    out = Path(argv[argv.index("--out") + 1]) if "--out" in argv else OUT
    paths = [a for a in argv if a.endswith(".glb")]
    if not paths:
        sys.exit(__doc__)
    grids, colors, pads = read(paths)
    out.write_bytes(packed(grids, colors, pads))
    for k, c in enumerate(colors):
        print(f"{c}: {sum(int((g == k + 1).sum()) for g in grids.values()) * CELL_M**2:.0f} m2")
    print(f"pads {pads}; {len(grids)} squares, {sum(1 for g in grids.values() if g.any())} with stripes; {out} {out.stat().st_size / 1e3:.0f} kB")


if __name__ == "__main__":
    main(sys.argv[1:])

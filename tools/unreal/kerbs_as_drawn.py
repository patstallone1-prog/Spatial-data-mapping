"""The live city's kerbs (server/live/ground) moved to where the exported ground draws them.

A few street corners are built out over the road after the page's own kerb line is worked out, so
that line runs up to 2 m inside the drawn walk there and a car parked by it stands on the walk. Each
kerb point that lies on drawn walk with drawn road in front of it goes to the walk's edge, and what
is walk there is no longer road. Where the walk runs on in front of a kerb point (over an alley's
mouth, or where a loading bay was filled in) there is no kerb: nobody parks there, as at a driveway.

    python tools/unreal/kerbs_as_drawn.py <export's tiles/*.glb ...> [--ground <file>] [--write]
"""

from __future__ import annotations

import base64
import gzip
import json
import sys
from pathlib import Path

import numpy as np

GROUND = Path(__file__).resolve().parents[2] / "server/live/ground/marina.json.gz"
WALK = {"walk", "kerb", "tactile_warning", "tree_pit"}
ROAD = {"road", "crossing", "bike_lane", "parking_bays"}
CELL_M = 0.1
REACH_M = 3.0
LEAST_M = 0.25      # (less than this is the kerb's own width and the raster's)
FACE_M = 1.6        # a moved kerb's direction is taken from the moved points this near


def raster(tiles, box, surfaces):
    """What is drawn over ``box``: walk and road, each a grid of CELL_M."""
    from PIL import Image, ImageDraw

    x0, z0, x1, z1 = box
    size = (round((x1 - x0) / CELL_M), round((z1 - z0) / CELL_M))
    images = {name: Image.new("1", size) for name in ("walk", "road")}
    pens = {name: ImageDraw.Draw(im) for name, im in images.items()}
    for tile in tiles:
        for kind, q in surfaces(tile):
            name = "walk" if kind in WALK else "road" if kind in ROAD else None
            if name is None:
                continue
            for t in (np.asarray(q, float)[:, :, [0, 2]] - [x0, z0]) / CELL_M:
                pens[name].polygon([tuple(p) for p in t], fill=1)
    return {name: np.asarray(im) for name, im in images.items()}


def moved(at, face, drawn, box):
    """Each point's way out to the drawn walk's edge (m), 0 where it stays; and which have walk before them."""
    x0, z0, _, _ = box
    h, w = drawn["walk"].shape
    n = np.stack([np.cos(face), np.sin(face)], 1)

    def look(grid, d):
        p = np.floor((at + n * d - [x0, z0]) / CELL_M).astype(int)
        inside = (p[:, 0] >= 0) & (p[:, 0] < w) & (p[:, 1] >= 0) & (p[:, 1] < h)
        out = np.zeros(len(at), bool)
        out[inside] = grid[p[inside, 1], p[inside, 0]]
        return out

    still = look(drawn["walk"], 0.0) & look(drawn["walk"], 0.3)      # (the walk is on the normal's side)
    far = np.zeros(len(at))
    for d in np.arange(CELL_M, REACH_M + 1e-6, CELL_M / 2):
        here = look(drawn["walk"], -d)
        edge = still & ~here
        out = edge & look(drawn["road"], -d - 0.3) & ~look(drawn["walk"], -d - 0.3)
        far[out] = d - CELL_M / 2
        still &= here
    far[far < LEAST_M] = 0
    paved = (far == 0) & look(drawn["walk"], 0.0) & look(drawn["walk"], -0.5) & look(drawn["walk"], -1.0)
    return far, paved


def turned(at, face, far):
    """The moved points' normals, square to the line they now make; the others' as they were."""
    out = face.copy()
    n = np.stack([np.cos(face), np.sin(face)], 1)
    new = at - n * far[:, None]
    for i in np.flatnonzero(far):
        near = (np.hypot(*(new - new[i]).T) < FACE_M) & (n @ n[i] > 0.7)
        p = new[near] - new[near].mean(0)
        if near.sum() < 4:
            continue
        _, spread, along = np.linalg.svd(p, full_matrices=False)
        if spread[1] > 0.3 * spread[0]:
            continue
        m = np.array([-along[0][1], along[0][0]])
        m = m if m @ n[i] > 0 else -m
        if m @ n[i] > 0.8:
            out[i] = np.arctan2(m[1], m[0])
    return new, out


def corrected(doc, drawn):
    """``doc`` (the ground file) with its kerbs and road as ``drawn``, and what was changed."""
    box, r = doc["box"], doc["road_m"]
    raw = {k: np.frombuffer(base64.b64decode(doc[k]), t) for k, t in (("kerb_at", "<i4"), ("kerb_face", "<i2"), ("road", "u1"))}
    at = raw["kerb_at"].reshape(-1, 2) / 100 + box[:2]
    face = raw["kerb_face"] / 1e4
    far, paved = moved(at, face, drawn, box)
    why = np.frombuffer(base64.b64decode(doc["kerb_why"]), "u1").copy()
    paved &= why == 0
    why[paved] = doc["reasons"].index("driveway")
    new, turn = turned(at, face, far)
    bits = np.unpackbits(raw["road"], bitorder="little")
    grid = bits[: doc["w"] * doc["h"]].reshape(doc["h"], doc["w"])       # (a view: writes go to bits)
    gone = 0
    for i in np.flatnonzero(far):
        a, b = (np.floor((np.minimum(at[i], new[i]) - box[:2]) / r).astype(int) - 1, np.floor((np.maximum(at[i], new[i]) - box[:2]) / r).astype(int) + 2)
        for z in range(max(0, a[1]), min(doc["h"], b[1])):
            for x in range(max(0, a[0]), min(doc["w"], b[0])):
                p, q = int((z + 0.5) * r / CELL_M), int((x + 0.5) * r / CELL_M)
                if grid[z, x] and drawn["walk"][p, q]:
                    grid[z, x] = 0
                    gone += 1
    k = far > 0
    kerb_at, kerb_face = raw["kerb_at"].reshape(-1, 2).copy(), raw["kerb_face"].copy()
    kerb_at[k] = np.round((new[k] - box[:2]) * 100)
    kerb_face[k] = np.round(turn[k] * 1e4)
    pack = lambda a: base64.b64encode(a.tobytes()).decode()  # noqa: E731
    out = {**doc, "kerb_at": pack(kerb_at), "kerb_face": pack(kerb_face), "road": pack(np.packbits(bits, bitorder="little")), "kerb_why": pack(why), "kerbs_as_drawn": True}
    return out, {"moved": int(k.sum()), "of": len(at), "walk_before_it": int(paved.sum()), "furthest_m": round(float(far.max(initial=0)), 2), "road_gone_m2": round(gone * r * r, 1),
                 "where": at[k], "far": far[k]}


def main(argv):
    from pavement_holes import surfaces

    write = "--write" in argv
    argv = [a for a in argv if a != "--write"]
    path = GROUND
    if "--ground" in argv:
        i = argv.index("--ground")
        path = Path(argv[i + 1])
        del argv[i:i + 2]
    doc = json.loads(gzip.decompress(path.read_bytes()))
    out, said = corrected(doc, raster([Path(a) for a in argv], doc["box"], surfaces))
    spots: dict = {}
    for (x, z), d in zip(said.pop("where"), said.pop("far"), strict=True):
        key = (int(x // 25 * 25), int(z // 25 * 25))
        spots[key] = max(spots.get(key, 0), round(float(d), 2))
    print(json.dumps(said), len(spots), "places:", spots)
    if write:
        path.write_bytes(gzip.compress(json.dumps(out, separators=(",", ":"), ensure_ascii=False).encode(), mtime=0))
        print("wrote", path)


if __name__ == "__main__":
    main(sys.argv[1:])

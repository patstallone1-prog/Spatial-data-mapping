"""Every place a street turns, measured along the road's own edge (docs/183).

    edge_audit.py <shapes folder> <roads.json> [--out rows.json] [--jobs 3] [--drawn <shapes folder>]

corner_audit.py measures from a corner's two old kerb lines and so skips a bend, a fork or a corner without them. This one
asks nothing of the kerbs: ``roads.json`` (tools/dev/trial_roads.mjs) says where the road is, and in a circle of 8 m about
every corner the page knows it counts, 5 cm a picture point:
  out    walk or kerb standing in the road, more than 20 cm from its edge (m2); medians and refuges are not counted
  pit    bare ground or low fill within 1.7 m behind the edge (m2), where there is a walk
  gap    walk meeting the road at a drop of more than 4 cm with no kerb between (m)
  pads   warning pads standing in the road, more than 40 cm from its edge (m2)
  step   jumps of 4.5 to 40 cm in 5 inside the walk (m)

``--drawn``: the ground as the page drew it before. Where roads.json is a copy taken off that drawing it may be wrong, and
a fault found there the copy's own: ``copy`` is how much of the road as drawn lies outside it, or of it where no road is
drawn, within 8 m (m2). A faulty place over COPY_M2 is counted apart, as one to be looked at on the page itself.
"""
from __future__ import annotations

import argparse, gzip, json, math, sys
from collections import Counter
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

from tools.dev import corner_audit as A

LIMITS = {"pads": 0.1, "out": 0.15, "pit": 0.2, "gap": 0.4, "step": 0.6}
PX, HALF, REACH = A.PX, A.HALF, 8.0
COPY_M2 = 0.75


class Roads:
    """The road as drawn, asked for a picture of a place."""

    def __init__(self, path: Path):
        d = json.loads(path.read_text())
        self.lines = [np.array(r, float) for r in d["roads"] if len(r) > 1]
        self.nodes = [n for n in d["nodes"]]
        self.rings = [[np.array(r, float) for r in poly] for poly in d["rings"]]
        self.bulbs = [np.array(r, float) for r in d.get("bulb_rings", [])]
        self.boxes = [(l[:, 0].min() - l[:, 2].max(), l[:, 1].min() - l[:, 2].max(), l[:, 0].max() + l[:, 2].max(), l[:, 1].max() + l[:, 2].max()) for l in self.lines]
        self.ring_boxes = [(p[0][:, 0].min(), p[0][:, 1].min(), p[0][:, 0].max(), p[0][:, 1].max()) for p in self.rings]

    def mask(self, x: float, z: float) -> np.ndarray:
        n = int(round(2 * HALF / PX)); im = Image.new("1", (n, n)); d = ImageDraw.Draw(im)
        at = lambda p: [((a - x + HALF) / PX - 0.5, (b - z + HALF) / PX - 0.5) for a, b in p]
        near = lambda b: b[0] < x + HALF and b[2] > x - HALF and b[1] < z + HALF and b[3] > z - HALF
        for poly, b in zip(self.rings, self.ring_boxes):
            if near(b):
                part = Image.new("1", (n, n)); e = ImageDraw.Draw(part)
                e.polygon(at(poly[0]), fill=1)
                for h in poly[1:]:
                    e.polygon(at(h), fill=0)
                im.paste(1, mask=part)
        for l, b in zip(self.lines, self.boxes):
            if not near(b):
                continue
            for p, q in zip(l, l[1:]):
                u = q[:2] - p[:2]; L = math.hypot(*u)
                if L < 0.02:
                    continue
                m = np.array([-u[1], u[0]]) / L
                d.polygon(at([p[:2] + m * p[2], q[:2] + m * q[2], q[:2] - m * q[2], p[:2] - m * p[2]]), fill=1)
            for p in l[1:-1]:
                d.ellipse([*at([(p[0] - p[2], p[1] - p[2])])[0], *at([(p[0] + p[2], p[1] + p[2])])[0]], fill=1)
        for nx, nz, r, *_ in self.nodes:
            if abs(nx - x) < HALF + r and abs(nz - z) < HALF + r:
                d.ellipse([*at([(nx - r, nz - r)])[0], *at([(nx + r, nz + r)])[0]], fill=1)
        for r in self.bulbs:                                               # (a kerb extension is no road)
            if abs(r[0, 0] - x) < HALF + 14 and abs(r[0, 1] - z) < HALF + 14:
                d.polygon(at(r), fill=0)
        return np.array(im)


def measure(x: float, z: float, tiles: A.Tiles, roads: Roads):
    got = tiles.near(x, z, HALF)
    if got is None:
        return "outside"
    top, what = A.picture(*got, x, z)
    road = roads.mask(x, z) | (what == A.ISLE); n = len(top)
    if not road.any() or road.all():
        return "no edge"
    gz, gx = np.meshgrid((np.arange(n) + 0.5) * PX - HALF, (np.arange(n) + 0.5) * PX - HALF, indexing="ij")
    here = np.hypot(gx, gz) < REACH
    # (A corner's round takes up to 1.3 m off its point, and fills as much of a bend's outside: neither is a fault.)
    open_ = lambda m, r: ndimage.distance_transform_edt(~(ndimage.distance_transform_edt(m) * PX > r)) * PX <= r
    pad = lambda m: np.pad(m, 80, mode="edge")
    cut = lambda m: m[80:-80, 80:-80]
    block = cut(open_(pad(~road), 3.0)); solid = cut(open_(pad(road), 3.0))
    in_road = ndimage.distance_transform_edt(road) * PX; behind = ndimage.distance_transform_edt(~road) * PX
    # (An island stands in the road by itself: what lies within a step of one is its own kerb and pads.)
    isle = ndimage.distance_transform_edt(what != A.ISLE) * PX < 0.6 if (what == A.ISLE).any() else np.zeros_like(road)
    here &= ~isle
    walkish = (what == A.WALK) | (what == A.KERB) | (what == A.PAD)
    strip = here & ~road & (behind > 0.3) & (behind < 1.7)
    if strip.sum() < 40 or (walkish & strip).sum() < 0.3 * strip.sum():
        return "no pavement there"
    marks, _ = ndimage.label(walkish)
    joined = np.isin(marks, np.unique(marks[walkish & ~road & (behind > 0.3)]))
    out = here & walkish & joined & solid & (in_road > 0.2) & (in_road < 3)
    pit = strip & block & ((what == A.LOW) | (what == A.NONE))
    gap = 0
    step = 0
    w, r = (what == A.WALK) | (what == A.PAD), what == A.ROAD
    h = np.where(np.isfinite(top), top, 0)
    for axis in (0, 1):
        for a, b in ((range(0, n - 1), range(1, n)), (range(1, n), range(0, n - 1))):
            drop = np.take(h, a, axis) - np.take(h, b, axis)
            gap += int((np.take(w & here, a, axis) & np.take(r, b, axis) & (drop > 0.04)).sum())
        flat = (what == A.WALK) & here & (behind > 0.35)
        both = np.take(flat, range(1, n), axis) & np.take(flat, range(0, n - 1), axis)
        d = np.abs(np.diff(h, axis=axis)); step += int((both & (d > 0.045) & (d < 0.4)).sum())
    pads = here & (what == A.PAD) & (in_road > 0.4)
    row = {"pads": pads.sum() * PX * PX, "out": out.sum() * PX * PX, "pit": pit.sum() * PX * PX, "gap": gap * PX / 1.27, "step": step * PX}
    return {**{k: round(float(v), 3) for k, v in row.items()}, "x": x, "z": z}


def copy_wrong(x: float, z: float, drawn: A.Tiles, roads: Roads) -> float:
    """How far the road's copy is from the road as drawn at this place (m2), slivers under 30 cm across left out."""
    got = drawn.near(x, z, HALF)
    if got is None:
        return 0.0
    _, what = A.picture(*got, x, z); road = roads.mask(x, z); n = len(road)
    gz, gx = np.meshgrid((np.arange(n) + 0.5) * PX - HALF, (np.arange(n) + 0.5) * PX - HALF, indexing="ij")
    # (A walk laid over the road says nothing about the road under it.)
    differs = ((what == A.ROAD) & ~road) | (np.isin(what, (A.NONE, A.LOW, A.OTHER)) & road)
    return float((ndimage.binary_opening(differs, iterations=3) & (np.hypot(gx, gz) < REACH)).sum() * PX * PX)


def _some(job):
    folder, roads, places, drawn = job
    tiles, r, d = A.Tiles(folder), Roads(roads), A.Tiles(drawn) if drawn else None
    rows = [measure(*p, tiles, r) for p in places]
    if d:
        for p, row in zip(places, rows):
            if isinstance(row, dict) and any(row[k] > most for k, most in LIMITS.items()):
                row["copy"] = round(copy_wrong(*p, d, r), 2)
    return rows


def audit(folder: Path, roads: Path, jobs: int = 3, drawn: Path | None = None) -> dict:
    have = {tuple(map(int, f.name[7:-7].split("_"))) for f in folder.glob("ground_*.bin.gz")}
    found = json.loads(gzip.decompress((folder / "corners.json.gz").read_bytes()))["corners"]
    here = sorted((c["x"], c["z"]) for c in found if (int(c["x"] // 250), int(c["z"] // 250)) in have)
    places = []
    for p in here:                                                         # (one place counted once)
        if not any(math.hypot(p[0] - q[0], p[1] - q[1]) < 3 for q in places[-60:]):
            places.append(p)
    places.sort(key=lambda p: (p[0] // 250, p[1] // 250))
    sets = [(folder, roads, places[i:i + 30], drawn) for i in range(0, len(places), 30)]
    if jobs > 1:
        with Pool(jobs) as pool:
            got = [r for rows in pool.imap(_some, sets) for r in rows]
    else:
        got = [r for s in sets for r in _some(s)]
    rows = [r for r in got if isinstance(r, dict)]
    for r in rows:
        r["bad"] = [k for k, most in LIMITS.items() if r[k] > most]
    real = {} if drawn is None else {"real": sum(bool(r["bad"]) and r["copy"] <= COPY_M2 for r in rows), "copy": sum(bool(r["bad"]) and r["copy"] > COPY_M2 for r in rows)}
    return {**real, "places": len(places), "measured": len(rows), "bad": sum(bool(r["bad"]) for r in rows), "messy": sum(bool(set(r["bad"]) - {"gap"}) for r in rows),
            "by": dict(Counter(k for r in rows for k in r["bad"])), "sum": {k: round(sum(r[k] for r in rows), 1) for k in LIMITS},
            "not_measured": dict(Counter(r for r in got if isinstance(r, str))), "rows": rows}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", type=Path); ap.add_argument("roads", type=Path); ap.add_argument("--out", type=Path); ap.add_argument("--jobs", type=int, default=3); ap.add_argument("--drawn", type=Path)
    o = ap.parse_args()
    got = audit(o.folder, o.roads, o.jobs, o.drawn)
    if o.out:
        o.out.write_text(json.dumps(got))
    print(json.dumps({k: v for k, v in got.items() if k != "rows"}))
    for r in sorted(got["rows"], key=lambda r: -(r["out"] + r["pit"] + r["gap"] / 2 + r["step"] / 3))[:15]:
        print(r)
    sys.exit(0)

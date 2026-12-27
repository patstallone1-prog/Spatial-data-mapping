"""Every street corner of the city measured (docs/184): how many are messy, and how.

    corner_audit.py <shapes folder> [--out rows.json] [--jobs 3]

<shapes folder>: what `export_tiles.mjs --ground-shapes` wrote. Each corner is looked at straight down, 5 cm a
picture point, from its two kerb lines alone, so the same test holds however the corner is built:
  out    pavement or kerb standing out in the road, more than 15 cm over a kerb line (m2)
  pit    bare ground or the low fill showing where the pavement should be (m2)
  gap    kerb line without a kerb where the walk stands over the road (m)
  step   jumps of 4.5 to 40 cm in 5 inside the pavement (m); a ramp's flare is less
A corner is bad when any is past LIMITS, and messy when it is bad by more than its kerb: a square corner's slab has a
face of its own but no kerb strip, which is plain, not broken. A warning pad's own edge is no step.
"""
from __future__ import annotations

import argparse, gzip, json, sys
from collections import Counter, OrderedDict
from multiprocessing import Pool
from pathlib import Path

import numpy as np

PX, HALF = 0.05, 9.0
LIMITS = {"out": 0.08, "pit": 0.15, "gap": 0.4, "step": 0.6}
NONE, ROAD, WALK, KERB, LOW, OTHER, PAD, ISLE = range(8)      # (ISLE: a median or a refuge, its own builder's)


def kind(surface: str) -> int | None:
    if surface.endswith("_underlay") or surface in ("terrain",):
        return LOW
    if surface.startswith("tactile"):
        return PAD
    if surface.startswith(("median", "island")):
        return ISLE
    if surface.startswith(("walk", "front_walk", "plaza", "tree_pit", "driveway")):
        return WALK
    if surface.startswith(("kerb", "curb")):
        return KERB
    if surface.startswith(("road", "marking", "crossing", "bus_zone", "bike", "waterworks", "parking_lot", "furniture:")):
        return ROAD
    return OTHER


class Tiles:
    """The tiles' triangles in metres, a few kept at a time."""

    def __init__(self, folder: Path, keep: int = 5):
        self.folder, self.keep, self.held = folder, keep, OrderedDict()

    def tile(self, ix: int, iz: int):
        key = (ix, iz)
        if key not in self.held:
            f = self.folder / f"ground_{ix}_{iz}.bin.gz"
            self.held[key] = read_tile(f) if f.exists() else None
            while len(self.held) > self.keep:
                self.held.popitem(last=False)
        self.held.move_to_end(key)
        return self.held[key]

    def near(self, x: float, z: float, r: float):
        """(triangles [n, 3, 3], kinds [n]) that touch the square r round (x, z); None where a tile of it is missing."""
        tris, kinds = [], []
        for ix in range(int((x - r) // 250), int((x + r) // 250) + 1):
            for iz in range(int((z - r) // 250), int((z + r) // 250) + 1):
                got = self.tile(ix, iz)
                if got is None:
                    return None
                t, k, lo, hi = got
                at = (lo[:, 0] < x + r) & (hi[:, 0] > x - r) & (lo[:, 1] < z + r) & (hi[:, 1] > z - r)
                tris.append(t[at]); kinds.append(k[at])
        return np.concatenate(tris), np.concatenate(kinds)


def read_tile(path: Path):
    raw = gzip.decompress(path.read_bytes())
    end = raw.index(b"\n")
    head = json.loads(raw[:end])
    ix, iz = head["tile"]
    all_ = np.frombuffer(raw, "<i4", offset=end + 1).reshape(-1, 3, 3) if (end + 1) % 4 == 0 else np.frombuffer(raw[end + 1:], "<i4").reshape(-1, 3, 3)
    kinds = np.concatenate([np.full(p["triangles"], -1 if kind(p["surface"]) is None else kind(p["surface"]), np.int8) for p in head["parts"]])
    t = all_.astype(np.float32) / 1000
    t[:, :, 0] += ix * head["tile_m"]; t[:, :, 2] += iz * head["tile_m"]
    flat = t[:, :, [0, 2]]
    return t, kinds, flat.min(1), flat.max(1)


def picture(tris: np.ndarray, kinds: np.ndarray, x: float, z: float, half: float = HALF, px: float = PX):
    """The top surface seen from above: its height and its kind at each point, [row along z, column along x]."""
    n = int(round(2 * half / px))
    top, what = np.full((n, n), -np.inf, np.float32), np.zeros((n, n), np.int8)
    p = (tris[:, :, [0, 2]] - (x - half, z - half)) / px - 0.5
    for (a, b, c), h, k in zip(p, tris[:, :, 1], kinds):
        x0, x1 = max(0, int(np.ceil(min(a[0], b[0], c[0])))), min(n - 1, int(np.floor(max(a[0], b[0], c[0]))))
        z0, z1 = max(0, int(np.ceil(min(a[1], b[1], c[1])))), min(n - 1, int(np.floor(max(a[1], b[1], c[1]))))
        if x1 < x0 or z1 < z0:
            continue
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-6:
            continue
        gx, gz = np.meshgrid(np.arange(x0, x1 + 1), np.arange(z0, z1 + 1))
        u = ((b[1] - c[1]) * (gx - c[0]) + (c[0] - b[0]) * (gz - c[1])) / den
        v = ((c[1] - a[1]) * (gx - c[0]) + (a[0] - c[0]) * (gz - c[1])) / den
        w = 1 - u - v
        y = u * h[0] + v * h[1] + w * h[2]
        view_t, view_k = top[z0:z1 + 1, x0:x1 + 1], what[z0:z1 + 1, x0:x1 + 1]
        # (Paint and pads lie a few millimetres over what they are on: the higher wins, as seen.)
        over = (u >= -1e-6) & (v >= -1e-6) & (w >= -1e-6) & (y > view_t)
        view_t[over] = y[over]; view_k[over] = k
    return top, what


def line(points, out):
    """A kerb line fitted to its drawn places: (a point, its way out from the corner, its way into the walk), or None."""
    got = [p for p in points[4:26] if p]
    if len(got) < 5:
        return None
    p = np.array([[q[0], q[1]] for q in got]); n = np.array([[q[2], q[3]] for q in got])
    keep = n @ np.median(n, 0) > 0.95
    if keep.sum() < 5:
        return None
    p, n = p[keep], n[keep]
    for _ in range(3):
        c = p.mean(0)
        d = np.linalg.svd(p - c)[2][0]
        off = np.abs((p - c) @ [d[1], -d[0]])
        if off.max() < 0.12:
            break
        p, n = p[off <= max(np.quantile(off, 0.7), 0.06)], n[off <= max(np.quantile(off, 0.7), 0.06)]
        if len(p) < 5:
            return None
    else:
        return None
    if d @ out < 0:
        d = -d
    into = np.array([-d[1], d[0]])
    return c, d, into if into @ n.mean(0) > 0 else -into


def measure(corner: dict, tiles: Tiles):
    """One corner's numbers, or a word saying why it is not one that can be measured."""
    a, b = (line(corner[k], np.array([corner[s]["dx"], corner[s]["dz"]])) for k, s in (("kerbA", "a"), ("kerbB", "b")))
    if a is None or b is None:
        return "no two kerb lines"
    if corner["island"]:
        return "island"
    if not 30 < corner["turn"] < 155:
        return "fork or bend"
    M = np.array([a[1], -b[1]]).T
    if abs(np.linalg.det(M)) < 0.2:
        return "fork or bend"
    K = a[0] + a[1] * np.linalg.solve(M, b[0] - a[0])[0]
    if np.hypot(*(K - (corner["x"], corner["z"]))) > 6:
        return "no two kerb lines"
    got = tiles.near(*K, HALF)
    if got is None:
        return "outside"
    top, what = picture(*got, *K)
    what[what == ISLE] = WALK
    n = len(top)
    gz, gx = np.meshgrid((np.arange(n) + 0.5) * PX - HALF, (np.arange(n) + 0.5) * PX - HALF, indexing="ij")
    ia, ib = gx * a[2][0] + gz * a[2][1], gx * b[2][0] + gz * b[2][1]      # into the walk from each kerb line
    ta, tb = gx * a[1][0] + gz * a[1][1], gx * b[1][0] + gz * b[1][1]      # out along each street
    r = np.hypot(gx, gz)
    walkish = (what == WALK) | (what == KERB) | (what == PAD)
    if (walkish & (ia > 0.3) & (ib > 0.3) & (r < 6)).sum() < 0.2 * ((ia > 0.3) & (ib > 0.3) & (r < 6)).sum():
        return "no pavement there"
    # Out in the road: over either line by 15 cm, on the corner's own two mouths.
    out = walkish & (r < 8) & (((ia < -0.15) & (ia > -3) & (ta > -1)) | ((ib < -0.15) & (ib > -3) & (tb > -1)))
    inside = (ia > 0.2) & (ib > 0.2) & (r < 8) & (np.minimum(ia, ib) < 1.7)
    pit = inside & ((what == LOW) | (what == NONE))
    # Along the kerb: from a place well in the walk out to the road, ray by ray.
    turn = np.arccos(np.clip(a[1] @ b[1], -1, 1))
    mid = (a[1] + b[1]) / np.hypot(*(a[1] + b[1]))
    eye = mid * 3.2 / max(0.35, np.sin(turn / 2))
    ends = [a[1] * 7.5 - a[2] * 0.6, b[1] * 7.5 - b[2] * 0.6]
    corner_out = -mid * 0.8
    path = np.concatenate([np.linspace(ends[0], corner_out, 90), np.linspace(corner_out, ends[1], 90)[1:]])
    gap, last = 0.0, None
    for p in path:
        L = np.hypot(*(p - eye)); s = np.linspace(0, 1, int(L / 0.04) + 1)[:, None]
        q = eye + (p - eye) * s
        i = np.clip(((q + HALF) / PX).astype(int), 0, n - 1)
        k, h = what[i[:, 1], i[:, 0]], top[i[:, 1], i[:, 0]]
        w = np.flatnonzero((k == WALK) | (k == PAD))
        if not len(w):
            last = None
            continue
        e = w[-1]
        at = q[e]
        after = np.flatnonzero(k[e + 1:] == ROAD)
        ok = bool((k[e:e + 12] == KERB).any())
        if not ok and len(after) and after[0] < 12:
            ok = h[e] - h[e + 1 + after[0]] < 0.04
        if not ok and last is not None:
            gap += min(0.4, float(np.hypot(*(at - last))))
        last = at
    # Steps inside the pavement.
    flat = (what == WALK) & (ia > 0.35) & (ib > 0.35) & (r < 8)
    step = 0
    for axis in (0, 1):
        both = np.logical_and(np.take(flat, range(1, n), axis), np.take(flat, range(0, n - 1), axis))
        d = np.abs(np.diff(np.where(np.isfinite(top), top, 0), axis=axis))
        step += int((both & (d > 0.045) & (d < 0.4)).sum())
    row = {"out": out.sum() * PX * PX, "pit": pit.sum() * PX * PX, "gap": gap, "step": step * PX}
    return {**{k: round(float(v), 3) for k, v in row.items()}, "x": round(float(K[0]), 2), "z": round(float(K[1]), 2),
            "turn": corner["turn"], "names": [corner["a"]["name"], corner["b"]["name"]]}


def _some(job):
    folder, corners = job
    tiles = Tiles(folder)
    return [measure(c, tiles) for c in corners]


def audit(folder: Path, jobs: int = 3) -> dict:
    have = {tuple(map(int, f.name[7:-7].split("_"))) for f in folder.glob("ground_*.bin.gz")}
    found = json.loads(gzip.decompress((folder / "corners.json.gz").read_bytes()))["corners"]
    here = sorted((c for c in found if (int(c["x"] // 250), int(c["z"] // 250)) in have), key=lambda c: (c["x"] // 250, c["z"] // 250))
    sets = [(folder, here[i:i + 40]) for i in range(0, len(here), 40)]
    if jobs > 1:
        with Pool(jobs) as pool:
            got = [r for rows in pool.imap(_some, sets) for r in rows]
    else:
        got = [r for s in sets for r in _some(s)]
    rows = [r for r in got if isinstance(r, dict)]
    for r in rows:
        r["bad"] = [k for k, most in LIMITS.items() if r[k] > most]
    return {"corners": len(rows), "bad": sum(bool(r["bad"]) for r in rows), "messy": sum(bool(set(r["bad"]) - {"gap"}) for r in rows), "by": dict(Counter(k for r in rows for k in r["bad"])),
            "not_measured": dict(Counter(r for r in got if isinstance(r, str))), "rows": rows}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", type=Path); ap.add_argument("--out", type=Path); ap.add_argument("--jobs", type=int, default=3)
    o = ap.parse_args()
    got = audit(o.folder, o.jobs)
    if o.out:
        o.out.write_text(json.dumps(got))
    print(json.dumps({k: v for k, v in got.items() if k != "rows"}))
    for r in sorted(got["rows"], key=lambda r: -(r["out"] + r["pit"] + r["gap"] / 2))[:15]:
        print(r)
    sys.exit(0)

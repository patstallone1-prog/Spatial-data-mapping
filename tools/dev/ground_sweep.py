"""What else is wrong with the city's ground (docs/183): each tile looked at straight down, 10 cm a point.

    ground_sweep.py <shapes folder> [--out rows.json] [--jobs 2]

  bare     nothing at all under a place that has street ground all round it (a missing chunk)
  low      the hill or the low fill showing in a hole of the street's ground
  flicker  two different surfaces within 6 mm of each other, the upper one not paint (they fight for the same pixel)
  spike    ground standing 5 cm to 1.5 m over everything round it, a point or a sliver wide
Each fault is a patch on the ground with its size and middle, the largest first.
"""
from __future__ import annotations

import argparse, json
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from scipy import ndimage

from tools.dev.corner_audit import KERB, LOW, NONE, PAD, ROAD, WALK, read_tile

PX, TILE = 0.1, 250.0
CLOSE_M, HOLE_M2, LEAST_M2 = 0.006, 60.0, 0.12


def layers(tris, kinds, x0, z0, px=PX, size=TILE):
    """The two uppermost surfaces at each point: heights and kinds, top and next below of another kind."""
    n = int(round(size / px))
    top, nxt = (np.full((n, n), -np.inf, np.float32) for _ in range(2))
    what, under = (np.zeros((n, n), np.int8) for _ in range(2))
    p = (tris[:, :, [0, 2]] - (x0, z0)) / px - 0.5
    lo, hi = np.ceil(p.min(1)).astype(int).clip(0), np.floor(p.max(1)).astype(int).clip(None, n - 1)
    a, b, c = p[:, 0], p[:, 1], p[:, 2]
    den = (b[:, 1] - c[:, 1]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 1] - c[:, 1])
    for i in np.flatnonzero((hi >= lo).all(1) & (np.abs(den) > 1e-6)):
        (xa, za), (xb, zb), k = lo[i], hi[i], kinds[i]
        gx, gz = np.arange(xa, xb + 1)[None, :], np.arange(za, zb + 1)[:, None]
        u = ((b[i, 1] - c[i, 1]) * (gx - c[i, 0]) + (c[i, 0] - b[i, 0]) * (gz - c[i, 1])) / den[i]
        v = ((c[i, 1] - a[i, 1]) * (gx - c[i, 0]) + (a[i, 0] - c[i, 0]) * (gz - c[i, 1])) / den[i]
        w, h = 1 - u - v, tris[i, :, 1]
        on = (u >= 0) & (v >= 0) & (w >= 0)
        if not on.any():
            continue
        y = u * h[0] + v * h[1] + w * h[2]
        s = np.s_[za:zb + 1, xa:xb + 1]
        t, k0, t2, k2 = top[s], what[s], nxt[s], under[s]
        up = on & (y > t)
        other = up & (k0 != k)
        t2[other] = t[other]; k2[other] = k0[other]
        t[up] = y[up]; k0[up] = k
        below = on & ~up & (y > t2) & (k0 != k)
        t2[below] = y[below]; k2[below] = k
    return top, what, nxt, under


def patches(mask, x0, z0, least=LEAST_M2, most=None, px=PX):
    lab, n = ndimage.label(mask)
    if not n:
        return []
    size = ndimage.sum_labels(mask, lab, range(1, n + 1)) * px * px
    keep = [i for i in np.flatnonzero(size >= least) if most is None or size[i] <= most]
    mid = ndimage.center_of_mass(mask, lab, [i + 1 for i in keep]) if keep else []
    return sorted(({"m2": round(float(size[i]), 2), "x": round(float(x0 + (m[1] + 0.5) * px), 1), "z": round(float(z0 + (m[0] + 0.5) * px), 1)}
                   for i, m in zip(keep, mid)), key=lambda r: -r["m2"])


def sweep(path: Path) -> dict:
    ix, iz = map(int, path.name[7:-7].split("_"))
    tris, kinds, _, _ = read_tile(path)
    x0, z0 = ix * TILE, iz * TILE
    top, what, nxt, under = layers(tris, kinds, x0, z0)
    street = np.isin(what, (ROAD, WALK, KERB, PAD))
    # A hole: ground that is not the street's, wholly inside it.
    closed = ndimage.binary_closing(street, iterations=6, border_value=0) & ~street
    out = {"tile": [ix, iz], "street_m2": round(float(street.sum() * PX * PX)),
           "bare": patches(closed & (what == NONE), x0, z0, most=HOLE_M2),
           "low": patches(closed & (what == LOW), x0, z0, most=HOLE_M2)}
    solid = np.isin(what, (ROAD, WALK, KERB)) & np.isin(under, (ROAD, WALK, KERB, LOW)) & (what != ROAD) | ((what == LOW) & np.isin(under, (ROAD, WALK)))
    out["flicker"] = patches(solid & (np.where(np.isfinite(nxt), top, np.inf) - np.where(np.isfinite(nxt), nxt, 0) < CLOSE_M), x0, z0)
    seen = np.where(np.isfinite(top), top, np.nan)
    flat = ndimage.median_filter(np.nan_to_num(seen, nan=-999), size=9)
    lift = np.nan_to_num(seen, nan=-999) - flat
    # (Not at the edge of what is drawn, nor on a kerb: a step there is the kerb's.)
    whole = ~ndimage.binary_dilation(~np.isfinite(top), iterations=5)
    out["spike"] = patches(street & whole & (lift > 0.05) & (lift < 1.5) & (what != KERB) & ~ndimage.binary_dilation(what == KERB, iterations=3), x0, z0, least=0.05)
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", type=Path); ap.add_argument("--out", type=Path); ap.add_argument("--jobs", type=int, default=2)
    o = ap.parse_args()
    with Pool(o.jobs) as pool:
        rows = pool.map(sweep, sorted(o.folder.glob("ground_*.bin.gz")), chunksize=1)
    if o.out:
        o.out.write_text(json.dumps(rows))
    for k in ("bare", "low", "flicker", "spike"):
        found = sorted((dict(p, tile=r["tile"]) for r in rows for p in r[k]), key=lambda p: -p["m2"])
        print(k, "patches", len(found), "m2", round(sum(p["m2"] for p in found), 1), "largest", found[:8])

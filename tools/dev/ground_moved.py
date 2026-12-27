"""What changed hands between two sets of ground shapes: walk laid on what was road, road laid on what was walk, ground
left bare. The counts of a new corner say how clean it is; only this says whether it stands where it should (docs/184).

    python -m tools.dev.ground_moved <shapes before> <shapes after> [--out moved.json] [--roads roads.json]

A patch counts from ``MIN_M2`` on, once slivers narrower than 30 cm are gone. With ``--roads`` each patch of walk on road
says whether a lane or a junction's middle runs there (``lane``: a mouth closed, the kind to look at first)."""
from __future__ import annotations

import argparse
import json
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from pathlib import Path

import numpy as np
from scipy import ndimage

from tools.dev import corner_audit as A

MIN_M2, STEP_M, REACH_M, SLIVER = 1.0, 18.0, 9.0, 3
WALK, KINDS = (A.WALK, A.KERB), ("walk on road", "road for walk", "bare")


def patches(before: np.ndarray, after: np.ndarray, cell: float = 0.05) -> list[tuple[str, float, float, float]]:
    """(kind, m2, x, z from the picture's corner) for each patch that changed."""
    out = []
    masks = ((before == A.ROAD) & np.isin(after, WALK), np.isin(before, WALK) & (after == A.ROAD), (before != A.NONE) & (after == A.NONE))
    for kind, mask in zip(KINDS, masks):
        if mask.sum() * cell * cell < MIN_M2:
            continue
        parts, n = ndimage.label(ndimage.binary_opening(mask, iterations=SLIVER))
        for i, count in enumerate(np.atleast_1d(ndimage.sum(mask, parts, range(1, n + 1))) if n else []):
            if count * cell * cell >= MIN_M2:
                row, col = ndimage.center_of_mass(parts == i + 1)
                out.append((kind, round(float(count) * cell * cell, 1), (col + 0.5) * cell, (row + 0.5) * cell))
    return out


def changed(was: tuple, now: tuple) -> np.ndarray:
    """Where the triangles differ between two readings of a tile: their middles (x, z)."""
    rows = [np.column_stack([np.round(t.reshape(len(t), 9) * 1000).astype(np.int64), k]) for t, k, *_ in (was, now)]
    packed = [np.ascontiguousarray(r).view(np.dtype((np.void, r.dtype.itemsize * r.shape[1]))).ravel() for r in rows]
    return np.concatenate([t[~np.isin(a, b)][:, :, [0, 2]].mean(1) for (t, *_), a, b in ((was, packed[0], packed[1]), (now, packed[1], packed[0]))])


def tile_rows(before: Path, after: Path, tile: tuple[int, int]) -> list[dict]:
    was, now, rows = A.Tiles(before, 12), A.Tiles(after, 12), []
    moved = changed(was.tile(*tile), now.tile(*tile))
    squares = {tuple(s) for s in np.unique(np.floor(moved / STEP_M).astype(int), axis=0)} if len(moved) else set()
    for i, j in sorted(squares):
        x, z = (i + 0.5) * STEP_M, (j + 0.5) * STEP_M
        g, h = was.near(x, z, REACH_M), now.near(x, z, REACH_M)
        if g is None or h is None:
            continue
        for kind, m2, dx, dz in patches(A.picture(*g, x, z)[1], A.picture(*h, x, z)[1]):
            rows.append({"kind": kind, "m2": m2, "x": round(float(x - REACH_M + dx), 1), "z": round(float(z - REACH_M + dz), 1)})
    return rows


def lane_test(roads: dict):
    lanes, boxes = np.array(roads.get("lanes") or np.zeros((0, 7))), [np.array(b) for b in roads.get("boxes") or []]

    def on(x: float, z: float) -> bool:
        a, d = lanes[:, :2], lanes[:, 2:4] - lanes[:, :2]
        t = np.clip(((np.array([x, z]) - a) * d).sum(1) / np.maximum((d * d).sum(1), 1e-9), 0, 1)
        if (np.hypot(*(np.array([x, z]) - a - d * t[:, None]).T) < lanes[:, 5] + (lanes[:, 6] - lanes[:, 5]) * t).any():
            return True
        for b in boxes:
            if b[:, 0].min() < x < b[:, 0].max() and b[:, 1].min() < z < b[:, 1].max():
                c = np.roll(b, 1, 0)
                cross = (b[:, 1] > z) != (c[:, 1] > z)
                if (x < (c[:, 0] - b[:, 0]) * (z - b[:, 1]) / np.where(cross, c[:, 1] - b[:, 1], 1) + b[:, 0])[cross].sum() % 2:
                    return True
        return False
    return on


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("before", type=Path); ap.add_argument("after", type=Path); ap.add_argument("--out", type=Path)
    ap.add_argument("--roads", type=Path); ap.add_argument("--jobs", type=int, default=2)
    a = ap.parse_args()
    tiles = sorted(tuple(map(int, f.name[7:-7].split("_"))) for f in a.after.glob("ground_*.bin.gz") if (a.before / f.name).exists())
    with ProcessPoolExecutor(a.jobs) as pool:
        rows = [r for part in pool.map(partial(tile_rows, a.before, a.after), tiles) for r in part]
    if a.roads:
        on = lane_test(json.loads(a.roads.read_text()))
        for r in rows:
            r["lane"] = on(r["x"], r["z"])
    rows.sort(key=lambda r: (KINDS.index(r["kind"]), not r.get("lane"), -r["m2"]))
    if a.out:
        a.out.write_text(json.dumps(rows))
    print(json.dumps({"tiles": len(tiles), **{k: {"places": sum(r["kind"] == k for r in rows), "m2": round(sum(r["m2"] for r in rows if r["kind"] == k))} for k in KINDS},
                      "walk on a lane": sum(bool(r.get("lane")) and r["kind"] == KINDS[0] for r in rows)}))
    for r in rows[:12]:
        print(r)


if __name__ == "__main__":
    main()

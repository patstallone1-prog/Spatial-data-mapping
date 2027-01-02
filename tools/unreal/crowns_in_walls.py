"""Which trees of the finished map grow into a building, and how each is mended (docs/226).

    KERBSIDE_OODLE=<liboo2coremac64 dylib> python tools/unreal/crowns_in_walls.py <export folders' tiles/ ...> --groves <the map's actor files>
        --shapes <Content/.../Vegetation/Quixel> --plans <export folders' trees/ ...> --out crowns.json.gz

The trees are read from the map's own files (how they really stand), their crowns from their own models, every leaf of them, and the
buildings from what was exported: a building is solid from the ground to the height of whatever of it is on top, bays with it. A crown
reaches as far in as its DEEP_LEAVES-th deepest leaf. More than REACH_M, and it is mended by the first of these that is enough: turned;
turned and smaller (not under LEAST of itself); moved too, MOVE_M at most, away from the wall; a slim crown of its own kind. No tree is
taken away. What is not enough even so is done as well as it can be, and named.
"""

from __future__ import annotations

import argparse
import gzip
import json
import math
import re
import struct
from collections import Counter
from pathlib import Path

import numpy as np

from tools.unreal.street_mends import heights, squares, surfaces

#: A crown may reach this far into a wall (m): a twig through the stucco's edge is nobody's trouble.
REACH_M = 0.40
#: The leaf that counts: so many others reach further.
DEEP_LEAVES = 5
#: The least a tree is made of itself, and the furthest its trunk goes.
LEAST, MOVE_M = 0.75, 0.30
CELL_M, SLICE_M = 0.10, 0.5
BUILT = re.compile(r"^(house_shell|building|inferred_storefront|garage|hero:(stone|stucco|concrete|clay|brick|paint|wood))([:_@|]|$)")
LABEL = re.compile(rb"Kerbside trees (-?\d+),(-?\d+) at (-?\d+),(-?\d+)")
GROVE_M = 125.0


def standing(raw: bytes) -> tuple[str, np.ndarray, list[str]] | None:
    """A grove's label, its trees' matrices (n, 4, 4; rows, in cm, from the actor's own place) and each tree's shape, as an actor's file
    holds them: a run of matrices a shape, the shapes by name (so in all 145 groves, 2 January 2027)."""
    label = LABEL.search(raw)
    if not label:
        return None
    out, runs, last = [], [], -1
    for m in re.finditer(re.escape(struct.pack("<d", 1.0)), raw):
        s = m.start() - 120
        if s < 0:
            continue
        a = np.frombuffer(raw[s:s + 128], "<f8").reshape(4, 4)
        size = np.linalg.norm(a[:3, :3], axis=1)
        if np.isfinite(a).all() and not a[:3, 3].any() and np.abs(a[3, :3]).max() < 1e6 and size.min() > 0.05 and size.max() < 6 and np.ptp(size) < 1e-3:
            out.append(a)
            runs.append(len(set(runs)) - (s - last == 128) if runs else 0)
            last = s
    names = sorted({n.decode() for n in re.findall(rb"SM_Tree_[A-Za-z0-9_]+", raw)})
    if out and runs[-1] + 1 != len(names):
        raise ValueError(f"{label[0].decode()}: {runs[-1] + 1} runs of trees and {len(names)} shapes")
    return label[0].decode(), np.array(out).reshape(-1, 4, 4), [names[k] for k in runs]


def leaves_of(tris: np.ndarray) -> np.ndarray:
    """A model's crown as points (x, y up, z) in metres from its foot: a point a triangle, what is above the lowest fifth."""
    mid = tris.mean(1)
    return mid[mid[:, 1] > 0.2 * mid[:, 1].max()]


def turned(points: np.ndarray, yaw: float, size: float) -> np.ndarray:
    """Points as a tree stands that Unreal has turned by ``yaw`` degrees (X toward south)."""
    c, s = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    x, z = points[:, 0], points[:, 2]
    return np.stack([x * c - z * s, points[:, 1], x * s + z * c], 1) * size


class Walls:
    """The buildings round one tree, as deep as each place in them is from their outside, by height."""

    def __init__(self, tris: np.ndarray, x: float, z: float, reach: float):
        self.n, self.x0, self.z0 = math.ceil(2 * reach / CELL_M), x - reach, z - reach
        self.top = heights(tris, self.x0, self.z0, self.n, CELL_M) if len(tris) else np.full((self.n, self.n), -np.inf)
        self.known: dict[int, np.ndarray | None] = {}

    def deep(self, level: int) -> np.ndarray | None:
        if level not in self.known:
            from scipy.ndimage import distance_transform_edt
            inside = np.nan_to_num(self.top, nan=-np.inf) > level * SLICE_M
            self.known[level] = distance_transform_edt(inside) * CELL_M if inside.any() else None
        return self.known[level]

    def depths(self, p: np.ndarray) -> np.ndarray:
        """How deep in a building each point is (m); 0 outside."""
        out = np.zeros(len(p), np.float32)
        a, b = ((p[:, 0] - self.x0) / CELL_M).astype(int), ((p[:, 2] - self.z0) / CELL_M).astype(int)
        ok, level = (a >= 0) & (b >= 0) & (a < self.n) & (b < self.n), np.floor(p[:, 1] / SLICE_M).astype(int)
        for k in np.unique(level[ok]):
            if (d := self.deep(int(k))) is not None:
                m = ok & (level == k)
                out[m] = d[b[m], a[m]]
        return out

    def reach(self, p: np.ndarray) -> float:
        d = self.depths(p)
        return float(np.partition(d, -DEEP_LEAVES)[-DEEP_LEAVES]) if len(d) >= DEEP_LEAVES else 0.0

    def away(self, x: float, z: float) -> tuple[float, float]:
        """From the nearest wall toward the trunk."""
        b, a = np.nonzero(np.isfinite(self.top) & (self.top > -1e8))
        if not len(a):
            return 0.0, 0.0
        dx, dz = x - (self.x0 + (a + 0.5) * CELL_M), z - (self.z0 + (b + 0.5) * CELL_M)
        k = np.argmin(dx * dx + dz * dz)
        far = math.hypot(dx[k], dz[k])
        return (float(dx[k] / far), float(dz[k] / far)) if far > 1e-6 else (0.0, 0.0)


def mended(tree: dict, walls: Walls, crowns: dict[str, np.ndarray], high: dict[str, float]) -> dict:
    """What is done to a tree that reaches in too far: {how, yaw, size, by, kind, reach}."""
    at = np.array([tree["x"], tree["y"], tree["z"]])
    best = None
    def tried(how, kind, yaws, sizes, moves):
        nonlocal best
        away = walls.away(tree["x"], tree["z"])
        for size in sizes:
            for m in moves:
                by = np.array([away[0] * m, 0.0, away[1] * m])
                rows = [(walls.reach(turned(crowns[kind], tree["yaw"] + y, size) + at + by), abs(y), y) for y in yaws]
                good = [r for r in rows if r[0] <= REACH_M]
                got = min(good, key=lambda r: (round(r[0], 1), r[1])) if good else min(rows)
                row = {"how": how, "kind": kind, "yaw": (tree["yaw"] + got[2]) % 360, "size": size, "by": by[[0, 2]].round(4).tolist(), "reach": round(got[0], 2)}
                if best is None or row["reach"] < best["reach"] - 0.05:
                    best = row
                if good:
                    return row
        return None
    every, down = range(-180, 180, 15), [tree["size"] * s for s in (1.0, 0.95, 0.9, 0.85, 0.8, LEAST)]
    row = tried("turned", tree["kind"], every, down[:1], [0.0]) or tried("smaller", tree["kind"], every, down[1:], [0.0]) or tried("moved", tree["kind"], every, down[-1:], [0.1, 0.2, MOVE_M])
    # (Its own form first, then any other slim one of its kind, each as high as the tree is.)
    kit, own = re.match(r"(SM_Tree_[A-Za-z]+_[A-Za-z]+)_", tree["kind"])[1], re.sub(r"natural$", "slim", tree["kind"])
    for slim in sorted((k for k in crowns if k.startswith(kit + "_") and k.endswith("_slim") and k != tree["kind"]), key=lambda k: (k != own, k)):
        if row is None:
            as_high = high[tree["kind"]] / high[slim]
            row = tried("slim", slim, every, [s * as_high for s in down], [0.0]) or tried("slim, moved", slim, every, [down[-1] * as_high], [0.1, 0.2, MOVE_M])
    return row or {**best, "how": "as well as it can be"}


def main() -> None:
    from tools.unreal import map_pieces
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("tiles", nargs="+", type=Path)
    for name in ("groves", "shapes"):
        p.add_argument(f"--{name}", type=Path, required=True)
    p.add_argument("--plans", nargs="+", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--count-only", action="store_true")
    a = p.parse_args()
    planned = []
    for d in a.plans:
        for f in d.glob("tile_*.json"):
            planned += [(t[0], t[2], kind, t[1]) for kinds in json.loads(f.read_text())["cells"].values() for kind, rows in kinds.items() for t in rows]
    from scipy.spatial import cKDTree
    near = cKDTree(np.array([q[:2] for q in planned]))
    crowns, high = {}, {}
    for f in a.shapes.glob("SM_Tree_*.uasset"):
        t = map_pieces.faces(f.read_bytes())
        crowns[f.stem], high[f.stem] = leaves_of(t), float(t[:, :, 1].max())
    trees, lost, ground_of = [], 0, {}
    for f in sorted(a.groves.rglob("*.uasset")):
        label, rows, kinds = standing(f.read_bytes())
        cx, cz = (int(v) for v in re.search(r"at (-?\d+),(-?\d+)$", label).groups())
        # (Its trees stand from the grove's own place, which is as high as the lowest of them.)
        here = [k for k, q in enumerate(planned) if math.floor(q[0] / GROVE_M) == cx and math.floor(q[1] / GROVE_M) == cz]
        ground_of[label] = min(planned[k][3] for k in here) if here else 0.0
        for m, kind in zip(rows, kinds, strict=True):
            x, z, size = (cx + 0.5) * GROVE_M + m[3, 0] / 100, (cz + 0.5) * GROVE_M + m[3, 1] / 100, float(np.linalg.norm(m[0, :3]))
            far = near.query((x, z))[0]
            lost += far > 0.05
            trees.append({"grove": label, "at": m[3, :3].round(2).tolist(), "x": x, "z": z, "yaw": math.degrees(math.atan2(m[0, 1], m[0, 0])), "size": size,
                          "kind": kind, "sure": bool(far <= 0.05)})
    print(len(trees), "trees,", lost, "not where a plan has one,", sum(t["kind"] not in crowns for t in trees), "without a shape", flush=True)
    lists: dict[tuple[int, int], list] = {}                          # (the buildings by 25 m, for what is round a tree)
    have = set()
    for key, path in squares(a.tiles):
        if key in have:                                              # (the first folder that has a square)
            continue
        have.add(key)
        for name, at, idx in surfaces(path):
            if BUILT.match(name):
                t = at[idx].reshape(-1, 3, 3).astype(np.float32)
                lo, cell = np.floor(t[:, :, [0, 2]].min(1) / 25).astype(int), np.floor(t[:, :, [0, 2]].max(1) / 25).astype(int)
                for c in {tuple(c) for c in np.unique(np.concatenate([lo, cell]), axis=0)}:
                    lists.setdefault(c, []).append(t[(lo[:, 0] <= c[0]) & (cell[:, 0] >= c[0]) & (lo[:, 1] <= c[1]) & (cell[:, 1] >= c[1])])
    print(len(have), "squares of buildings", flush=True)
    wide = {k: float(np.hypot(c[:, 0], c[:, 2]).max()) for k, c in crowns.items()}
    rows, reaches = [], []
    for t in trees:
        reach = wide[t["kind"]] * t["size"] + 0.6
        mine = [p for cx in range(math.floor((t["x"] - reach) / 25), math.floor((t["x"] + reach) / 25) + 1) for cz in range(math.floor((t["z"] - reach) / 25), math.floor((t["z"] + reach) / 25) + 1) for p in lists.get((cx, cz), [])]
        if not mine:
            continue
        built = np.concatenate(mine)
        m = (built[:, :, 0].max(1) > t["x"] - reach) & (built[:, :, 0].min(1) < t["x"] + reach) & (built[:, :, 2].max(1) > t["z"] - reach) & (built[:, :, 2].min(1) < t["z"] + reach)
        if not m.any():
            continue
        t["y"] = ground_of[t["grove"]] + t["at"][2] / 100
        walls = Walls(built[m], t["x"], t["z"], reach)
        was = walls.reach(turned(crowns[t["kind"]], t["yaw"], t["size"]) + np.array([t["x"], t["y"], t["z"]]))
        reaches.append(was)
        if was > REACH_M:
            n = int(reach / CELL_M)
            rows.append({**{k: t[k] for k in ("grove", "at", "x", "z", "yaw", "size", "kind")}, "was": round(was, 2), "trunk_in": bool(walls.top[n, n] > t["y"] + 1),
                         **({} if a.count_only else {"to": mended(t, walls, crowns, high)})})
    print(f"{len(rows)} of {len(trees)} reach more than {REACH_M * 100:.0f} cm into a building; by how far (m): " + str(sorted(Counter(math.floor(r["was"]) for r in rows).items())), flush=True)
    print("the trunk itself in a building:", sum(r["trunk_in"] for r in rows), flush=True)
    if not a.count_only:
        print(Counter(r["to"]["how"] for r in rows), "left over:", [(round(float(r["x"])), round(float(r["z"])), r["was"], r["to"]["reach"]) for r in rows if r["to"]["reach"] > REACH_M][:60])
        a.out.write_bytes(gzip.compress(json.dumps({"schema": "kerbside.crowns/1", "reach_m": REACH_M, "trees": rows}, separators=(",", ":")).encode(), 9, mtime=0))


if __name__ == "__main__":
    main()

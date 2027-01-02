"""Where fallen leaves lie in the finished map (docs/222): under the trees, in their openings, in the parks and along the gutters.

    python tools/unreal/leaves_plan.py <tiles/*.glb as they stand in the map> --extras <folder> [<folder> ...] --out <leaves.json.gz> [--walks <folder>]

A tree drops what its kind drops (``KIND_OF``), and as much as it does at the turn of the year in San Francisco: a plane, a
ginkgo or a pear has just lost its leaves, an evergreen loses a few all year, a palm or a conifer none. They lie thick near the
trunk, thin to one and a half crowns out, a little to the lee of the west wind; what is blown or washed down lies along the gutter.

A drift (leaves_model.py) is laid on the ground as it is drawn: its slope is the ground's, and where the ground is not flat
enough for it (a curb, a step) none is laid. None in a house, on a crossing's stripes, or further than GUTTER_M from the curb.
"""
from __future__ import annotations

import argparse
import gzip
import json
import math
import re
import sys
from collections import Counter
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from tools.unreal.street_mends import FIRM, OVER, SHEET, STREET, WALK, Ground, surfaces  # noqa: E402

CELL_M, BLOCK_M = 0.1, 125
#: A drift's middle is at most so far from the curb, on the street's side.
GUTTER_M = 0.45
#: How uneven the ground under a drift may be (m), and how far round its middle it is looked at.
FLAT_M, ROUND_M = 0.018, 0.5
SOFT = re.compile(r"^(terrain|inferred:grass|court|plaza)([:_]geometry)?$")
#: What lies higher in Unreal than in the files (ground_setup.LIFTS_CM).
LIFT_M = 0.015
#: Where the wind blows the leaves (x east, z south), as the page has it.
LEE = (0.94, 0.34)

#: The first word of a species: (the kind of leaf, how much of a full fall lies there now).
KIND_OF = {
    **dict.fromkeys(("Platanus", "Liquidambar", "Acer", "Liriodendron"), ("lobed", 1.0)),
    **dict.fromkeys(("Ulmus", "Pyrus", "Ginkgo", "Celtis", "Zelkova", "Betula", "Tilia", "Pistacia"), ("gold", 0.9)),
    **dict.fromkeys(("Prunus", "Crataegus", "Malus", "Jacaranda"), ("oval", 0.8)),
    **dict.fromkeys(("Eucalyptus", "Corymbia", "Callistemon", "Melaleuca", "Acacia", "Maytenus", "Olea", "Lophostemon", "Tristaniopsis", "Agonis", "Leptospermum",
                     "Afrocarpus", "Podocarpus", "Salix", "Grevillea", "Schinus", "Myoporum"), ("narrow", 0.6)),
    **dict.fromkeys(("Ficus", "Magnolia", "Pittosporum", "Metrosideros", "Ligustrum", "Arbutus", "Eriobotrya", "Laurus", "Quercus", "Cinnamomum", "Photinia", "Syzygium",
                     "Ceratonia", "Rhamnus"), ("oval", 0.5)),
    **dict.fromkeys(("Juniperus", "Taxus", "Cordyline", "Yucca", "Cupressus", "Calocedrus", "Chamaerops", "Phoenix", "Washingtonia", "Syagrus", "Trachycarpus", "Pinus",
                     "Sequoia", "Araucaria", "Paved", "Cedrus", "Hesperocyparis"), (None, 0.0)),
}
#: A tree nobody has named is one of these, the same one every time.
UNNAMED = (("oval", 0.5),) * 5 + (("narrow", 0.6),) * 3 + (("lobed", 0.8),) + (("gold", 0.8),)
#: The scans were made in autumn; lying a few weeks makes them duller. A tint for each kind, and how far one drift is from the next.
TINT = {"oval": (0.95, 0.92, 0.88), "gold": (0.84, 0.74, 0.62), "narrow": (1.02, 0.74, 0.6), "lobed": (0.86, 0.66, 0.5)}


def kind_of(tree: list) -> tuple[str | None, float]:
    """What a tree of a tile's extras drops, and how much."""
    facts, form = (tree[7] if len(tree) > 7 else None) or {}, str(tree[6])
    if re.search("palm|conifer", form):
        return None, 0.0
    first = re.split(r"[^A-Za-z]", str(facts.get("species") or ""))[0]
    return KIND_OF.get(first) or UNNAMED[int(abs(tree[0]) * 7.3 + abs(tree[2]) * 3.1) % len(UNNAMED)]


def crown_of(tree: list) -> float:
    return float(np.clip(max(tree[5], 0.2 * tree[4]), 1.0, 4.5))


def lie(top: np.ndarray, kind: np.ndarray, x: float, z: float, x0: float, z0: float) -> tuple[float, tuple[float, float]] | None:
    """The ground under a drift: (its height in the middle, its rise to east and south), or None where none can lie."""
    n, r = len(top), round(ROUND_M / CELL_M)
    i, j = int((x - x0) / CELL_M), int((z - z0) / CELL_M)
    if not (r <= i < n - r and r <= j < n - r):
        return None
    part, what = top[j - r : j + r + 1, i - r : i + r + 1], kind[j - r : j + r + 1, i - r : i + r + 1]
    gz, gx = np.mgrid[-r : r + 1, -r : r + 1] * CELL_M
    on = np.hypot(gx, gz) <= ROUND_M
    if not (what[on] == 1).all():
        return None
    return slope(part[on], gx[on], gz[on])


def slope(high: np.ndarray, gx: np.ndarray, gz: np.ndarray) -> tuple[float, tuple[float, float]] | None:
    a = np.column_stack([gx, gz, np.ones(len(gx))])
    plane = np.linalg.lstsq(a, high, rcond=None)[0]
    off = high - a @ plane
    if np.abs(off).max() > FLAT_M or math.hypot(plane[0], plane[1]) > 0.4:
        return None
    return float(plane[2] + np.percentile(off, 80)), (float(plane[0]), float(plane[1]))


def gutter(kind: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """(how far each cell of street is from the curb, and the way to it: x, z)."""
    from scipy import ndimage
    far, near = ndimage.distance_transform_edt(kind != 1, return_indices=True)
    z, x = np.mgrid[: len(kind), : len(kind)]
    dx, dz = near[1] - x, near[0] - z
    long = np.maximum(np.hypot(dx, dz), 1e-9)
    return np.where(kind == 2, far * CELL_M, np.inf), dx / long, dz / long


def under(tree: list, top: np.ndarray, kind: np.ndarray, x0: float, z0: float) -> list[tuple]:
    """The drifts of one tree: (kind of leaf, shape, x, height, z, turn in degrees, rise to east, to south, scale, tint)."""
    sort, share = kind_of(tree)
    if not sort:
        return []
    x, z, crown = tree[0], tree[2], crown_of(tree)
    rng = np.random.default_rng(int(abs(x) * 100) * 100003 + int(abs(z) * 100))
    out = []

    def add(shape, px, pz, high, rise, turn):
        tint = np.array(TINT[sort]) * rng.uniform(0.78, 1.08) * (1, rng.uniform(0.92, 1.04), rng.uniform(0.9, 1.05))
        out.append((sort, shape, round(px, 2), round(high, 3), round(pz, 2), round(turn, 1), round(rise[0], 4), round(rise[1], 4), round(float(rng.uniform(0.85, 1.15)), 2), *tint.round(3).tolist()))

    want = max(1, round(share * (2 + 0.6 * math.pi * crown * crown)))
    for _ in range(want):
        for _ in range(4):                                          # (a place where none can lie: another)
            u, way = rng.uniform(), rng.uniform(0, 2 * math.pi)
            r = crown * (0.2 + 0.8 * math.sqrt(u / 0.75) if u < 0.75 else 1 + (u - 0.75) * 2)
            px, pz = x + math.cos(way) * r + LEE[0] * crown * 0.15, z + math.sin(way) * r + LEE[1] * crown * 0.15
            if got := lie(top, kind, px, pz, x0, z0):
                add("b" if r > crown or rng.uniform() < 0.35 else "a", px, pz, *got, float(rng.uniform(0, 360)))
                break
    if not (kind == 2).any():
        return out
    far, wx, wz = gutter(kind)
    c = np.arange(len(kind)) * CELL_M + CELL_M / 2
    off = np.hypot(c[None, :] + x0 - x - LEE[0] * crown * 0.3, c[:, None] + z0 - z - LEE[1] * crown * 0.3)
    spots = np.argwhere((far > 0.12) & (far < 0.28) & (off < 1.6 * crown + 1))
    taken: list[tuple[float, float]] = []
    for k in rng.permutation(len(spots)):
        if len(taken) >= max(1, round(share * (1 + crown * 0.8))):
            break
        j, i = spots[k]
        px, pz = x0 + c[i], z0 + c[j]
        if any(math.hypot(px - a, pz - b) < 1.3 for a, b in taken):
            continue
        # Along the curb: every half of it on the street, near the curb, and even.
        ax, az, steps = -wz[j, i], wx[j, i], np.arange(-0.7, 0.71, 0.1)
        q = [(int((px + ax * s - x0) / CELL_M), int((pz + az * s - z0) / CELL_M)) for s in steps]
        if not all(0 <= a < len(kind) and 0 <= b < len(kind) and kind[b, a] == 2 and far[b, a] < GUTTER_M for a, b in q):
            continue
        high = np.array([top[b, a] for a, b in q])
        along = np.polyfit(steps, high, 1)
        if np.abs(high - np.polyval(along, steps)).max() > FLAT_M or abs(along[0]) > 0.4:
            continue
        taken.append((px, pz))
        add("gutter", px, pz, float(along[1] + 0.004), (along[0] * ax, along[0] * az), math.degrees(math.atan2(az, ax)))
    return out


def layers_of(path: Path, later: list[Path], ups: list | None = None) -> dict[str, Ground]:
    """A tile's ground by what it is to a leaf: ``firm`` and ``soft`` it lies on, ``street`` along its edge, ``stripes`` never."""
    rows: dict[str, list] = {"firm": [], "soft": [], "street": [], "stripes": []}
    for f in later:
        rows["firm"].append(np.frombuffer(gzip.decompress(f.read_bytes()), "<f4").reshape(-1, 3, 3) + np.array([0, LIFT_M, 0], np.float32))
    for name, at, idx in surfaces(path):
        tris = at[idx].reshape(-1, 3, 3)
        if WALK.match(name):
            if not later:
                rows["firm"].append(tris + np.array([0, LIFT_M, 0], np.float32))
        elif SHEET.match(name) or (OVER.match(name) and not name.startswith("pebbles")):
            rows["firm"].append(tris + np.array([0, LIFT_M + 0.008, 0], np.float32))
        elif name.startswith("crossing") or name.startswith("tactile"):
            rows["stripes"].append(tris)
        elif re.match(r"^(kerb|curb)", name):
            rows["firm"].append(tris)
        elif SOFT.match(name) or (FIRM.match(name) and not STREET.match(name)):
            rows["soft"].append(tris)
        elif STREET.match(name):
            rows["street"].append(tris)
    return {k: Ground(np.concatenate(v) if v else np.zeros((1, 3, 3), np.float32)) for k, v in rows.items()}


def look(ground: dict[str, Ground], houses: list, x0: float, z0: float, n: int) -> tuple[np.ndarray, np.ndarray]:
    """(the top of the ground, what it is: 1 a leaf can lie on, 2 street, 0 neither) on a grid."""
    import cv2
    high = {k: g.heights(x0, z0, n, CELL_M) for k, g in ground.items()}
    top = np.maximum.reduce([high["firm"], high["soft"], high["street"]])
    kind = np.where(~np.isfinite(top), 0, np.where(high["street"] >= np.maximum(high["firm"], high["soft"]), 2, 1)).astype(np.uint8)
    kind[np.isfinite(high["stripes"])] = 0
    inside = np.zeros((n, n), np.uint8)
    for h in houses:
        cv2.fillPoly(inside, [np.round((h - (x0, z0)) / CELL_M).astype(np.int32)], 1)
    kind[cv2.dilate(inside, np.ones((7, 7), np.uint8)) > 0] = 0
    return top, kind


def main() -> None:
    from tools.unreal.block_walks import mapped
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("tiles", nargs="+", type=Path)
    p.add_argument("--extras", nargs="+", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--walks", type=Path)
    a = p.parse_args()
    houses = [np.array(h) for h in mapped()[0]]
    boxes = np.array([[*h.min(0), *h.max(0)] for h in houses])
    blocks: dict[str, dict[str, list]] = {}
    count: Counter = Counter()
    for path in a.tiles:
        key = re.search(r"tile_(-?\d+_-?\d+)\.glb$", path.name)[1]
        extras = next((f for d in a.extras for f in [d / f"tile_{key}.json"] if f.exists()), None)
        trees = json.loads(extras.read_text()).get("trees", []) if extras else []
        ground = layers_of(path, sorted(a.walks.glob(f"{key}.*.gz")) if a.walks else [])
        here = 0
        for t in trees:
            reach = 1.7 * crown_of(t) + 1.5
            n = int(2 * reach / CELL_M)
            x0, z0 = t[0] - reach, t[2] - reach
            close = np.flatnonzero((boxes[:, 0] < x0 + 2 * reach) & (boxes[:, 2] > x0) & (boxes[:, 1] < z0 + 2 * reach) & (boxes[:, 3] > z0))
            for sort, shape, *row in under(t, *look(ground, [houses[k] for k in close], x0, z0, n), x0, z0):
                cell = f"{math.floor(row[0] / BLOCK_M)}:{math.floor(row[2] / BLOCK_M)}"
                blocks.setdefault(cell, {}).setdefault(f"{sort}_{shape}", []).append(row)
                count[f"{sort}_{shape}"] += 1
                here += 1
        count["trees"] += len(trees)
        print(f"{key}: {len(trees)} trees, {here} drifts", flush=True)
    a.out.write_bytes(gzip.compress(json.dumps({"schema": "kerbside.leaves/1", "block_m": BLOCK_M, "blocks": dict(sorted(blocks.items()))}, separators=(",", ":")).encode(), 9, mtime=0))
    print(dict(count), len(blocks), "blocks")


if __name__ == "__main__":
    main()

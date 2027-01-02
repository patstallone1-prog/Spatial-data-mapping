"""Five homes at random that are all different, for looking round them (the owner's test, docs/221-homes.md).

    python tools/interiors/pick_homes.py --inputs DIR/inputs.json --seed N [--not ID,ID...]

Shuffled by the seed, and taken in that order where a home differs from every one taken in at least two of: storeys, size, shape
of its outline, neighborhood; no neighborhood more than twice. Nothing about a home's rooms is looked at.
"""

from __future__ import annotations

import argparse
import json
import math
import random
from pathlib import Path

from shapely.geometry import shape


def traits(home: dict) -> dict:
    p = shape(home["footprint"])
    box = list(p.minimum_rotated_rectangle.exterior.coords)
    sides = sorted((math.dist(box[0], box[1]), math.dist(box[1], box[2])))
    n, full = len(home["envelope"]["storeys"]), p.area / (sides[0] * sides[1])
    floor = p.area * n
    return {
        "storeys": min(n, 4),
        "size": "small" if floor < 260 else "middle" if floor < 480 else "large",
        "shape": "odd" if full < 0.84 else "narrow" if sides[1] / sides[0] > 2.1 else "square",
        "where": home["neighborhood"] or "other",
        "floor_m2": round(floor),
    }


def pick(homes: dict, seed: int, without=(), count: int = 5) -> list[tuple[str, dict]]:
    keys = sorted(k for k, h in homes.items() if h["envelope"] and h["building"] not in {"parking", "school", "shed", "grandstand"} and k not in set(without))
    random.Random(seed).shuffle(keys)
    taken: list[tuple[str, dict]] = []
    for key in keys:
        t = traits(homes[key])
        if any(sum(t[k] != o[k] for k in ("storeys", "size", "shape", "where")) < 2 for _, o in taken) or sum(o["where"] == t["where"] for _, o in taken) >= 2:
            continue
        taken.append((key, t))
        if len(taken) == count:
            break
    return taken


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--inputs", type=Path, required=True)
    parser.add_argument("--seed", type=int, required=True)
    parser.add_argument("--not", dest="without", default="")
    args = parser.parse_args()
    homes = json.loads(args.inputs.read_text())
    for key, t in pick(homes, args.seed, [k for k in args.without.split(",") if k]):
        print(key, t, homes[key]["name"])

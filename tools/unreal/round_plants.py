"""The plants of the rooms in a finished map that are a plain ball on a pot, found by their shape and listed to be exchanged.

The page drew a plant it had no model for as a pot with one ball, 14 by 10 faces, drawn out tall (docs/inferred-interiors/renderer.mjs until
1 January 2027); in homes the exporter's limit then left the pot out, its smaller part, and the ball hung in the air. Rooms once joined have
no pieces to ask by name, so: a closed piece of 252 faces that is an ellipsoid of such a plant's proportions. Only reads the map's files.

    KERBSIDE_OODLE=... python tools/unreal/round_plants.py --content <project>/Content --level City_r1223d --tiles city-tiles.json --out <folder> [--count]

Writes ``plants.json`` ({"ix:iz": [{id, at: [x, foot, z], wide, high, potted, keep, reach}]}) for room_plants.mjs, and ``openings.json`` with
``stands.json`` for cut_openings.py: what comes out, and how many faces that must be. ``--count``: only says how many there are; ends with 1 if any.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np

if (here := str(Path(__file__).resolve().parent)) not in sys.path:
    sys.path.insert(0, here)
import cut_openings
import map_pieces

BALL, POT, CAP = 252, 80, 20
#: A plant ``w`` by ``h``: its ball is 0.9 w by 0.72 h about 0.62 h, its pot 0.32 h high and 0.32 w from the middle to its rim.
ACROSS, TALL, MIDDLE, POT_HIGH, POT_WIDE = 0.9, 0.72, 0.62, 0.32, 0.32
#: Lamps' bulbs are such balls too, all 11 cm and as high as wide.
BULB_M = 0.115
#: On a floor: from this height. Two nearer than this along one wall are a row: one of them stays.
FLOOR_M, ROW_M = 0.45, 1.6
#: The leaves keep this much off what stands beside them, and reach no further than this.
OFF_M, MOST_REACH_M = 0.015, 0.42
EPS = 0.004
WALLS = ("house_shell", "window", "storefront", "inferred_storefront", "glass")


def pieces(tris: np.ndarray, near: float = 0.0005) -> list[np.ndarray]:
    """A model's separate pieces (faces that share a corner), as lists of its faces."""
    _, i = np.unique(np.round(tris.reshape(-1, 3) / near).astype(np.int64), axis=0, return_inverse=True)
    i = i.reshape(-1, 3)
    try:
        from scipy.sparse import coo_matrix
        from scipy.sparse.csgraph import connected_components
        n = i.max() + 1
        of = connected_components(coo_matrix((np.ones(2 * len(i), bool), (i[:, :2].T.ravel(), i[:, 1:].T.ravel())), shape=(n, n)), directed=False)[1]
    except ImportError:                                         # (the same, some times slower)
        of = np.arange(i.max() + 1)
        while True:                                             # (each corner takes the least number it meets, until none changes)
            least, new = of[i].min(1), of.copy()
            for k in range(3):
                np.minimum.at(new, i[:, k], least)
            new = new[new]
            if (new == of).all():
                break
            of = new
    which = of[i[:, 0]]
    order = np.argsort(which, kind="stable")
    return np.split(order, np.flatnonzero(np.diff(which[order])) + 1)


def ball(tris: np.ndarray) -> dict | None:
    """The plant whose leaves this piece is, or None: {middle, wide, high} of the whole plant."""
    if len(tris) != BALL:
        return None
    p = np.unique(np.round(tris.reshape(-1, 3), 4), axis=0)
    low, high = p.min(0), p.max(0)
    c = (low + high) / 2
    c[[0, 2]] = p[p[:, 1] > high[1] - 1e-3].mean(0)[[0, 2]]
    q = p - c
    k, *_ = np.linalg.lstsq(np.c_[q[:, 0] ** 2, q[:, 0] * q[:, 2], q[:, 2] ** 2, q[:, 1] ** 2], np.ones(len(q)), rcond=None)
    off = np.abs(np.c_[q[:, 0] ** 2, q[:, 0] * q[:, 2], q[:, 2] ** 2, q[:, 1] ** 2] @ k - 1).max()
    flat = np.linalg.eigvalsh([[k[0], k[1] / 2], [k[1] / 2, k[2]]])
    if off > 0.03 or flat.min() <= 0 or k[3] <= 0:
        return None
    thick, wide, tall = 2 / np.sqrt(flat[1]), 2 / np.sqrt(flat[0]), 2 / np.sqrt(k[3])
    if max(wide, tall) < BULB_M and abs(wide - tall) < 0.005:
        return None
    return {"middle": c, "wide": thick / ACROSS, "deep": wide / ACROSS, "high": tall / TALL, "foot": float(c[1] - MIDDLE * tall / TALL)}


def boxes_of(plant: dict, out: bool, close: bool = False) -> list[dict]:
    """What to take out of the rooms: the ball and the pot's lid under it, and with ``out`` the pot. ``close``: the ball's narrow
    top in a box of its own, where something else stands by it (each face reaches from one of its rings to the next)."""
    c, r, up = plant["middle"], max(plant["wide"], plant["deep"]) * ACROSS / 2, plant["high"] * TALL / 2
    low, high = (up * math.cos(math.pi * 0.2), up) if close else (up, None)
    boxes = [{"middle": [float(c[0]), float(c[1] + (low - up) / 2), float(c[2])], "along": [1, 0], "half": [r + EPS, (low + up) / 2 + EPS, r + EPS]}]
    if close:
        ring = r * math.sin(math.pi * 0.2) + EPS
        boxes.append({"middle": [float(c[0]), float(c[1] + (low + high) / 2), float(c[2])], "along": [1, 0], "half": [ring, (high - low) / 2 + EPS, ring]})
    if out and plant["potted"]:
        r, h = plant["wide"] * POT_WIDE + EPS, plant["high"] * POT_HIGH / 2
        boxes.append({"middle": [float(c[0]), plant["foot"] + h, float(c[2])], "along": [1, 0], "half": [r, h + EPS, r]})
    return [{k: [round(x, 5) for x in v] for k, v in b.items()} for b in boxes]


def within(tris: np.ndarray, boxes: list[dict]) -> int:
    """How many faces lie whole in one of the boxes, as KerbsideMeshCuts counts them."""
    got = np.zeros(len(tris), bool)
    for b in boxes:
        got |= (np.abs(tris - np.array(b["middle"])) <= np.array(b["half"])).all((1, 2))
    return int(got.sum())


def near(ends: tuple, plant: dict, by: float = 1.0) -> bool:
    """Whether a model with these ends comes near a plant at all."""
    return bool((ends[0] - by < plant["middle"]).all() and (ends[1] + by > plant["middle"]).all())


def room_round(tris: np.ndarray, plant: dict) -> float:
    """How far it is from the plant's stem to the nearest thing beside its leaves."""
    c, high = plant["middle"][[0, 2]], plant["high"]
    low, top, r = plant["foot"] + POT_HIGH * high + 0.01, plant["foot"] + high, max(plant["wide"], plant["deep"]) * ACROSS / 2 + EPS
    flat = tris[:, :, [0, 2]] - c
    t = flat[(tris[:, :, 1].max(1) > low) & (tris[:, :, 1].min(1) < top) & (np.abs(flat).max((1, 2)) > r) & (flat.min(1) < 1).all(1) & (flat.max(1) > -1).all(1)]
    best = 9.0
    for a, b in ((0, 1), (1, 2), (2, 0)):
        if len(t):
            d = t[:, b] - t[:, a]
            s = np.clip(-(t[:, a] * d).sum(1) / np.maximum((d * d).sum(1), 1e-12), 0, 1)
            best = min(best, float(np.linalg.norm(t[:, a] + s[:, None] * d, axis=1).min()))
    return best


def thinned(plants: list[dict]) -> None:
    """Of plants that stand in a row on one floor every second or third stays (``keep``)."""
    floor = [p for p in plants if p["high"] >= FLOOR_M]
    left = sorted(floor, key=lambda p: (round(float(p["middle"][0]), 2), round(float(p["middle"][2]), 2)))
    for p in plants:
        p["keep"] = True
    while left:
        # A row: from one plant to the next, each within ROW_M of some plant of it, on the same floor.
        row, grew = [left.pop(0)], True
        while grew:
            near = [p for p in left if any(abs(p["foot"] - q["foot"]) < 0.3 and np.linalg.norm((p["middle"] - q["middle"])[[0, 2]]) < ROW_M for q in row)]
            grew = bool(near)
            row += near
            left = [p for p in left if not any(p is q for q in near)]
        at = np.array([p["middle"][[0, 2]] for p in row])
        way = np.linalg.svd(at - at.mean(0))[2][0] if len(row) > 1 else np.array([1.0, 0.0])
        kept: list[dict] = []
        for p in sorted(row, key=lambda p: float(p["middle"][[0, 2]] @ way)):
            p["keep"] = all(np.linalg.norm((p["middle"] - q["middle"])[[0, 2]]) >= ROW_M - 0.02 for q in kept)
            if p["keep"]:
                kept.append(p)


def search(content: Path, models: list[dict]) -> tuple[list[dict], dict[str, np.ndarray]]:
    """The plants of a square, and every room model's faces by its path."""
    found, pots, tris = [], [], {}
    for m in models:
        if cut_openings.kind(m["name"]) in ("lowered_ceiling", "stair_guard"):
            continue
        t = tris[m["path"]] = map_pieces.faces((content / f"{m['path'].removeprefix('/Game/')}.uasset").read_bytes())
        if len(t) < POT:
            continue
        for faces in pieces(t):
            if len(faces) == BALL and (got := ball(t[faces])):
                found.append(got)
            elif len(faces) == POT:
                p = t[faces].reshape(-1, 3)
                pots.append((p.min(0), p.max(0)))
    for p in found:
        p["potted"] = any(np.abs((a + b)[[0, 2]] / 2 - p["middle"][[0, 2]]).max() < 0.02 and abs(a[1] - p["foot"]) < 0.03 for a, b in pots)
    return found, tris


def main() -> None:
    a = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    a.add_argument("--content", type=Path, required=True)
    a.add_argument("--level", required=True)
    a.add_argument("--tiles", type=Path, required=True)
    a.add_argument("--out", type=Path)
    a.add_argument("--count", action="store_true")
    a = a.parse_args()
    there = cut_openings.stands(a.content, a.level, set(json.loads(a.tiles.read_text())))
    plan, openings, stands, odd = {}, {}, {}, []
    for square, models in sorted(there.items()):
        plants, tris = search(a.content, [m for m in models if m["rooms"]])
        if not plants:
            continue
        if a.count:
            plan[square] = len(plants)
            continue
        thinned(plants)
        walls = [map_pieces.faces((a.content / f"{m['path'].removeprefix('/Game/')}.uasset").read_bytes()) for m in models if not m["rooms"] and m["name"].startswith(WALLS)]
        held: set[str] = set()
        ends = {k: (t.min((0, 1)), t.max((0, 1))) for k, t in tris.items() if len(t)}
        beside = [(t, (t.min((0, 1)), t.max((0, 1)))) for t in [*tris.values(), *walls] if len(t)]
        plan[square], openings[square] = [], []
        for p in plants:
            name = f"{square}:{p['middle'][0]:.1f}:{p['middle'][1]:.1f}:{p['middle'][2]:.1f}"
            want = BALL + (0 if not p["potted"] else CAP if p["keep"] else POT)
            for close in (False, True):
                boxes = boxes_of(p, not p["keep"], close)
                got = {path: n for path, t in tris.items() if path in ends and near(ends[path], p) and (n := within(t, boxes))}
                if sum(got.values()) == want:
                    break
            if sum(got.values()) != want:
                odd.append(f"{name}: {sum(got.values())} faces, {want} expected ({'stays' if p['keep'] else 'goes'})")
                continue
            held |= set(got)
            openings[square].append({"house": name, "layers": [{"surface": "interior", "rooms": True, "count": want, "boxes": boxes}]})
            plan[square].append({"id": name, "at": [round(float(p["middle"][0]), 4), round(p["foot"], 4), round(float(p["middle"][2]), 4)], "wide": round(float(p["wide"]), 3),
                                 "high": round(float(p["high"]), 3), "potted": p["potted"], "keep": p["keep"], "reach": round(min([MOST_REACH_M, *(room_round(t, p) - OFF_M for t, e in beside if near(e, p))]), 3)})
        stands[square] = [m for m in models if m["path"] in held]
        print(square, len(plants), "balls,", sum(p["keep"] for p in plan[square]), "plants stay", flush=True)
    if a.count:
        print(json.dumps(plan), sum(plan.values()), "round plants")
        sys.exit(bool(plan))
    for name, what in (("plants", plan), ("openings", openings), ("stands", stands)):
        (a.out / f"{name}.json").write_text(json.dumps(what))
    print(sum(map(len, plan.values())), "listed;", len(odd), "left alone:", *odd, sep="\n  ")


if __name__ == "__main__":
    main()

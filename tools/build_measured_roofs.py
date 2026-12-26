"""The measured roofs (vision-1223: roofs.json.gz, 9,172 buildings) as slopes the page lays on its houses, for Unreal's tiles.

Only the top is swapped; the walls stay. The laser's faces are put together into a few planes, and the roof is the lowest of
them over the house's own outline: one plane slopes, two are a gable, four a hip, a level one among them cuts the top flat.
A house no one such shape fits is cut along its own two ways into pieces, each with its own (a pitched front and a flat rear,
a tile strip at the street, a stair's room, a top floor set back). It is kept only where that is closer to the laser than the
flat top that stands there now. The walls end at one height all round, so a wing a storey lower than the rest is not drawn yet.

    python tools/build_measured_roofs.py <roofs.json.gz> [--write]      writes docs/sf-corridor-measured-roofs.json
"""

from __future__ import annotations

import gzip
import json
import math
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
WORLD, OUT = ROOT / "docs/sf-corridor-3d.json", ROOT / "docs/sf-corridor-measured-roofs.json"
M_LAT = 111_320.0
#: Faces steeper than this slope (degrees); nothing is steeper than the second. A face smaller than SMALL (share) is left out.
PITCH, SMALL = (5.0, 60.0), 0.04
#: Two faces are one plane when their slopes (rise over run, as vectors) and their heights over each other agree to this.
SAME_SLOPE, SAME_M = 0.22, 0.6
#: How far off the laser it may be (m, the mean over the faces), the share of the flat top's error, the least rise and eaves (m).
OFF_M, BETTER, RISE_M, EAVE_M = 0.45, 0.65, 0.6, 2.3
#: How sure the coarse form must be; the lowest the eaves may lie under the height the house has now (m).
SURE, DROP_M = 0.7, 3.0
#: How far under the roof's edge at the street the walls may end (m).
FRONT_M = 1.0


def middle(ring) -> np.ndarray:
    p = np.array(ring, float)
    q = np.roll(p, -1, axis=0)
    c = p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1]
    return p.mean(axis=0) if abs(c.sum()) < 1e-6 else ((p + q) * c[:, None]).sum(axis=0) / (3 * c.sum())


def planes_of(faces: list[dict]) -> list[dict]:
    """Faces {g: slope vector, h: height, at: middle, a: area} put together, the largest first: [{g, c, a}], z = g.p + c."""
    out: list[dict] = []
    for f in sorted(faces, key=lambda f: -f["a"]):
        c = f["h"] - f["g"] @ f["at"]
        near = [q for q in out if np.hypot(*(q["g"] - f["g"])) < SAME_SLOPE and abs(q["g"] @ f["at"] + q["c"] - f["h"]) < SAME_M]
        if near:
            q, whole = near[0], near[0]["a"] + f["a"]
            g = (q["g"] * q["a"] + f["g"] * f["a"]) / whole
            at = (q["at"] * q["a"] + f["at"] * f["a"]) / whole
            h = ((q["g"] @ q["at"] + q["c"]) * q["a"] + f["h"] * f["a"]) / whole
            q.update(g=g, at=at, c=h - g @ at, a=whole)
        else:
            out.append({"g": f["g"], "c": c, "a": f["a"], "at": f["at"]})
    return out


def lowest(planes: list[dict], p: np.ndarray) -> np.ndarray:
    """The roof's height at points (n x 2): the lowest of its planes there."""
    return np.min([p @ q["g"] + q["c"] for q in planes], axis=0)


#: The laser's faces are read on a grid this wide (m). A roof is cut into at most so many pieces, each at least this wide,
#: and a cut is kept where it takes this much off the mean error (m).
GRID_M, PIECES, PIECE_M, CUT_M = 0.4, 6, 1.4, 0.035


def within(ring, p: np.ndarray) -> np.ndarray:
    q, c, j = np.array(ring, float), np.zeros(len(p), bool), len(ring) - 1
    for i in range(len(q)):
        (x0, y0), (x1, y1) = q[i], q[j]
        if y0 != y1:
            c ^= ((y0 > p[:, 1]) != (y1 > p[:, 1])) & (p[:, 0] < (x1 - x0) * (p[:, 1] - y0) / (y1 - y0) + x0)
        j = i
    return c


def shape_for(faces: list[dict], which: np.ndarray, p: np.ndarray, real: np.ndarray) -> tuple[list[dict], float]:
    """The few planes whose lowest is nearest the laser over these points, and by how much they miss it, summed."""
    size = np.bincount(which, minlength=len(faces))
    here = [{**f, "a": int(n), "at": p[which == i].mean(axis=0)} for i, (f, n) in enumerate(zip(faces, size, strict=True)) if n >= max(3, 0.04 * len(p))]
    for f in here:
        f["h"] = float(f["g"] @ f["at"] + f["c"])
    level = float(np.median(real))
    best = [{"g": np.zeros(2), "c": level, "a": len(p)}], float(np.abs(real - level).sum())
    if not here:
        return best
    planes = planes_of(here)
    off = float(np.abs(lowest(planes, p) - real).sum())
    # A plane that only spoils it (a dormer's cheek, a lower wing's) is let go, the smallest first.
    for q in sorted(planes, key=lambda q: q["a"]):
        rest = [r for r in planes if r is not q]
        if rest and (without := float(np.abs(lowest(rest, p) - real).sum())) <= off + 0.01 * len(p):
            planes, off = rest, without
    return (planes, off) if off < best[1] else best


def pieces_of(faces: list[dict], which: np.ndarray, p: np.ndarray, real: np.ndarray) -> list[dict]:
    """The house cut along its own two ways into pieces, each with its own shape (a pitched front and a flat rear are two):
    [{box: (x0, x1, y0, y1), planes}], in the building's frame."""
    whole = np.arange(len(p))
    planes, off = shape_for(faces, which, p, real)
    out = [{"box": [-math.inf, math.inf, -math.inf, math.inf], "on": whole, "planes": planes, "off": off}]
    ends = [sorted({round(v, 1) for f in faces for v in np.array(f["ring"])[:, a]}) for a in (0, 1)]
    while len(out) < PIECES:
        worst, found = max(out, key=lambda z: z["off"]), None
        if worst["off"] < CUT_M * len(p):
            break
        on = worst["on"]
        for a in (0, 1):
            v, last = p[on, a], -math.inf
            for c in ends[a]:
                if c - last < 0.35 or c < v.min() + PIECE_M or c > v.max() - PIECE_M:
                    continue
                last, left = c, v < c
                two = [(on[side], *shape_for(faces, which[on[side]], p[on[side]], real[on[side]])) for side in (left, ~left)]
                gain = worst["off"] - two[0][2] - two[1][2]
                if found is None or gain > found[0]:
                    found = gain, a, c, two
        if found is None or found[0] < CUT_M * len(p):
            break
        out = [z for z in out if z is not worst]
        for side, (at, planes, off) in enumerate(found[3]):
            box = list(worst["box"])
            box[found[1] * 2 + (1 - side)] = found[2]
            out.append({"box": box, "on": at, "planes": planes, "off": off})
    return out


def roof_for(feature: dict, roof: dict, lon0: float, lat0: float, held: float | None = None) -> tuple[dict | None, str]:
    """``held``: the height its walls must keep, for its front was fitted to a photograph at it."""
    shape, form = roof.get("shape") or {}, (roof.get("shape") or {}).get("form")
    if roof.get("state") != "measured" or form is None:
        return None, "not measured"
    if shape.get("form_confidence", 0) < SURE:
        return None, "not sure enough"
    now = float(feature.get("height_m") or 0)
    if feature.get("shops") or feature.get("archetype") not in (None, "residential", "generic"):
        held = held or now
    k = M_LAT * math.cos(math.radians(lat0))
    pts = np.array([[(x - lon0) * k, (y - lat0) * M_LAT] for x, y in feature["points"]])
    if np.allclose(pts[0], pts[-1]):
        pts = pts[:-1]
    axes = np.array([roof["x_axis"], roof["y_axis"]], float)              # (a row an axis: page = own @ axes + here)
    here = middle(pts) - middle(roof["outline"]) @ axes
    own = (pts - here) @ axes.T
    faces, whole = [], sum(f["area_m2"] for f in roof.get("facets") or [])
    for f in sorted(roof.get("facets") or [], key=lambda f: f["area_m2"]):
        if not f.get("ring") or len(f["ring"]) < 3 or f["area_m2"] < SMALL / 4 * whole or f["pitch_deg"] > PITCH[1]:
            continue
        a, level = math.radians(f.get("falls") or 0), f["pitch_deg"] < PITCH[0] or f.get("falls") is None
        g = np.zeros(2) if level else -math.tan(math.radians(f["pitch_deg"])) * np.array([math.cos(a), math.sin(a)])
        faces.append({"g": g, "c": f["height_m"] - float(g @ middle(f["ring"])), "ring": f["ring"]})
    if not faces or (len(faces) == 1 and not np.hypot(*faces[0]["g"])):
        return None, "one flat top: as it stands"
    x, y = (np.arange(own[:, a].min() + GRID_M / 2, own[:, a].max(), GRID_M) for a in (0, 1))
    p = np.stack(np.meshgrid(x, y), -1).reshape(-1, 2)
    p = p[within(own, p)]
    every = np.vstack([own, p])
    which = np.full(len(p), -1)
    for i, f in enumerate(faces):                                         # (the smallest face there is the one on top)
        which[(which < 0) & within(f["ring"], p)] = i
    p, which = p[which >= 0], which[which >= 0]
    if len(p) < 30:
        return None, "hardly any of it read"
    real = np.array([f["c"] for f in faces])[which] + (np.array([f["g"] for f in faces])[which] * p).sum(axis=1)
    pieces = pieces_of(faces, which, p, real)
    drawn = np.empty(len(p))
    for z in pieces:
        # (Over a corner the laser did not read, a slope went on up: no higher than what was read of this piece.)
        x0, x1, y0, y1 = z["box"]
        mine = every[(every[:, 0] >= x0) & (every[:, 0] <= x1) & (every[:, 1] >= y0) & (every[:, 1] <= y1)]
        peak = float(real[z["on"]].max()) + 0.1
        if len(mine) and lowest(z["planes"], mine).max() > peak + 0.05:
            z["planes"] = [*z["planes"], {"g": np.zeros(2), "c": peak, "a": 0}]
        drawn[z["on"]] = lowest(z["planes"], p[z["on"]])
    # The walls end at one height all round: nothing of the roof lies under it. As near the laser as may be, or where it is held.
    def edge(z: dict) -> list[float]:
        on = [q for a, b in zip(own, np.roll(own, -1, axis=0), strict=True) for q in (a + (b - a) * t for t in np.linspace(0, 1, 9))
              if z["box"][0] <= q[0] <= z["box"][1] and z["box"][2] <= q[1] <= z["box"][3]]
        return list(lowest(z["planes"], np.array(on))) if on else []
    corners = [h for z in pieces for h in edge(z)]
    # (Nor far under the roof's edge at the street, which is the least y: the front would lose its top windows to a blank wall.)
    front = drawn[p[:, 1] < p[:, 1].min() + 1.0]
    low = max(EAVE_M, now - DROP_M, float(np.percentile(front, 20)) - FRONT_M)
    tries = [held] if held else sorted({round(h, 2) for h in [now, *np.percentile(corners, [0, 5, 15, 30, 50])] if h >= low})
    if not tries:
        return None, "eaves or ridge where the house has none"
    miss = [float(np.abs(np.maximum(drawn, h) - real).mean()) for h in tries]
    eave, off = min(zip(tries, miss, strict=True), key=lambda t: t[1] + 0.02 * abs(t[0] - now))
    flat_off = min(float(np.abs(real - h).mean()) for h in (now, float(np.median(real)))) if not held else float(np.abs(real - held).mean())
    top = float(np.maximum(drawn, eave).max())
    if off > OFF_M:
        return None, "drawn too far from the laser"
    if off > BETTER * flat_off:
        return None, "no better than flat"
    if top - eave < RISE_M:
        return None, "hardly rises"
    if top > roof["height_m"]["top"] + 0.6:
        return None, "eaves or ridge where the house has none"
    # In the page's own way: heights at metres east and north of the outline's first corner; a piece is where every
    # [a, b, c] of its ``within`` has a * east + b * north + c >= 0.
    def lay(q: dict) -> list[float]:
        g = q["g"] @ axes
        return [round(float(g[0]), 4), round(float(g[1]), 4), round(float(g @ (pts[0] - here) + q["c"]), 3)]
    entry = {"guard": {"n": len(feature["points"]), "first": feature["points"][0]}, "eave_m": round(eave, 2), "top_m": round(top, 2)}
    zones = []
    for z in pieces:
        sides = [(axes[a // 2] * s, -s * (z["box"][a] - float(axes[a // 2] @ (pts[0] - here)))) for a, s in ((0, 1), (1, -1), (2, 1), (3, -1)) if math.isfinite(z["box"][a])]
        zones.append({"within": [[round(float(n[0]), 5), round(float(n[1]), 5), round(float(c), 3)] for n, c in sides], "planes": [lay(q) for q in z["planes"]]})
    entry |= {"planes": zones[0]["planes"]} if len(zones) == 1 else {"pieces": zones}
    if form == "flat":      # (a flat roof with a sloped strip at the street, a stair's room, a top floor set back: its parapet stays)
        entry["flat"] = True
    return {**entry, "off_m": round(off, 2), "flat_off_m": round(flat_off, 2)}, f"drawn ({form})"


def held_heights() -> dict[str, float]:
    """The heights fronts were fitted to photographs at (docs/fits), by building."""
    out: dict[str, float] = {}
    for folder in ("sf-corridor", "sf-photo-fronts"):
        for path in sorted((ROOT / "docs/fits" / folder).glob("*.json")):
            for key, fit in ((json.loads(path.read_text()) or {}).get("buildings") or {}).items():
                if isinstance(fit, dict) and isinstance(fit.get("height_m"), (int, float)):
                    out[str(key)] = float(fit["height_m"])
    return out


def _one(job: tuple) -> tuple:
    return job[0], *roof_for(*job[1:])


def main() -> int:
    with gzip.open(sys.argv[1]) as f:
        measured = json.load(f)
    world, why, out = json.loads(WORLD.read_text()), Counter(), {}
    b = world["bbox"]
    held, mid = held_heights(), ((b["west"] + b["east"]) / 2, (b["south"] + b["north"]) / 2)
    jobs = [(str(f["osm_id"]), f, roof, *mid, held.get(str(f["osm_id"]))) for f in world["ways"]
            if f.get("kind") == "building" and (roof := measured["roofs"].get(str(f.get("osm_id"))))]
    with ProcessPoolExecutor(4) as pool:
        for key, entry, said in pool.map(_one, jobs, chunksize=40):
            why[said] += 1
            if entry:
                out[key] = entry
    med = lambda k: round(float(np.median([e[k] for e in out.values()])), 2)  # noqa: E731
    told = {"drawn": len(out), "off_m": med("off_m"), "flat_off_m": med("flat_off_m"), "pieces": sorted(Counter(len(e.get("pieces") or [0]) for e in out.values()).items())}
    print(json.dumps(told), *(f"{n:5d}  {w}" for w, n in why.most_common()), sep="\n")
    if "--write" in sys.argv:
        OUT.write_text(json.dumps({"schema": "kerbside.measured_roofs/1", "bbox": b, "source": "USGS 3DEP CA_SanFrancisco_1_B23, spring 2023, public domain",
                                   "revision": measured["revision"], "told": told, "buildings": out}, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

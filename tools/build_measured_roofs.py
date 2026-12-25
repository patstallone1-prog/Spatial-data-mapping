"""The measured roofs (vision-1223: roofs.json.gz, 9,172 buildings) as slopes the page lays on its houses, for Unreal's tiles.

The laser's faces of a roof are put together into its few planes, and the roof is the lowest of them over the house's
own outline: one plane slopes, two are a gable, four a hip, a level one among them cuts the top flat. It is kept only
where that is closer to the laser than the flat top that stands there now. The walls then end at the eaves.

    python tools/build_measured_roofs.py <roofs.json.gz> [--write]      writes docs/sf-corridor-measured-roofs.json
"""

from __future__ import annotations

import gzip
import json
import math
import sys
from collections import Counter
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


def lowest(planes: list[dict], p: np.ndarray) -> float:
    return min(float(q["g"] @ p + q["c"]) for q in planes)


def roof_for(feature: dict, roof: dict, lon0: float, lat0: float) -> tuple[dict | None, str]:
    shape, form = roof.get("shape") or {}, (roof.get("shape") or {}).get("form")
    if roof.get("state") != "measured" or form in (None, "flat"):
        return None, "flat, or not measured"
    if shape.get("form_confidence", 0) < SURE:
        return None, "not sure enough"
    if feature.get("shops") or feature.get("archetype") not in (None, "residential", "generic"):
        return None, "a shop or no house: its front is fitted to its height"
    k = M_LAT * math.cos(math.radians(lat0))
    pts = np.array([[(x - lon0) * k, (y - lat0) * M_LAT] for x, y in feature["points"]])
    if np.allclose(pts[0], pts[-1]):
        pts = pts[:-1]
    xa, ya = np.array(roof["x_axis"]), np.array(roof["y_axis"])
    here = middle(pts) - (lambda m: m[0] * xa + m[1] * ya)(middle(roof["outline"]))
    turn = lambda p: p[0] * xa + p[1] * ya + here  # noqa: E731
    whole, faces, tests = sum(f["area_m2"] for f in roof.get("facets") or []), [], []
    for f in roof.get("facets") or []:
        if not f.get("ring") or len(f["ring"]) < 3 or f["area_m2"] < SMALL * whole or f["pitch_deg"] > PITCH[1]:
            continue
        a, flat = math.radians(f.get("falls") or 0), f["pitch_deg"] < PITCH[0] or f.get("falls") is None
        g = np.zeros(2) if flat else -math.tan(math.radians(f["pitch_deg"])) * (math.cos(a) * xa + math.sin(a) * ya)
        at = turn(middle(f["ring"]))
        faces.append({"g": g, "h": f["height_m"], "at": at, "a": f["area_m2"]})
        ring = [turn(p) for p in f["ring"]]
        tests += [(p, f["height_m"] + float(g @ (p - at)), f["area_m2"] / (len(ring) + 3) * w) for p, w in [(at, 3), *((p, 1) for p in ring)]]
    if not any(np.hypot(*f["g"]) for f in faces):
        return None, "no sloping face"
    planes = planes_of(faces)
    real, size = np.array([t[1] for t in tests]), np.array([t[2] for t in tests])
    miss = lambda ps: float(np.average(np.abs(np.array([lowest(ps, t[0]) for t in tests]) - real), weights=size))  # noqa: E731
    # A plane that only spoils it (a dormer's cheek, a lower wing's) is let go, the smallest first.
    off = miss(planes)
    for q in sorted(planes, key=lambda q: q["a"]):
        rest = [p for p in planes if p is not q]
        if rest and any(np.hypot(*p["g"]) for p in rest) and (without := miss(rest)) <= off + 0.01:
            planes, off = rest, without
    now = float(feature.get("height_m") or 0)
    flat_off = min(float(np.average(np.abs(real - h), weights=size)) for h in (now, float(np.average(real, weights=size))))
    if off > OFF_M:
        return None, "drawn too far from the laser"
    if off > BETTER * flat_off:
        return None, "no better than flat"
    corners = [lowest(planes, p) for p in pts]
    eave, top = min(corners), max(max(corners), max(lowest(planes, t[0]) for t in tests))
    if top - eave < RISE_M:
        return None, "hardly rises"
    if eave < EAVE_M or eave < now - DROP_M or top > roof["height_m"]["top"] + 0.6:
        return None, "eaves or ridge where the house has none"
    return {"guard": {"n": len(feature["points"]), "first": feature["points"][0]}, "eave_m": round(eave, 2), "top_m": round(top, 2),
            # height over the ground at (east, north) metres from the first corner: gx * east + gy * north + c
            "planes": [[round(float(q["g"][0]), 4), round(float(q["g"][1]), 4), round(float(q["g"] @ pts[0] + q["c"]), 3)] for q in planes],
            "off_m": round(off, 2), "flat_off_m": round(flat_off, 2)}, f"drawn ({form})"


def main() -> int:
    with gzip.open(sys.argv[1]) as f:
        measured = json.load(f)
    world, why, out = json.loads(WORLD.read_text()), Counter(), {}
    b = world["bbox"]
    for f in world["ways"]:
        roof = measured["roofs"].get(str(f.get("osm_id"))) if f.get("kind") == "building" else None
        if roof:
            entry, said = roof_for(f, roof, (b["west"] + b["east"]) / 2, (b["south"] + b["north"]) / 2)
            why[said] += 1
            if entry:
                out[str(f["osm_id"])] = entry
    med = lambda k: round(float(np.median([e[k] for e in out.values()])), 2)  # noqa: E731
    told = {"drawn": len(out), "off_m": med("off_m"), "flat_off_m": med("flat_off_m"), "planes": sorted(Counter(len(e["planes"]) for e in out.values()).items())}
    print(json.dumps(told), *(f"{n:5d}  {w}" for w, n in why.most_common()), sep="\n")
    if "--write" in sys.argv:
        OUT.write_text(json.dumps({"schema": "kerbside.measured_roofs/1", "bbox": b, "source": "USGS 3DEP CA_SanFrancisco_1_B23, spring 2023, public domain",
                                   "revision": measured["revision"], "told": told, "buildings": out}, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
